"""Check recovery when a second device saved the same student first."""
import json
import os
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright

student = dict(name="An", accountId="example", grade="10")
posted = []

def route(r):
    url = urlparse(r.request.url)
    if url.hostname != "localhost":
        return r.abort()
    if url.path in ("/","/app.js","/style.css"):
        return r.fulfill(path="public/" + (url.path[1:] or "index.html"))
    if url.path == "/api/records":
        row = r.request.post_data_json["records"][0]
        posted.append(row)
        result = dict(id=row["id"], ok=False, duplicate=True, existingId="first",message="Trùng")
        return r.fulfill(json=dict(ok=True,results=[result]))
    records = [dict(posted[0], id="first",note="Earlier")] if posted else []
    r.fulfill(json=dict(ok=True,students=[student],records=records,lessons=[],progress={},reminders={}))

def check_teacher_review(browser):
    """Cancel an archive first, then confirm it and check the reason in the review history."""
    engine=os.getenv("BROWSER","chromium")
    def new_page():
        page=browser.new_page(viewport=dict(width=int(os.getenv("WIDTH","390")),height=844),service_workers='block')
        page.set_default_timeout(9000)
        def route(r):
            u=urlparse(r.request.url)
            if u.hostname!='localhost': return r.abort()
            if u.path in ['/','/app.js','/style.css']:
                return r.fulfill(path='public/'+(u.path[1:] or 'index.html'))
            if u.path.startswith('/api'):return api(r,u)
            return r.abort()
        page.route('**/*',route)
        return page

    dated=dict(date='2026-02-02',student='Demo',state='draft')
    pair=[dict(dated,id='keep',note='A'),dict(dated,id='remove',note='B')]
    archived=[]
    def api(r,u):
        if u.path=='/api/teacher/duplicates':
            assert r.request.headers['x-teacher-pass']=='fixture'
            if r.request.method=='POST':
                assert r.request.post_data_json==dict(keep=pair[0],remove=pair[1],reason='Same pupil')
                archived.append(dict(kept='keep',reason='Same pupil',original=json.dumps(pair[1]),archived_at=12345))
                return r.fulfill(json=dict(ok=True))
            return r.fulfill(json=dict(ok=True,pairs=[] if archived else [pair],history=archived))
        r.fulfill(json=dict(ok=True,students=[dict(name='Demo',grade='10')],records=[],lessons=[],progress={},reminders={}))
    p=new_page()
    p.add_init_script("sessionStorage.setItem('dd_tpass','fixture')")
    p.goto('http://localhost/')
    p.on('dialog',lambda d:d.accept('Same pupil'))
    p.click('#tabT')
    p.locator('#tDate').fill('2026-02-02')
    p.click('[onclick="reviewDuplicates()"]')
    p.locator('#duplicates fieldset button').first.click()
    p.click('#dlgNo')
    assert not archived
    p.locator('#duplicates fieldset button').first.click()
    p.click('#dlgYes')
    p.wait_for_function("document.querySelector('#duplicates').innerText.includes('Same pupil')")
    assert len(archived)==1 and p.locator('#duplicates fieldset').count()==0
    print('PASS',engine,'09 teacher review UI, cancel, confirm with reason and view archive',flush=True)
    p.close()

