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
    browser.close()
    print("PASS duplicate reload, local note recovery and account ID")
