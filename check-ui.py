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
    browser.close()
    print("PASS duplicate reload, local note recovery and account ID")