def check_day_and_attention(browser):
    """Clearing the date returns to today; a slow old day never replaces the new one; the needs-attention list copies a message."""
    page=browser.new_page(viewport=dict(width=int(os.getenv("WIDTH","390")),height=844),service_workers='block')
    page.set_default_timeout(8000)
    errors=[]; asked=[]; slow=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    item=dict(student='An <b>x</b>',grade='Lớp 8',last='2026-12-28',reasons=[dict(kind='vang',text='Nghỉ 2 buổi liền',n=2,khongPhep=1,dates=['2026-12-25','2026-12-28'])])
    def api(r):
        u=urlparse(r.request.url)
        if u.hostname!='localhost': return r.abort()
        if u.path in ('/','/app.js','/style.css'): return r.fulfill(path='public/'+(u.path[1:] or 'index.html'))
        if u.path=='/api/teacher/attention': return r.fulfill(json=dict(ok=True,list=[item]))
        if u.path=='/api/day':
            date=u.query.split('=')[1]; asked.append(date)
            if date=='2026-01-01': slow.append(r); return
            return r.fulfill(json=dict(ok=True,records=[dict(id='new',date=date,student='Ngày mới',state='draft',status='present')]))
        r.fulfill(json=dict(ok=True,students=[student],records=[],lessons=[],progress={},reminders={}))
    page.route('**/*',api)
    page.add_init_script("sessionStorage.setItem('dd_tpass','fixture');document.execCommand=()=>{window.copied=document.activeElement.value;return true}")
    page.goto('http://localhost/'); page.wait_for_function('loadedDate')
    today=page.evaluate('todayISO()')
    page.locator('#taDate').fill(''); page.locator('#taDate').dispatch_event('change')
    assert page.locator('#taDate').input_value()==today
    assert '' not in asked and 'undefined' not in page.inner_text('body')
    page.locator('#taDate').fill('2026-01-01'); page.locator('#taDate').fill('2026-01-02')
    page.wait_for_function("dayRecs().length===1")
    slow[0].fulfill(json=dict(ok=True,records=[dict(id='old',date='2026-01-01',student='Ngày cũ',state='draft',status='present')]))
    page.wait_for_timeout(300)
    assert page.evaluate("Object.keys(recs).join()")=='new'
    page.click('#tabT'); page.wait_for_selector('#attnCard')
    assert page.inner_text('#attnTitle')=='🔔 1 em cần chú ý'
    page.click('#attnCard summary'); page.wait_for_selector('#attnList [data-attn]')
    assert page.locator('#attnList b b').count()==0
    page.evaluate("Object.defineProperty(window,'isSecureContext',{value:false})")
    page.click('#attnList [data-attn]'); page.wait_for_function('window.copied')
    text=page.evaluate('window.copied')
    assert 'đã nghỉ 2 buổi gần đây (T6, 25/12; T2, 28/12)' in text, text
    # Một trợ giảng dạy nhiều giờ trong ngày: dòng tóm tắt xuống dòng, không đẩy trang tràn ngang
    page.evaluate("""()=>{for(let i=0;i<8;i++)recs['s'+i]={...Object.values(recs)[0],id:'s'+i,date:$('tDate').value,student:'Em '+i,ta:'Nguyễn Thị Duyên',slot:'0'+i+':00 - 0'+(i+1)+':30',state:'sent'};renderTeacherKpi()}""")
    assert page.locator('#taSummary .pill').count()
    assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
    page.evaluate('teacherLogout()'); assert page.locator('#attnCard').is_hidden()
    assert not errors, errors
    page.close(); print('PASS date reset, slow day ignored, needs-attention message',flush=True)

with sync_playwright() as pw:
    browser = getattr(pw,os.getenv("BROWSER","chromium")).launch(executable_path=os.getenv("CHROMIUM_PATH") if os.getenv("BROWSER","chromium")=="chromium" else None)
    page = browser.new_page(viewport={"width":int(os.getenv("WIDTH","390")),"height":844},service_workers="block")
    page.set_default_timeout(8000)
    page.route("**/*", route)
    page.goto("http://localhost/")
    page.wait_for_function("students.length && loadedDate")
    page.evaluate("""async()=>{
      const row=addStudent('An','10',true);
      row.note='Local';queueSave(row);await flush()
    }""")
    page.wait_for_function("recs.first?.note==='Earlier'")
    assert page.evaluate("dayRecs().length===1 && !Object.keys(pending).length")
    assert posted[0]["accountId"] == "example"
    page.reload()
    with page.expect_download() as event:
        page.click("#conflicts")
    assert json.loads(event.value.path().read_text()) == posted
    check_teacher_review(browser)
    check_day_and_attention(browser)
    browser.close()
    print("PASS duplicate reload, local note recovery and account ID")
