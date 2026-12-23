"""Cross-service browser drill. Out-of-band codes enter only through test stdin."""

import hashlib
import json
import secrets
import sys
import time
import traceback
from pathlib import Path

from playwright.sync_api import TimeoutError as PlaywrightTimeout
from playwright.sync_api import sync_playwright

from lab.web import serve


def issue(service, name):
    if service == "factor" and time.time() % 30 > 27:
        time.sleep(3)
    print("ISSUE", service, name, flush=True)
    return input()


def stock(browser, alice, click_action):
    master = secrets.token_urlsafe(27) + "aA1!"
    secret = secrets.token_urlsafe(24)
    previous = secrets.token_urlsafe(24)
    leaks = []
    for restore in (False, True):
        page = browser.new_page(locale="en-US")
        page.set_default_timeout(15000)

        def inspect(req):
            payload = req.post_data_buffer or b""
            if any(
                x.encode() in payload
                for x in (
                    master,
                    secret,
                    previous,
                    "Fieldwork",
                    "V2 fixture",
                    "Studio desk",
                    "alternate.test",
                    "Secondary trial tag",
                    "secondary.test",
                    "JSON trial",
                    "Private demo login",
                    "Nested/Demo",
                    "Migration folder",
                    "Rehearsal group",
                    "Previous fixture marker",
                    "Migration field",
                    "Imported hidden marker",
                    "Synthetic label",
                    "Private website annotation",
                    "Imported note marker",
                    "Private migration sample",
                    "Batch fixture",
                    "migration-user-",
                    "Migration line two",
                    "migration-site.test",
                    "Private field label",
                    "Synthetic hidden marker",
                    "Changed in KeyPlover",
                    "Synthetic vault interoperability check",
                    "alice@keyplover.test",
                )
            ):
                leaks.append(True)

        page.on("request", inspect)
        if restore:
            page.goto("https://127.0.0.1:8443/#/login")
        else:
            click_action(alice, "registerVault")
            alice.on("request", inspect)
            frame = alice.frame_locator("#personal")
            frame.locator("#createVault").wait_for()
            frame.get_by_role("heading", name="Create your personal vault").wait_for()
            assert alice.evaluate(
                "document.querySelector('#personal').contentDocument===null"
            )

            frame.locator("#email").fill("first@example.com")
            frame.locator("#useSecret").check()
            key = frame.locator("#generatedKey").inner_text()
            assert key.startswith("NK1-") and len(key) == 43
            def check_key(req):
                if key.encode() in (req.post_data_buffer or b"") or key in req.url:
                    leaks.append(True)
            alice.on("request", check_key)
            frame.locator("#keyProof").fill(key)
            frame.locator("#master").fill(master)
            frame.locator("#repeat").fill(master)
            frame.locator("#createVault .primary").click()
            frame.locator('[data-a="new"]').wait_for()
            click_action(frame, "lock")
            frame.locator("#email").fill("first@example.com")
            frame.locator("#master").fill(master)
            frame.locator("#unlock .primary").click()
            frame.locator("#unlock .error").filter(has_text="Unlock failed").wait_for()
            frame.locator(".key-entry summary").click()
            wrong = key[:-1] + ("1" if key[-1] == "0" else "0")
            frame.locator("#vaultKey").fill(wrong + "|first%40example.com")
            frame.locator("#master").fill(master)
            frame.locator("#unlock .primary").click()
            frame.locator("#unlock[aria-busy=true]").wait_for(state="hidden")
            frame.locator("#unlock .error").filter(has_text="Unlock failed").wait_for()
            frame.locator(".key-entry summary").click()
            frame.locator("#vaultKey").fill(key + "|first%40example.com")
            assert frame.locator("#email").input_value() == "first@example.com"
            frame.locator("#master").fill(master)
            frame.locator("#unlock .primary").click()
            frame.locator('[data-a="new"]').wait_for()
            assert not leaks
            start = frame.locator(".vault-start")
            start.get_by_role("button", name="Try a sample import").click()
            sample = frame.locator(".samples button").first
            assert sample.evaluate("e => e === document.activeElement")
            sample.press("Enter")
            frame.locator("#choose-import summary").wait_for()
            frame.locator("#preview-only").click()
            assert frame.locator(".migration .primary").is_hidden()
            frame.locator("#preview-selection").click()
            assert not frame.locator("#save-selection").count()
            alice.keyboard.press("Escape")
            frame.locator("#clear-export").click()
            assert frame.locator("#rehearsal-notice").is_visible()
            sample.click()
            frame.locator("#preview-selection").click()
            frame.get_by_role("button", name="Close preview", exact=True).click()
            start.get_by_role("button", name="Create a login").click()
            frame.locator("#title").wait_for()
            alice.keyboard.press("Escape")
            start.wait_for()
            assert not frame.locator(".item").count()
            click_action(alice, "closeVault")
            alice.locator('[data-a="openVault"]').wait_for()
            # Stock registration creates a V2 account. Never treat it as V1.
            def ready_v2():
                later = frame.get_by_text("Add it later", exact=True)
                badge = frame.get_by_text("V2", exact=True).filter(visible=True).first
                later.or_(badge).first.wait_for(timeout=15000)
                if later.is_visible():
                    later.click()
                    frame.get_by_text("Skip to web app", exact=True).click()
                badge.wait_for(timeout=10000)
                try:
                    frame.get_by_text("Skip", exact=True).click(timeout=1500)
                except PlaywrightTimeout:
                    pass

            def close_v2():
                click_action(alice, "closeVault")
                alice.locator('[data-a="openVault"]').wait_for()

            click_action(alice, "v2new")
            assert alice.locator("#personal").evaluate("f => f.credentialless && f.contentDocument === null")
            frame.locator("input[type=email]:visible").fill("v2@example.com", timeout=12000)
            frame.get_by_text("Continue", exact=True).first.click()
            frame.locator("input[type=password]:visible").first.wait_for()
            for field in frame.locator("input[type=password]:visible").all():
                field.fill(master)
            frame.locator("input[type=checkbox]").uncheck()
            frame.get_by_role("button", name="Create account").click()
            ready_v2()
            frame.get_by_text("Add item", exact=True).first.click()
            frame.get_by_label("Item name").first.fill("V2 fixture")
            frame.get_by_label("Username").first.fill("alice@keyplover.test")
            frame.locator("input[type=password]:visible").first.fill(previous)
            frame.get_by_text("Save", exact=True).first.click()
            frame.get_by_text("View login", exact=True).first.wait_for()
            frame.get_by_text("Edit", exact=True).first.click()
            frame.locator("input[type=password]:visible").first.fill(secret)
            frame.get_by_text("Save", exact=True).first.click()
            frame.get_by_text("View login", exact=True).first.wait_for()
            close_v2()
            click_action(alice, "v2")
            frame.locator("input[type=email]:visible").fill("v2@example.com", timeout=12000)
            frame.get_by_text("Continue", exact=True).first.click()
            frame.locator("input[type=password]:visible").first.fill(master)
            frame.get_by_role("button", name="Log in", exact=True).click()
            ready_v2()
            frame.get_by_text("V2 fixture", exact=True).first.click()
            frame.get_by_text("Edit", exact=True).first.click()
            assert frame.locator("input[type=password]:visible").first.input_value() == secret
            assert not leaks
            close_v2()
            print("PASS  isolated V2 create, edit, close and fresh unlock")
            click_action(alice, "openVault")
            frame.locator("#email").fill("v2@example.com")
            frame.locator("#master").fill(master)
            with alice.expect_response(lambda r: r.url.endswith("/identity/connect/token")) as denied:
                frame.locator("#unlock .primary").click()
            assert denied.value.status == 400
            frame.locator("#unlock .error").filter(has_text="needs a newer client").wait_for()
            assert not frame.locator('[data-a="new"]').count()
            click_action(alice, "closeVault")
            page.close()
            page = browser.new_page(locale="en-US")
            page.set_default_timeout(15000)
            page.on("request", inspect)
            # Exercise the stock web client against a native V1 account.
            click_action(alice, "registerVault")
            frame.locator("#email").fill("trial@example.com")
            frame.locator("#useSecret").uncheck()
            frame.locator("#master").fill(master)
            frame.locator("#repeat").fill(master)
            frame.locator("#createVault .primary").click()
            frame.locator('[data-a="new"]').wait_for()
            click_action(alice, "closeVault")
            page.goto("https://127.0.0.1:8443/#/login")

        def click(text, page=page):
            page.get_by_text(text, exact=True).first.click()

        page.locator("input[type=email]:visible").fill("trial@example.com")
        click("Continue")
        password = master
        page.locator("input[type=password]:visible").first.fill(password)
        page.get_by_role("button", name="Log in", exact=True).click()
        extension = page.get_by_text("Add it later", exact=True)
        account = page.get_by_text("TR", exact=True).filter(visible=True).first
        extension.or_(account).first.wait_for()
        if extension.is_visible():
            click("Add it later")
            click("Skip to web app")
        account.wait_for()
        try:
            page.get_by_text("Skip", exact=True).click(timeout=3000)
        except PlaywrightTimeout:
            pass
        item = "Fieldwork"
        note = "Synthetic vault interoperability check"
        if restore:
            note = "Changed in KeyPlover"
            click("Batch fixture 09")
            page.get_by_text("View login", exact=True).first.wait_for()
            assert "Migration line two" in page.locator("textarea:visible").first.input_value()
            page.get_by_role("button", name="Close").first.click()
            click(item)
        else:
            click("Add item")
            page.get_by_label("Item name").first.fill(item)
            page.get_by_label("Username").first.fill("alice@keyplover.test")
            page.locator("input[type=password]:visible").first.fill(previous)
            page.locator("textarea:visible").fill(note)
            click("Save")
            page.get_by_text("View login", exact=True).first.wait_for()
            click("Edit")
            page.locator("input[type=password]:visible").first.fill(secret)
            click("Save")
        page.get_by_text("View login", exact=True).first.wait_for()
        if page.locator("textarea:visible").first.input_value() != note:
            raise RuntimeError("item mismatch")
        page.get_by_role("button", name="Close").first.click()
        if not restore:
            # Stock client exports stay in the disposable browser container.
            click("Tools")
            click("Export")
            downloads = []
            for extension, mime in [(".json", "application/json"), (".csv", "text/csv")]:
                page.locator("select:visible").select_option(label=extension)
                page.get_by_role("button", name="Export", exact=True).click()
                page.locator("input[type=password]:visible").fill(master)
                with page.expect_download(timeout=7000) as pending:
                    click("Continue")
                download = pending.value
                content = download.path().read_bytes()
                download.delete()
                assert secret.encode() in content
                if extension == ".json":
                    history = json.loads(content)["items"][0]["passwordHistory"]
                    assert history[0]["password"] == previous
                else:
                    assert previous.encode() not in content
                downloads.append({"name": "sample" + extension, "mimeType": mime, "buffer": content})
            page.close()
            click_action(alice, "openVault")
            frame = alice.frame_locator("#personal")
            frame.locator("#email").fill("trial@example.com")
            assert alice.evaluate(
                "document.querySelector('#personal').contentDocument===null"
            )
            frame.locator("#master").fill(master)
            frame.locator("#unlock button").click()
            frame.locator(".item").first.wait_for(timeout=7000)
            click_action(frame, "import")
            preview_requests = []
            vault_frame = frame.locator("#csv").element_handle().owner_frame()

            def track_preview(req):
                if req.frame == vault_frame:
                    preview_requests.append(True)

            alice.on("request", track_preview)
            for payload, source in zip(downloads, ("Bitwarden JSON", "Bitwarden"), strict=True):
                frame.locator("#csv").set_input_files(payload)
                if source == "Bitwarden JSON":
                    frame.locator("#history-mode").wait_for()
                    assert frame.locator("#history-mode").input_value() == "skip"
                    assert previous not in frame.locator(".migration").inner_html()
                    frame.locator("#history-mode").select_option("current")
                frame.locator(".migration [role=status]").filter(
                    has_text=f"{source} · 0 ready · 1 matching · 0 unsupported"
                ).wait_for()
                assert "Matching title, username and website" in frame.locator(".migration li").text_content()
                assert frame.locator(".migration .primary").is_disabled()
            alice.remove_listener("request", track_preview)
            assert not preview_requests
            alice.keyboard.press("Escape")
            print("PASS  stock JSON and CSV exports matched locally without preview requests")
            click_action(frame, "reveal")
            assert frame.locator(".password").inner_text() == secret
            click_action(frame, "reveal")
            click_action(frame, "editItem")
            frame.locator("#notes").fill("Changed in KeyPlover")
            frame.locator("#site").fill("https://fieldwork.test")
            click_action(frame, "addSite")
            frame.locator("#site-1").fill("https://fieldwork.test")
            assert "Websites 1 and 2 repeat an address." in frame.locator("#website-warning").inner_text()
            frame.locator("#site-1").fill("HTTP://alternate.test")
            warning = frame.locator("#website-warning")
            assert "Website 2 uses HTTP" in warning.inner_text()
            assert "alternate.test" not in warning.inner_text()
            frame.locator("#site-1").fill("https://alternate.test")
            assert frame.locator("#website-warning").is_hidden()
            frame.get_by_role("button", name="Make website 2 primary").click()
            assert frame.locator("#site").input_value() == "https://alternate.test"
            frame.locator("#tag").fill("Design")
            click_action(frame, "addTag")
            frame.locator("#extra-tags input").fill("Secondary trial tag")
            frame.locator("#edit .primary").click()
            frame.get_by_text("Changed in KeyPlover", exact=True).wait_for(timeout=6000)
            click_action(frame, "favorite")
            frame.locator('[aria-label="Remove favorite"]').wait_for(timeout=6000)
            click_action(frame, "new")
            click_action(frame, "pick:login")
            frame.locator("#title").fill("Studio desk")
            click_action(frame, "generateUser")
            suggestion = frame.locator("#username").input_value()
            assert suggestion[:-3].isalpha() and suggestion[-3:].isdigit()
            assert 9 <= len(suggestion) <= 19
            frame.locator("#add-more").click()
            click_action(frame, "addField:0")
            frame.locator("#add-more").click()
            click_action(frame, "addField:1")
            custom = frame.locator(".custom-row input")
            for n, value in enumerate(("Alias", "Desk", "Private field label", "Synthetic hidden marker")):
                custom.nth(n).fill(value)
            assert "Synthetic hidden marker" not in frame.locator("#edit").inner_html()
            # Public RFC 6238 test vector, truncated to six digits.
            seed = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"
            assert frame.locator("#edit").evaluate(
                "(form, seed) => rollingCode(seed, 59000)", seed
            ) == "287082"
            def add_extra(kind):
                frame.locator("#add-more").click()
                click_action(frame, "addField:" + kind)
                return frame.locator(".custom-row").last.locator("input")

            add_extra("section").first.fill("Support")
            question = add_extra("question")
            question.first.fill("Test question")
            assert len(question.last.input_value()) == 20
            otp = add_extra("otp").last
            otp.fill("123456")
            assert not otp.evaluate("e => e.checkValidity()")
            otp.fill(seed)
            # Intercept clipboard writes inside the disposable test frame.
            otp.evaluate("""e => {
              window.draftTest = [];
              Object.defineProperty(navigator,'clipboard',{configurable:true,value:{
                writeText: async value => window.draftTest.push(value)
              }});
            }""")
            click_action(frame, "draftCode")
            frame.locator(".draft-code").get_by_text("Six-digit code copied").wait_for()
            assert otp.evaluate("""e => {
              const copied = window.draftTest;
              delete navigator.clipboard;
              delete window.draftTest;
              return copied.length === 1 && /^[0-9]{6}$/.test(copied[0]);
            }""")
            attachment = add_extra("file").last
            content = "Test line\n" * 100
            attachment.set_input_files(dict(name="fixture.txt", mimeType="text/plain", buffer=content.encode()))
            frame.locator('.custom-row input[type=file]:valid').wait_for()
            assert seed not in frame.locator("#edit").inner_html()
            frame.locator(".password-options summary").click()
            frame.locator("#generator-mode").select_option("phrase")
            frame.locator("#separator").select_option("custom")
            frame.locator("#separator-char").fill("+")
            frame.locator("#phrase-capitalize").check()
            frame.locator("#phrase-digit").check()
            click_action(frame, "generate")
            generated = frame.locator("#password").input_value()
            assert len(generated.split("+")) == 8
            assert all(word[0].isupper() for word in generated.split("+"))
            assert sum(c.isdigit() for c in generated) == 1
            frame.locator("#edit .primary").click()
            frame.get_by_role("heading", name="Studio desk").wait_for(timeout=6000)
            click_action(frame, "lock")
            frame.locator("#email").fill("trial@example.com")
            frame.locator("#master").fill(master)
            frame.locator("#unlock button").click()
            frame.get_by_role("heading", name="Studio desk").wait_for(timeout=7000)
            assert frame.locator(".item").count() == 2
            assert frame.locator(".detail .value").first.inner_text() == suggestion
            assert frame.locator(".extra-section").inner_text() == "Support"
            assert seed not in frame.locator("body").inner_html()
            code = frame.locator(".digits")
            countdown = frame.locator(".countdown")
            countdown.wait_for(state="visible", timeout=5000)
            assert all(len(part) == 3 and part.isdigit() for part in code.inner_text().split(" · "))
            assert 1 <= int(countdown.inner_text().strip().removesuffix("s")) <= 30
            assert frame.locator(".foot time").evaluate("""e => e.textContent ===
                new Date(e.dateTime).toLocaleString("en-US",{dateStyle:"full",timeStyle:"long"})""")
            click_action(frame, "showCode:4")
            assert code.inner_text() == "••• · •••" and countdown.is_hidden()
            click_action(frame, "showCode:4")
            countdown.wait_for(state="visible", timeout=5000)
            click_action(frame, "customReveal:5")
            assert frame.locator(".custom-data .value").last.text_content() == content
            assert "Synthetic hidden marker" not in frame.locator("body").inner_html()
            search = frame.locator(".search input")
            search.fill("Private label")
            assert frame.locator(".item").count() == 0
            frame.locator("#field-filter").select_option("custom")
            assert frame.locator(".item").count() == 1
            search.fill("Synthetic hidden")
            assert frame.locator(".item").count() == 0
            search.fill("Desk")
            assert frame.locator(".item").count() == 0
            search.fill("alias")
            assert frame.locator(".item").count() == 1
            click_action(frame, "resetSearch")
            frame.locator(".item").filter(has_text="Studio desk").click()
            click_action(frame, "customReveal:1")
            frame.get_by_text("Synthetic hidden marker", exact=True).wait_for()
            workspace_control = alice.locator('[data-a="closeVault"]:visible')
            workspace_control.focus()
            assert code.inner_text() == "••• · •••" and countdown.is_hidden()
            assert frame.locator("body").evaluate("e => !e.ownerDocument.hidden")
            assert "Synthetic hidden marker" not in frame.locator("body").inner_html()
            click_action(frame, "customReveal:1")
            frame.get_by_text("Synthetic hidden marker", exact=True).wait_for()
            click_action(frame, "reveal")
            assert "Synthetic hidden marker" not in frame.locator("body").inner_html()
            assert frame.locator(".password").inner_text() == generated
            workspace_control.focus()
            assert set(frame.locator(".password").inner_text()) == {"•"}

            click_action(frame, "editItem")
            click_action(frame, "show")
            assert frame.locator("#password").get_attribute("type") == "text"
            workspace_control.focus()
            assert frame.locator("#password").get_attribute("type") == "password"
            assert frame.locator("#password").input_value() == generated
            click_action(frame, "delete")
            click_action(frame, "confirmDelete")
            frame.get_by_role("heading", name="Fieldwork").wait_for(timeout=6000)
            frame.get_by_text("https://alternate.test", exact=True).wait_for()
            frame.locator(".item-tags button").filter(has_text="Secondary trial tag").click()
            assert frame.locator(".item").count() == 1
            assert frame.locator(".item-tags button").count() == 2
            click_action(frame, "editItem")
            assert frame.locator("#site").input_value() == "https://alternate.test"
            assert frame.locator("#site-1").input_value() == "https://fieldwork.test"
            frame.locator('[data-a="removeSite"]').last.click()
            frame.locator("#undo-site").click()
            assert frame.locator("#site-1").input_value() == "https://fieldwork.test"
            frame.locator('[data-a="removeSite"]').last.click()
            assert frame.locator("#site").input_value() == "https://alternate.test"
            assert frame.locator("#tag").input_value() == "Design"
            assert frame.locator("#extra-tags input").input_value() == "Secondary trial tag"
            click_action(frame, "removeTag")
            frame.locator("#undo-tag").click()
            assert frame.locator("#extra-tags input").input_value() == "Secondary trial tag"
            click_action(frame, "removeTag")
            frame.locator("#edit .primary").click()
            frame.locator("#edit").wait_for(state="hidden")
            frame.get_by_text("https://alternate.test", exact=True).wait_for()
            # The save closes the editor before the encrypted refresh finishes.
            frame.get_by_text("https://fieldwork.test", exact=True).wait_for(state="detached")
            frame.get_by_text("https://alternate.test", exact=True).wait_for()
            click_action(frame, "import")
            frame.locator("#csv").set_input_files({
                "name": "sample.csv",
                "mimeType": "text/csv",
                "buffer": ("Title,Url,Username,Password,OTPAuth,Favorite,Archived,Tags,Notes\n"
                           "Skipped,,,,synthetic,0,0,,\n"
                           f"Sample login,https://alternate.test/other,alice@keyplover.test,{secret},,1,0,Demo,Sample").encode(),
            })
            frame.locator("#choose-import summary").click()
            frame.locator("#import-kind").select_option("similar")
            assert "Similar login in vault" in frame.locator("#import-options label:visible").inner_text()
            frame.locator(".migration .primary").click()
            frame.locator("#similar-warning").wait_for(timeout=5000)
            frame.locator("#save-selection").click()
            frame.get_by_role("heading", name="Sample login").wait_for(timeout=6000)
            frame.locator('[data-view="imported"]').click()
            totals = frame.locator("#import-totals")
            totals.locator("summary").press("Enter")
            assert "Saved file records · 2" in totals.inner_text()
            assert "Unsupported file records · 1" in totals.inner_text()
            assert "Unchecked file records" not in totals.inner_text()
            assert "1 verified" in totals.inner_text()
            assert "2 records · 0 unchecked · 0 matching · 1 unsupported" in totals.inner_text()
            assert "sample.csv" not in totals.inner_text()
            frame.locator("#import-filter").select_option("similar")
            assert totals.evaluate("e => e.open")
            assert frame.locator(".item").count() == 1
            frame.locator("#field-filter").select_option("record")
            frame.locator(".search input").fill("1")
            assert not frame.locator(".item").count()
            frame.locator(".search input").fill("2, 4-6")
            assert "Record 2 ·" in frame.locator(".item small").inner_text()
            frame.locator(".search input").fill("2, 6-4")
            assert not frame.locator(".item").count()
            frame.get_by_text("Use record numbers", exact=False).wait_for()
            related = frame.locator('[data-view="similar"]')
            assert related.locator(".count").inner_text() == "2"
            related.click()
            assert not frame.locator('#field-filter option[value="record"]').count()
            assert frame.locator(".item").count() == 2
            assert frame.locator(".group").count() == 1
            frame.locator(".item").filter(has_text="Sample login").click()
            click_action(frame, "reveal")
            assert frame.locator(".password").inner_text() == secret
            frame.locator(".matches summary").click()
            match = frame.locator(".matches button")
            assert match.locator("small").inner_text() == "alternate.test"
            match.press("Enter")
            assert frame.locator(".detail h1:focus").inner_text() == "Fieldwork"
            assert frame.locator(".password").inner_text() == "••••••••••••"
            frame.locator(".matches summary").click()
            frame.locator(".matches button").click()
            assert frame.locator(".detail h1").inner_text() == "Sample login"
            click_action(frame, "editItem")
            click_action(frame, "delete")
            click_action(frame, "confirmDelete")
            frame.get_by_text("No saved accounts share", exact=False).wait_for(timeout=6000)
            assert related.locator(".count").inner_text() == "0"
            frame.locator('[data-view="vault"]').click()
            frame.get_by_role("heading", name="Fieldwork").wait_for(timeout=6000)
            click_action(frame, "import")
            frame.locator("#csv").set_input_files({
                "name": "sample.csv",
                "mimeType": "text/csv",
                "buffer": ('"Account","Login Name","Password","Web Site","Comments"\n'
                           f'"Imported","trial","{secret}\\\\a\\"b","https://example.test","Sample"').encode(),
            })
            frame.locator("#csv-dialect").wait_for()
            assert frame.locator(".migration .primary").is_disabled()
            frame.locator("#csv-dialect").select_option("classic")
            frame.locator("#import-options input").wait_for()
            assert frame.locator(".migration .primary").is_disabled()
            frame.locator("#select-import").check()
            frame.locator(".migration .primary").click()
            assert "one backslash" in frame.locator("#dialect-summary").inner_text()
            frame.locator("#save-selection").click()
            frame.get_by_role("heading", name="Imported").wait_for(timeout=6000)
            click_action(frame, "reveal")
            assert frame.locator(".password").inner_text() == secret + '\\a"b'
            click_action(frame, "editItem")
            click_action(frame, "delete")
            click_action(frame, "confirmDelete")
            frame.get_by_role("heading", name="Fieldwork").wait_for(timeout=6000)
            click_action(frame, "import")
            frame.locator("#csv").set_input_files({
                "name": "tags.csv", "mimeType": "text/csv",
                "buffer": b'Title,Url,Username,Password,Tags\nTagged,,trial,fixture,"Desk, Group/Trial"',
            })
            frame.locator("#split-tags").wait_for()
            assert not frame.locator("#split-tags").is_checked()
            frame.locator("#split-tags").check()
            frame.locator("#import-tag").select_option(label="Tag · Group/Trial")
            assert frame.locator(".migration .primary").is_disabled()
            frame.locator("#import-options input").check()
            frame.locator(".migration .primary").click()
            frame.get_by_text("Commas in the Tags column", exact=False).wait_for()
            frame.locator("#save-selection").click()
            frame.get_by_role("heading", name="Tagged").wait_for(timeout=6000)
            assert frame.locator(".item-tags .pill").all_inner_texts() == ["Desk", "Group/Trial"]
            click_action(frame, "editItem")
            click_action(frame, "delete")
            click_action(frame, "confirmDelete")
            frame.get_by_role("heading", name="Fieldwork").wait_for(timeout=6000)
            click_action(frame, "import")
            private = {"attrs": {"type": "P"}, "items": [{
                "categoryUuid": "001", "state": "active", "favIndex": 1,
                "overview": {
                    "title": "Private demo login", "tags": ["Demo", "Nested/Demo"],
                    "url": "https://example.test",
                    "urls": [{"url": "https://example.test", "label": ""},
                             {"url": "https://secondary.test"}],
                },
                "details": {
                    "loginFields": [
                        {"type": "T", "name": "optional", "value": ""},
                        {"designation": "username", "type": "N", "value": "000123"},
                        {"designation": "password", "fieldType": "P", "value": secret},
                    ],
                    "sections": [{"title": "Trial", "fields": [
                        {"title": "Migration field", "value": {"concealed": "Imported hidden marker"}},
                        {"title": "Label", "value": {"string": "Synthetic label"}},
                    ]}],
                    "passwordHistory": [{"value": "Previous fixture marker", "time": 1500000000}],
                    "notesPlain": "Imported note marker\nMigration line two",
                },
            }]}
            frame.locator("#csv").set_input_files({
                "name": "export.data", "mimeType": "application/octet-stream",
                "buffer": json.dumps({"accounts": [{"vaults": [private]}]}).encode(),
            })
            frame.locator("#history-mode").wait_for()
            assert frame.locator(".migration .primary").is_disabled()
            frame.locator("#history-mode").select_option("current")
            row = frame.locator("#import-options input")
            row.wait_for()
            assert not row.is_checked()
            assert "Previous fixture marker" not in frame.locator("dialog").inner_html()
            frame.locator("#import-kind").select_option(label="Current password only · 1")
            assert row.is_visible() and not row.is_checked()
            frame.locator("#import-kind").select_option("")
            row.check()
            frame.locator("#import-scope").select_option("custom")
            for query in ("Imported hidden marker", "Synthetic label", "Imported note marker"):
                frame.locator("#import-search").fill(query)
                assert not frame.locator("#import-options label:visible").count()
            frame.locator("#import-search").fill("FIELD trial")
            assert frame.locator("#import-options label:visible").count() == 1
            assert row.is_checked()
            frame.locator("#clear-import-filters").click()
            for marker in ("Imported hidden marker", "Migration field", "Synthetic label"):
                assert marker not in frame.locator("dialog").inner_html()
            frame.locator("#import-coverage summary").click()
            assert frame.locator("#import-coverage dd").all_inner_texts()[-2:] == ["1", "1"]
            frame.locator("#import-tag").select_option(label="Tag · Nested/Demo")
            assert frame.locator("#import-options input:visible").count() == 1
            frame.locator(".migration .primary").click()
            frame.locator("#save-selection").click()
            frame.get_by_role("heading", name="Private demo login").wait_for(timeout=6000)
            click_action(frame, "reveal")
            assert frame.locator(".password").inner_text() == secret
            assert "000123" in frame.locator(".item").filter(has_text="Private demo login").inner_text()
            assert "Migration line two" in frame.locator(".note").inner_text()
            assert "Nested/Demo" in frame.locator(".item-tags").inner_text()
            assert frame.locator(".custom-data small").all_inner_texts() == [
                "Trial · Migration field", "Trial · Label",
            ]
            assert frame.locator(".custom-data .value").last.inner_text() == "Synthetic label"
            assert "Imported hidden marker" not in frame.locator("body").inner_html()
            click_action(frame, "customReveal:0")
            assert frame.locator(".custom-data .value").first.inner_text() == "Imported hidden marker"
            click_action(frame, "customReveal:0")
            frame.locator('[data-view="imported"]').click()
            frame.locator("#batch-tag").select_option(":Nested/Demo")
            frame.locator("#import-filter").select_option("favorite")
            assert "Private demo login" in frame.locator(".item").inner_text()
            for check in ("loginNotes", "multiline", "multiSite", "multiTag", "textField", "hiddenField"):
                frame.locator("#import-filter").select_option(check)
                assert "Private demo login" in frame.locator(".item").inner_text()
            frame.locator('[data-view="vault"]').click()
            frame.locator("#field-filter").select_option("tree")
            frame.locator(".search input").fill("Nest")
            assert not frame.locator(".item").count()
            frame.locator(".search input").fill("nested")
            assert "Private demo login" in frame.locator(".item").inner_text()
            click_action(frame, "resetSearch")
            frame.locator(".item").filter(has_text="Private demo login").click()
            assert "secondary.test" in frame.locator("body").inner_text()
            click_action(frame, "editItem")
            frame.get_by_role("button", name="Convert to hidden field").press("Enter")
            assert frame.locator(".custom-row input[type=password]").count() == 2
            assert not frame.locator('[data-a="hideField"]').count()
            frame.locator("#edit .primary").click()
            frame.locator('[data-a="customReveal:1"]').wait_for(timeout=6000)
            assert "Synthetic label" not in frame.locator("body").inner_html()
            click_action(frame, "customReveal:1")
            assert frame.locator(".custom-data .value").last.inner_text() == "Synthetic label"
            click_action(frame, "customReveal:1")
            click_action(frame, "editItem")
            assert not frame.locator('[data-a="hideField"]').count()
            click_action(frame, "delete")
            click_action(frame, "confirmDelete")
            frame.get_by_role("heading", name="Fieldwork").wait_for(timeout=6000)
            click_action(frame, "import")
            private["items"] = [{
                "categoryUuid": "005", "state": "active", "favIndex": 0,
                "overview": {"title": "Standalone example", "url": "https://demo.test",
                             "urls": [{"url": "https://demo.test", "label": "Private website annotation"}]},
                "details": {"loginFields": [], "password": secret, "notesPlain": "Sample"},
            }]
            frame.locator("#csv").set_input_files({
                "name": "export.data", "mimeType": "application/octet-stream",
                "buffer": json.dumps({"accounts": [{"vaults": [private]}]}).encode(),
            })
            frame.locator("#website-labels").wait_for()
            assert not frame.locator("#website-labels").is_checked()
            assert frame.locator(".migration .primary").is_disabled()
            frame.locator("#website-labels").check()
            standalone = frame.locator("#import-options input")
            standalone.wait_for()
            assert not standalone.is_checked()
            standalone.check()
            assert secret not in frame.locator("dialog").inner_html()
            assert "Private website annotation" not in frame.locator("dialog").inner_html()
            frame.locator(".migration .primary").click()
            frame.locator("#save-selection").click()
            frame.get_by_role("heading", name="Standalone example").wait_for(timeout=6000)
            frame.locator('[data-view="imported"]').click()
            frame.locator("#batch-tag").select_option(":")
            assert "Standalone example" in frame.locator(".item").inner_text()
            frame.locator("#import-filter").select_option("noSite")
            assert not frame.locator(".item").count()
            frame.locator("#import-filter").select_option("noUsername")
            assert "Standalone example" in frame.locator(".item").inner_text()
            frame.locator('[data-view="vault"]').click()
            frame.locator(".item").filter(has_text="Standalone example").click()
            assert "Imported website 1 label" in frame.locator(".custom-data").inner_text()
            assert "Private website annotation" not in frame.locator("body").inner_html()
            click_action(frame, "customReveal:0")
            assert frame.locator(".custom-data .value").inner_text() == "Private website annotation"
            click_action(frame, "reveal")
            assert frame.locator(".password").inner_text() == secret
            click_action(frame, "editItem")
            assert frame.locator("#username").input_value() == ""
            assert frame.locator("#site").input_value() == "https://demo.test"
            click_action(frame, "delete")
            click_action(frame, "confirmDelete")
            frame.get_by_role("heading", name="Fieldwork").wait_for(timeout=6000)
            click_action(frame, "import")
            private["items"] = [{
                "categoryUuid": "003", "state": "active", "favIndex": 1,
                "overview": {"title": " Private text note ", "tags": [" Demo ", "Work/Test "]},
                "details": {"notesPlain": "\r\nImported note marker\rMigration line two"},
            }]
            frame.locator("#csv").set_input_files({
                "name": "export.data", "mimeType": "application/octet-stream",
                "buffer": json.dumps({"accounts": [{"vaults": [private]}]}).encode(),
            })
            frame.locator("#choose-import summary").click()
            frame.locator("#import-kind").select_option("note")
            assert "Imported note marker" not in frame.locator("dialog").inner_html()
            frame.locator(".migration .primary").click()
            frame.get_by_role("heading", name="Private text note").wait_for(timeout=6000)
            assert frame.locator(".note").text_content() == "\nImported note marker\nMigration line two"
            click_action(frame, "editItem")
            assert frame.locator("#notes").input_value() == "\nImported note marker\nMigration line two"
            frame.locator("#edit .primary").click()
            frame.locator("#toast").filter(has_text="Item saved").wait_for(timeout=6000)
            frame.get_by_role("heading", name="Private text note").wait_for(timeout=6000)
            assert frame.locator(".item-tags .pill").count() == 2
            click_action(frame, "import")
            private["items"][0]["overview"]["tags"].reverse()
            frame.locator("#csv").set_input_files({
                "name": "export.data", "mimeType": "application/octet-stream",
                "buffer": json.dumps({"accounts": [{"vaults": [private]}]}).encode(),
            })
            frame.get_by_text("Review skipped records", exact=True).click()
            frame.get_by_text("Check tags.", exact=False).wait_for()
            assert frame.locator(".migration .primary").is_disabled()
            assert "Imported note marker" not in frame.locator("dialog").inner_html()
            assert "Private text note" not in frame.locator("dialog").inner_html()
            frame.locator(".open-match").press("Enter")
            assert frame.locator(".detail h1:focus").inner_text() == "Private text note"
            assert not frame.locator('[data-a="reveal"]').count()
            click_action(frame, "editItem")
            assert not frame.locator("#password").count()
            click_action(frame, "delete")
            click_action(frame, "confirmDelete")
            frame.get_by_role("heading", name="Fieldwork").wait_for(timeout=6000)
            click_action(frame, "import")
            export = {"encrypted": False, "folders": [
                {"id": "test", "name": "Migration folder"},
            ], "items": [{
                "type": 1, "name": "JSON trial", "folderId": "test",
                "notes": "Imported note marker", "favorite": True,
                "passwordHistory": [{"password": "Previous fixture marker"}],
                "fields": [
                    {"type": 1, "name": "Migration field", "value": "Imported hidden marker"},
                    {"type": 0, "name": "Extra label", "value": "Masked after transfer"},
                ],
                "login": {
                    "username": "trial", "password": secret,
                    "uris": [{"uri": "https://example.test", "match": 0},
                             {"uri": "https://secondary.test", "match": 5},
                             {"uri": "http://pattern.test/.*", "match": 4},
                             {"uri": "https://example.test", "match": 3}],
                },
            }]}
            frame.locator("#csv").set_input_files({
                "name": "trial.json", "mimeType": "application/json",
                "buffer": json.dumps(export).encode(),
            })
            frame.locator("#history-mode").wait_for()
            assert frame.locator(".migration .primary").is_disabled()
            frame.locator("#history-mode").select_option("current")
            row = frame.locator("#import-options input")
            row.wait_for()
            assert not row.is_checked()
            assert "Previous fixture marker" not in frame.locator("dialog").inner_html()
            frame.locator("#import-kind").select_option(label="Current password only · 1")
            assert row.is_visible() and not row.is_checked()
            frame.locator("#import-kind").select_option("")
            row.check()
            frame.locator("#import-coverage summary").click()
            assert frame.locator("#import-coverage dd").all_inner_texts() == [
                "1", "0", "4", "1", "1", "1", "1",
            ]
            assert not frame.locator("#hide-import-text").is_checked()
            frame.locator("#hide-import-text").check()
            frame.locator("#login-batch-tag").fill("Rehearsal group")
            assert frame.locator("#import-coverage dd").all_inner_texts()[-2:] == ["0", "2"]
            frame.locator("#import-scope").select_option("custom")
            frame.locator("#import-search").fill("Masked after transfer")
            assert not frame.locator("#import-options label:visible").count()
            frame.locator("#import-search").fill("label")
            assert frame.locator("#import-options label:visible").count() == 1
            frame.locator("#clear-import-filters").click()
            frame.locator("#import-kind").select_option("repeatedSite")
            assert "Repeated address with different rules" in frame.locator("#import-options label:visible").inner_text()
            frame.locator("#import-kind").select_option("matchRules")
            rule_summary = frame.locator("#import-options label:visible").inner_text()
            assert "Website rules: Base domain, Never, Regular expression" in rule_summary
            assert "HTTP pattern: 3" in rule_summary
            assert "Unencrypted HTTP" not in rule_summary
            assert "pattern.test" not in rule_summary
            frame.locator("#import-scope").select_option("site")
            for query, count in [("SECONDARY.test", 1), ("pattern.test /.*", 1), ("trial", 0)]:
                frame.locator("#import-search").fill(query)
                assert frame.locator("#import-options label:visible").count() == count
            frame.locator("#import-search").fill("")
            for key in ["rule0", "rule4", "rule5", "noOrigin"]:
                frame.locator("#import-kind").select_option(key)
                assert frame.locator("#import-options label:visible").count() == 1
            assert frame.locator('#import-kind option[value="rule1"]').evaluate("o => o.hidden")
            frame.locator("#import-kind").select_option("reuse")
            assert frame.locator("#import-options label:visible").count() == 1
            assert frame.locator("#reuse-scope").is_visible()
            assert "Group 1 · Also in vault" in frame.locator("#import-options label").inner_text()
            assert frame.locator("#reuse-group").is_hidden()
            frame.locator("#clear-import-filters").click()
            frame.locator("#import-checks summary").click()
            assert frame.locator("#import-checks dd").first.inner_text() == "1"
            for marker in ("Imported hidden marker", "Migration field", "Imported note marker"):
                assert marker not in frame.locator("dialog").inner_html()
            frame.locator(".migration .primary").click()
            assert "Rehearsal group" in frame.locator("#batch-summary").inner_text()
            assert "Saving 1 custom text field as hidden" in frame.locator("#mask-summary").inner_text()
            frame.get_by_text("Current passwords only for 1 selected login", exact=False).wait_for()
            frame.locator("#save-selection").click()
            frame.get_by_role("heading", name="JSON trial").wait_for(timeout=6000)
            frame.locator("dialog").wait_for(state="hidden")
            frame.get_by_text("https://secondary.test", exact=True).wait_for()
            frame.locator('[aria-label="Remove favorite"]').wait_for()
            assert frame.locator(".item-tags .pill").all_inner_texts() == ["Migration folder", "Rehearsal group"]
            assert frame.locator(".note").inner_text() == "Imported note marker"
            assert frame.locator(".custom-data small").all_inner_texts() == ["Migration field", "Extra label"]
            assert "Masked after transfer" not in frame.locator("body").inner_html()
            click_action(frame, "customReveal:1")
            assert frame.locator(".custom-data .value").last.inner_text() == "Masked after transfer"
            click_action(frame, "customReveal:1")
            assert "Imported hidden marker" not in frame.locator("body").inner_html()
            click_action(frame, "customReveal:0")
            assert frame.locator(".custom-data .value").first.inner_text() == "Imported hidden marker"
            click_action(frame, "customReveal:0")
            assert "Imported hidden marker" not in frame.locator("body").inner_html()
            frame.get_by_text("Website · Match rule · Base domain", exact=True).wait_for()
            frame.get_by_text("Website 2 · Match rule · Never", exact=True).wait_for()
            frame.get_by_text("Website 3 · HTTP pattern · Match rule · Regular expression", exact=True).wait_for()
            assert not frame.locator('[data-a="sameHost:2"]').count()
            frame.locator("#field-filter").select_option("hostname")
            frame.locator(".search input").fill("pattern.test")
            assert not frame.locator(".item").count()
            frame.locator("#field-filter").select_option("origin")
            for address, count in [
                ("https://secondary.test:443/path", 1), ("http://secondary.test", 0),
                ("https://secondary.test:8443", 0), ("http://pattern.test", 0),
            ]:
                frame.locator(".search input").fill(address)
                assert frame.locator(".item").filter(has_text="JSON trial").count() == count
            frame.locator(".search input").fill("pattern.test")
            frame.locator("#field-filter").select_option("hostTree")
            assert not frame.locator(".item").count()
            frame.locator(".search input").fill("test")
            assert frame.locator(".item").filter(has_text="JSON trial").count() == 1
            frame.locator("#field-filter").select_option("pattern")
            frame.locator(".search input").fill("/.*")
            assert frame.locator(".item").count() == 1
            assert "JSON trial" in frame.locator(".item").inner_text()
            frame.locator(".item").click()
            click_action(frame, "sameHost:1")
            assert frame.locator(".search input").input_value() == "secondary.test"
            assert frame.locator(".item").count() == 1
            assert "JSON trial" in frame.locator(".item").inner_text()
            frame.locator('[data-view="imported"]').click()
            frame.locator("#import-filter").select_option("repeatedSite")
            assert "JSON trial" in frame.locator(".item").inner_text()
            for key in ["rule0", "rule4", "rule5", "noOrigin"]:
                frame.locator("#import-filter").select_option(key)
                assert "JSON trial" in frame.locator(".item").inner_text()
            frame.locator("#import-filter").select_option("matchRules")
            assert "JSON trial" in frame.locator(".item").inner_text()
            frame.locator("#import-filter").select_option("reuse")
            assert frame.locator(".item").count() == 1
            assert "JSON trial" in frame.locator(".item").inner_text()
            frame.locator('[data-view="reuse"]').click()
            assert not frame.locator("#import-filter").count()
            assert frame.locator(".item").count() == 2
            assert frame.locator(".group").count() == 1
            assert secret not in frame.locator("body").inner_html()
            frame.locator('[data-view="vault"]').click()
            frame.locator(".item").filter(has_text="JSON trial").click()
            click_action(frame, "reveal")
            assert frame.locator(".password").inner_text() == secret
            click_action(frame, "editItem")
            click_action(frame, "delete")
            click_action(frame, "confirmDelete")
            frame.get_by_role("heading", name="Fieldwork").wait_for(timeout=6000)
            assert frame.locator('[data-view="reuse"] .count').inner_text() == "0"
            frame.locator('[data-view="trash"]').click()
            frame.locator(".item").filter(has_text="JSON trial").click()
            assert frame.locator('[data-a="restore"]').is_visible()
            assert not frame.locator('[data-a="reveal"],[data-a="editItem"]').count()
            assert "secondary.test" not in frame.locator("body").inner_text()
            click_action(frame, "restore")
            frame.get_by_text("https://secondary.test", exact=True).wait_for(timeout=6000)
            click_action(frame, "editItem")
            frame.get_by_role("button", name="Move up one position for website 3").press("Enter")
            assert frame.locator("#site").input_value() == "https://example.test"
            assert frame.locator("#site-1").input_value() == "http://pattern.test/.*"
            assert "Regular expression" in frame.locator('label[for="site-1"]').inner_text()
            assert "uses HTTP" not in frame.locator("#website-warning").inner_text()
            assert frame.locator("#site-1").evaluate("e => e === document.activeElement")
            frame.get_by_role("button", name="Make website 3 primary").click()
            assert "Never" in frame.locator('label[for="site"]').inner_text()
            assert "Base domain" in frame.locator('label[for="site-1"]').inner_text()
            frame.get_by_role("button", name="Move up one position for website 3").click()
            frame.locator("#edit .primary").click()
            frame.get_by_text("Website · Match rule · Never", exact=True).wait_for(timeout=6000)
            frame.get_by_text("Website 2 · HTTP pattern · Match rule · Regular expression", exact=True).wait_for()
            frame.get_by_text("Website 3 · Match rule · Base domain", exact=True).wait_for()
            frame.get_by_text("Website 4 · Match rule · Exact", exact=True).wait_for()
            click_action(frame, "reveal")
            assert frame.locator(".password").inner_text() == secret
            click_action(frame, "editItem")
            click_action(frame, "delete")
            click_action(frame, "confirmDelete")
            frame.get_by_role("heading", name="Fieldwork").wait_for(timeout=6000)
            click_action(frame, "import")
            note_export = {"encrypted": False, "folders": [], "items": [{
                "type": 2, "name": "Trial memo", "secureNote": {"type": 0},
                "notes": "Private migration sample",
            }]}
            frame.locator("#csv").set_input_files({
                "name": "memo.json", "mimeType": "application/json",
                "buffer": json.dumps(note_export).encode(),
            })
            frame.locator("#choose-import summary").click()
            assert "Private migration sample" not in frame.locator("dialog").inner_html()
            frame.locator(".migration .primary").click()
            frame.get_by_text("Private migration sample", exact=True).wait_for(timeout=6000)
            frame.locator('[data-view="imported"]').click()
            assert frame.locator(".item").count() == 1
            assert "Trial memo" in frame.locator(".item").inner_text()
            frame.locator('[data-view="vault"]').click()
            frame.locator(".item").filter(has_text="Trial memo").click()
            assert not frame.locator('[data-a="reveal"]').count()
            click_action(frame, "editItem")
            assert not frame.locator("#password").count()
            click_action(frame, "delete")
            click_action(frame, "confirmDelete")
            frame.get_by_role("heading", name="Fieldwork").wait_for(timeout=6000)
            frame.locator("#toast").wait_for(state="hidden")
            if Path("/shots").is_dir():
                alice.screenshot(path="/shots/live-custom.png")
            # Exercise bulk confirmation against the isolated encrypted store.
            batch = {
                "name": "batch.csv",
                "mimeType": "text/csv",
                "buffer": ("Title,Url,Username,Password,OTPAuth,Favorite,Archived,Tags,Notes\r\n" +
                    "".join(f'Batch fixture {i:02},https://migration-site.test,migration-user-{i},'
                            f'"{secret},{i}",,{i % 2},0,Demo,"Příliš, žluťoučký\nMigration line two"\r\n'
                            for i in range(10))).encode("utf-8-sig"),
            }
            click_action(frame, "import")
            frame.locator("#csv").set_input_files(batch)
            frame.locator(".migration .primary").click()
            frame.locator("#save-selection").click()
            frame.locator("dialog").wait_for(state="hidden", timeout=15000)
            frame.locator('[data-view="imported"]').click()
            assert frame.locator(".item").count() == 10
            assert frame.locator(".item .gold").count() == 5
            frame.locator("#batch-tag").select_option(":Demo")
            frame.locator("#import-filter").select_option("favorite")
            assert frame.locator(".item").count() == 5
            sort = frame.locator("#sort-order")
            assert sort.input_value() == "file"
            assert frame.locator(".item strong").all_inner_texts() == [
                f"Batch fixture {i:02}" for i in range(1, 10, 2)
            ]
            sort.select_option("desc")
            assert frame.locator(".item strong").first.inner_text() == "Batch fixture 09"
            sort.select_option("file")
            assert frame.locator(".item strong").first.inner_text() == "Batch fixture 01"
            click_action(frame, "resetSearch")
            assert frame.locator("#batch-tag").input_value() == ""
            assert frame.locator(".item").count() == 10
            click_action(frame, "lock")
            frame.locator("#email").fill("trial@example.com")
            frame.locator("#master").fill(master)
            frame.locator("#unlock button").click()
            frame.locator(".item").filter(has_text="Batch fixture 09").click()
            assert frame.locator(".note").inner_text() == "Příliš, žluťoučký\nMigration line two"
            click_action(frame, "reveal")
            assert frame.locator(".password").inner_text() == f"{secret},9"
            click_action(frame, "import")
            frame.locator("#csv").set_input_files(batch)
            frame.locator(".migration [role=status]").filter(has_text="10 matching").wait_for()
            assert frame.locator(".migration .primary").is_disabled()
            alice.keyboard.press("Escape")
            click_action(alice, "closeVault")
            alice.locator('[data-a="openVault"]').wait_for()
            assert not leaks
            continue
        click("TR")
        click("Lock now")
        locked = (
            page.get_by_text("Your vault is locked", exact=True)
            .filter(visible=True)
            .first
        )
        locked.wait_for()
        page.close()

        assert not leaks
    print(
        "PASS  stock to custom to stock login, edit, favorite, create, lock, trash and plaintext checks"
    )


def check_health(page, requests):
    before = len(requests)
    # Modify only the disposable in-memory preview, then restore its encrypted records.
    page.evaluate("""() => {
      const fixture = (id,password,site,extra={}) => ({
        id, title:"Example "+id, updated:new Date().toISOString(), password, site, ...extra
      });
      const shared = "synthetic shared example";
      const expiry = value => [{type:0, name:"[NK1/date] Expiry", value}];
      items = [
        fixture("one",shared,"https://github.com",{custom:expiry("2027-01-31")}),
        fixture("two",shared,"https://github.com.invalid",{custom:expiry("2027-02-01")}),
        fixture("three","12345","http://accounts.google.com",{hasTotp:true}),
        fixture("four","Synthetic unique test 19","https://dropbox.com",{hasPasskey:true}),
        fixture("five","","",{kind:"note"}),
      ];
      reused = passwordGroups(items);
      shell();
    }""")
    assert page.evaluate("""() => {
      const report = healthReport(items,reused,new Date(2027,0,1));
      return [...report.findings.expiry];
    }""") == ["one"]
    assert page.evaluate("healthReport([],new Map()).score") is None
    page.locator('aside [data-view="health"]').evaluate("e => e.click()")
    assert page.locator(".vh-meter strong").inner_text() == "250"
    for check, count in dict(reused=2, weak=1, passkeys=2, mfa=1, insecure=1).items():
        assert page.locator(".vh-" + check + " strong").inner_text() == str(count)
    assert page.locator(".vh-scroll").evaluate("e=>e.scrollWidth<=e.clientWidth")
    assert "synthetic shared example" not in page.locator("body").inner_html()
    sample = hashlib.sha1(b"synthetic shared example").hexdigest()
    def load_list(body):
        page.locator("#breach-file").set_input_files(
            dict(name="test.txt", mimeType="text/plain", buffer=body.encode())
        )
    load_list(sample + ":2\r\n" + "0" * 40 + ":1")
    page.locator("#breach-check").get_by_text("2 of 4 items matched", exact=False).wait_for()
    assert sample not in page.content().lower()
    page.locator('#breach-check [data-a="nav"]').click()
    assert page.locator(".item").count() == 2
    page.locator(".vh-return").click()
    load_list(sample + ":1\ninvalid")
    page.locator("#breach-check").get_by_text("Not checked", exact=False).wait_for()
    assert not page.locator('#breach-check [data-a="nav"]').count()
    load_list("0" * 40)
    page.locator("#breach-check").get_by_text("0 of 4 items matched", exact=False).wait_for()
    # Exercise the bounded large-file path with a synthetic sorted Blob.
    if page.viewport_size["width"] > 800:
        target = hashlib.sha1(b"Synthetic unique test 19").hexdigest().upper()
        page.locator("#breach-file").evaluate("""(input, hash) => {
          const transfer = new DataTransfer();
          transfer.items.add(new File([("0".repeat(40)+":1\\n").repeat(400000),
            hash+":2\\n", ("F".repeat(40)+":3\\n").repeat(400000)],"synthetic.txt"));
          input.files = transfer.files;
          input.dispatchEvent(new Event("change",{bubbles:true}));
        }""", target)
        page.locator('[data-a="sortedBreach"]').click()
        page.locator("#breach-check").get_by_text("1 of 4 items matched", exact=False).wait_for()
        assert page.locator(".vh-meter strong").inner_text() == "0"
    page.locator('[data-a="clearBreach"]').click()
    assert page.locator(".vh-meter strong").inner_text() == "250"
    page.locator('[data-a="muteCheck:mfa"]').click()
    assert not page.locator(".vh-mfa").count()
    page.locator('[data-a="restoreChecks"]').click()
    page.locator('.vh-reused [data-a="nav"]').click()
    assert page.locator(".item").count() == 2
    page.locator(".vh-return").click()
    page.locator(".search input").fill("Example four")
    assert page.locator(".item").count() == 1
    assert len(requests) == before
    page.evaluate("refresh(generation,true)")


def preview(browser, base):
    for width in (1360, 390):
        page = browser.new_page(viewport={"width": width, "height": 820})
        page.set_default_timeout(6000)
        requests = []
        page.on("request", lambda req, seen=requests: seen.append(req.url))
        page.goto(base)
        page.locator(".item").first.wait_for()
        assert page.locator(".item").count() == 8
        check_health(page, requests)
        assert page.request.get(base + "api/state").status == 404
        assert page.request.get(base + "items/store.js").status == 404
        assert (
            "connect-src 'none'"
            in page.request.get(base).headers["content-security-policy"]
        )
        assert not page.evaluate(
            "document.cookie || localStorage.length || sessionStorage.length"
        )
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
        if Path("/shots").is_dir():
            page.screenshot(path=f"/shots/custom-{width}.png")
        page.locator('[data-a="new"]').click()
        assert page.locator(".type-grid button").count() == 6
        assert page.locator(".kind-login").first.evaluate("e=>e.offsetHeight<50")
        page.locator("#type-search").fill("example.com")
        page.locator("#type-search").press("Enter")
        assert page.locator("#site").input_value() == "https://example.com"
        page.locator('[data-a="choose"]').click()
        page.locator('[data-a="pick:note"]').click()
        assert not page.locator("#password").count()
        page.locator("#title").fill("Sample memo")
        page.locator("#notes").fill("Synthetic note body")
        page.keyboard.press("Escape")
        page.locator("#discard-choice").wait_for()
        assert page.locator('[data-a="keep"]').evaluate("e => e === document.activeElement")
        page.keyboard.press("Escape")
        page.locator("#notes").wait_for()
        assert page.locator("#notes").input_value() == "Synthetic note body"
        assert page.locator("#notes").evaluate("e => e === document.activeElement")
        for control in (".edit-foot [data-a=cancel]", ".edit-bar [data-a=cancel]", "[data-a=choose]"):
            page.locator(control).click()
            page.locator('[data-a="keep"]').click()
            assert page.locator("#notes").input_value() == "Synthetic note body"
        assert page.locator(".edit-body").evaluate("e=>e.scrollWidth<=e.clientWidth")
        page.locator("#edit .primary").click()
        page.get_by_text("Synthetic note body", exact=True).wait_for()
        page.evaluate("""Object.defineProperty(navigator, 'clipboard', {
            value: { writeText: async text => { window.testCopy = text } }
        })""")
        page.get_by_role("button", name="Copy notes").click()
        assert page.evaluate("window.testCopy") == "Synthetic note body"
        page.reload()
        page.locator(".item").first.wait_for()
        if width < 830:
            page.locator('header [data-a="menu"]').click()
        tag_search = page.locator("#tag-search")
        tag_search.click()
        tag_search.fill("absent")
        page.get_by_text("No matching tags").wait_for()
        tag_search.press("Escape")
        assert page.locator(".navtag:visible").count() == 4
        tag_search.fill("DeSi")
        tag_search.press("Enter")
        assert page.locator(".item").count() == 2
        if width < 830:
            page.locator('header [data-a="menu"]').click()
        page.locator('[data-view="vault"]').click()
        search = page.locator(".search input")
        rows = page.locator(".item")
        search.press("ArrowDown")
        assert rows.first.evaluate("e => e === document.activeElement")
        page.keyboard.press("End")
        assert rows.last.evaluate("e => e === document.activeElement")
        page.keyboard.press("Home")
        page.keyboard.press("ArrowUp")
        assert search.evaluate("e => e === document.activeElement")
        search.fill("orbit")
        search.press("Enter")
        assert page.locator(".detail h1").evaluate("e => e === document.activeElement")
        page.locator('[data-a="reveal"]').click()
        page.keyboard.press("Escape")
        assert rows.first.evaluate("e => e === document.activeElement")
        assert set(page.locator(".password").text_content()) == {"•"}
        page.keyboard.press("/")
        assert search.evaluate("e => e === document.activeElement")
        search.fill(" DESIGN   layers ")
        assert page.locator(".item").count() == 1
        page.locator("#field-filter").select_option("tag")
        assert page.locator(".item").count() == 0
        search.fill("design")
        assert page.locator(".item").count() == 2
        page.locator("#type-filter").select_option("note")
        assert page.locator(".item").count() == 0
        page.locator('[data-a="resetSearch"]').click()
        assert page.locator(".item").count() == 8
        search.fill("illustrations")
        assert page.locator(".item").count() == 0  # Private notes stay out of search.
        search.fill("orbit")
        assert page.locator(".item").count() == 1
        page.locator(".item").click()
        page.get_by_role("heading", name="Orbit Mail").wait_for()
        before_lookup = len(requests)
        page.locator('[data-a="sameUser"]').click()
        assert search.input_value() == "alice@orbit.test"
        assert page.locator("#field-filter").input_value() == "exactUser"
        assert rows.count() == 1
        for term in ("alice", "Alice@orbit.test", "alice+test@orbit.test", "alice@orbit.test "):
            search.fill(term)
            assert not rows.count()
        search.fill("alice@orbit.test")
        rows.first.click()
        page.locator('[data-a="sameHost:0"]').click()
        assert search.input_value() == "orbit.test"
        assert page.locator("#field-filter").input_value() == "hostname"
        for term in ("test", "sub.orbit.test", "orbit.test.other.test", "https://other.test/orbit.test"):
            search.fill(term)
            assert page.locator(".item").count() == 0
        search.fill("https://ORBIT.test:8443/path")
        assert page.locator(".item").count() == 1
        assert len(requests) == before_lookup
        page.locator(".item").click()
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
        page.locator('[data-a="editItem"]').click()
        username = page.locator("#username")
        original_user = username.input_value()
        before_suggestion = len(requests)
        tag_address = page.get_by_role("button", name="Add random email tag")
        for invalid in ("demo", "a..b@example.test", "a+b@example.test", "a@b@c.test",
                        "a@example", "a" * 56 + "@example.test"):
            username.fill(invalid)
            assert not tag_address.count()
        username.fill("sample@example.test")
        tag_address.click()
        tagged = username.input_value()
        assert tagged.startswith("sample+") and tagged.endswith("@example.test")
        assert len(tagged) == len("sample@example.test") + 9
        assert not tag_address.count()
        page.locator("#undo-user").click()
        assert username.input_value() == "sample@example.test"
        username.fill(original_user)
        suggest = page.get_by_role("button", name="Suggest username")
        suggest.click()
        suggest.click()
        assert username.input_value() != original_user
        page.locator("#undo-user").click()
        assert username.input_value() == original_user
        suggest.click()
        username.fill(original_user)
        assert page.locator("#undo-user").is_hidden()
        assert len(requests) == before_suggestion
        old = page.locator("#password").input_value()
        page.locator('[data-a="generate"]').click()
        generated = page.locator("#password").input_value()
        assert old != generated and len(generated) == 24
        page.locator(".password-options summary").click()
        allowed = page.locator("#allowed-symbols")
        for invalid in ("", "a1", " !", "é"):
            allowed.fill(invalid)
            page.locator('[data-a="generate"]').click()
            assert allowed.get_attribute("aria-invalid") == "true"
            assert page.locator("#password").input_value() == generated
        mode = page.locator("#generator-mode")
        mode.select_option("phrase")
        assert page.locator("#password").input_value() == generated
        page.locator('[data-a="generate"]').click()
        phrase = page.locator("#password").input_value()
        assert len(phrase.split(".")) == 8
        assert phrase.islower() and not any(c.isdigit() for c in phrase)
        page.locator("#phrase-capitalize").check()
        page.locator("#phrase-digit").check()
        assert page.locator("#password").input_value() == phrase
        page.locator("#word-count").press("End")
        page.locator("#separator").select_option("_")
        page.locator('[data-a="generate"]').click()
        phrase = page.locator("#password").input_value()
        assert len(phrase.split("_")) == 12
        assert all(word[0].isupper() for word in phrase.split("_"))
        assert sum(c.isdigit() for c in phrase) == 1
        page.locator("#separator").select_option("-")
        page.locator('[data-a="generate"]').click()
        hyphenated = page.locator("#password").input_value()
        assert hyphenated.count("-") >= 11  # The word list can contain hyphens.
        page.locator("#separator").select_option("custom")
        separator = page.locator("#separator-char")
        for invalid in ("", "a", "##"):
            separator.fill(invalid)
            page.locator('[data-a="generate"]').click()
            assert separator.get_attribute("aria-invalid") == "true"
            assert separator.evaluate("e => document.activeElement === e")
            assert page.locator("#password").input_value() == hyphenated
        separator.fill("#")
        separator.press("Enter")
        page.locator("#word-count").press("Enter")
        page.locator("#phrase-digit").press("Enter")
        assert page.locator("#password").input_value() == hyphenated
        page.locator('[data-a="generate"]').click()
        assert len(page.locator("#password").input_value().split("#")) == 12
        mode.select_option("random")
        allowed.fill("+++")
        page.locator("#min-numbers").select_option("3")
        page.locator("#min-symbols").select_option("3")
        exact = page.locator("#exact-size")
        original = page.locator("#password").input_value()
        exact.fill("129")
        exact.press("Enter")
        page.locator('[data-a="generate"]').click()
        assert exact.get_attribute("aria-invalid") == "true"
        assert page.locator("#password").input_value() == original
        exact.fill("37")
        excluded = page.locator("#excluded")
        for invalid in ("+", "A B", "á", "123", "abcdefghi"):
            excluded.fill(invalid)
            excluded.press("Enter")
            page.locator('[data-a="generate"]').click()
            assert excluded.get_attribute("aria-invalid") == "true"
            assert excluded.evaluate("e => e === document.activeElement")
            assert page.locator("#password").input_value() == original
        excluded.fill("aAbBcCdD23")
        assert page.locator("#size").input_value() == "37"
        page.locator('[data-a="generate"]').click()
        assert len(page.locator("#password").input_value()) == 37
        page.locator("#size").press("Home")
        assert exact.input_value() == "16"
        page.locator('[data-a="generate"]').click()
        limited = page.locator("#password").input_value()
        assert len(limited) == 16 and limited.count("+") >= 3
        assert not set("aAbBcCdD23IOlo01").intersection(limited)
        assert limited.replace("+", "").isalnum()
        assert sum(c.isdigit() for c in limited) >= 3
        page.locator("#size").press("End")
        page.locator("#symbols").uncheck()
        assert allowed.is_disabled()
        page.locator("#numbers").uncheck()
        assert page.locator("#min-numbers").is_disabled()
        assert page.locator("#min-symbols").is_disabled()
        assert page.locator("#password").input_value() == limited
        page.locator('[data-a="generate"]').click()
        letters = page.locator("#password").input_value()
        assert len(letters) == 128 and letters.isalpha()
        assert not set("aAbBcCdD").intersection(letters)
        page.locator("#size").press("Enter")
        page.locator("#avoid").press("Enter")
        page.get_by_role("button", name="Restore generator defaults").press("Enter")
        assert exact.input_value() == "24" and excluded.input_value() == ""
        assert page.locator("#numbers").is_checked() and page.locator("#symbols").is_checked()
        assert page.locator("#min-numbers").input_value() == "1"
        assert page.locator("#word-count").input_value() == "8"
        assert page.locator("#separator").input_value() == "."
        assert page.locator("#password").input_value() == letters
        undo = page.get_by_role("button", name="Undo password generation")
        page.locator('[data-a="show"]').click()
        undo.click()
        assert page.locator("#password").input_value() == old
        assert page.locator("#password").evaluate("e => e === document.activeElement")
        assert not undo.count()
        page.locator('[data-a="generate"]').click()
        page.locator("#password").fill("edited-example")
        assert not undo.count()
        page.locator("#password").fill(letters)
        assert not set("IOlo01").intersection(letters)
        assert page.locator("#password").get_attribute("type") == "password"
        assert page.locator(".edit-body").evaluate("e=>e.scrollWidth<=e.clientWidth")
        page.locator("#add-more").click()
        page.locator('#extra-menu button').first.wait_for()
        page.keyboard.press("Escape")
        page.locator("#extra-menu").wait_for(state="hidden")
        page.locator("#add-more").click()
        page.locator('[data-a="addField:1"]').click()
        page.locator(".custom-row input").first.fill("Support number")
        page.locator(".custom-row input").last.fill("concealed-example")
        page.locator('[data-a="removeField"]').click()
        assert not page.locator(".custom-row").count()
        page.locator("#undo-field").click()
        assert page.locator(".custom-row input").last.input_value() == "concealed-example"
        assert page.locator(".custom-row input").last.get_attribute("type") == "password"
        assert page.locator(".custom-row input").first.evaluate("e => e === document.activeElement")
        page.locator("#title").fill("Test <sample>")
        page.locator("#edit .primary").click()
        page.get_by_role("heading", name="Test <sample>").wait_for()
        assert not page.locator("sample").count()
        if page.locator('[data-a="back"]').is_visible():
            page.locator('[data-a="back"]').click()
        page.locator("#field-filter").select_option("custom")
        assert page.locator(".item").count() == 1
        search.fill("NUMBER support")
        assert page.locator(".item").count() == 1
        search.fill("concealed-example")
        assert page.locator(".item").count() == 0
        page.locator('[data-a="resetSearch"]').click()
        assert page.locator(".item").count() == 8
        page.reload()
        page.locator(".item").first.wait_for()
        assert "Test <sample>" not in page.locator("body").inner_text()
        if width < 600:
            page.locator('header [data-a="menu"]').click()
        page.locator('[data-a="import"]').click()
        before_samples = len(requests)
        page.locator("#format-guide summary").press("Enter")
        page.locator("#guide-source").select_option(label="Bitwarden JSON")
        assert "encrypted JSON" in page.locator("#guide-text").inner_text()
        page.locator("#guide-source").select_option(label="KeePass CSV")
        assert "KDB" in page.locator("#guide-text").inner_text()
        assert len(requests) == before_samples
        page.locator("#guide-sample").press("Enter")
        assert page.locator("#format-guide").is_hidden()
        page.locator(".migration [role=status]").filter(has_text="Sample · KeePass ·").wait_for()
        page.locator(".migration .primary:enabled").wait_for()
        for name, payload, sample, count in [
            ("private.1PUX", b"private", "1Password data", 3),
            ("private.kdbx", b"private", "KeePassXC CSV", 2),
            ("private.kdb", b"private", "KeePass CSV", 1),
            ("private.json", b'{"encrypted":true}', "Bitwarden JSON", 2),
        ]:
            page.locator("#csv").set_input_files({
                "name": name, "mimeType": "application/octet-stream", "buffer": payload,
            })
            recovery = page.locator("#sample-recovery")
            recovery.wait_for()
            assert recovery.inner_text() == f"Preview {sample} sample"
            assert not page.locator("#csv").input_value()
            assert page.locator(".migration .primary").is_disabled()
            recovery.press("Enter")
            page.locator(".migration .primary:enabled").wait_for()
            assert recovery.is_hidden()
            assert page.locator("#import-options input").count() == count
            assert page.evaluate("document.activeElement.textContent") == sample
        assert len(requests) == before_samples
        for filename, payload, expected in [
            ("private.1pux", b"private", "Archives"),
            ("private.csv", b"\xff", "UTF-8"),
            ("private.csv", b'Account,Login Name,Password,Web Site,Comments\n'
             b'first,user,trial,,"two\nlines"\n\nprivate,second', "Record 2 · Found 2 fields. The header has 5."),
            ("private.csv", b'Account,Login Name,Password,Web Site,Comments\nprivate,"broken',
             "Record 1 · Cannot read this CSV"),
            ("private.csv", b"Account,Login Name,Password,Web Site,Comments\nprivate,a,b,,\n"
             b"Account,Login Name,Password,Web Site,Comments", "another header row"),
            ("private.csv", b"Account,Login Name,Password,Web Site,Comments\nprivate,a,b,,\n"
             b"Password,Username,Title,URL,Notes\nprivate,a,c,,", "Record 2 · CSV contains another header row"),
            ("private.csv", b"Title,Username,Password,URL,Tags,Group\nprivate,a,b,,,", "multiple export formats"),
            ("private.csv", b'"Title";"Username";"Password";"URL"\nprivate;a;b;', "Semicolon-separated"),
            ("private.csv", b"Title\tUsername\tPassword\tURL\nprivate\ta\tb\t", "Tab-separated"),
            ("private.csv", b"Title,Username,Password,URL, Password \nprivate,a,b,,", "repeated column"),
            ("private.csv", b"Account,Login Name,Password,Web Site,\nprivate,a,b,,", "blank column"),
            ("private.json", b'{"encrypted":true}', "Encrypted JSON"),
            ("private.csv", b"Account,Login Name,Password,Web Site,Comments\n" +
                b"private,user,value,,\n" * 501, "500 records"),
        ]:
            page.locator("#csv").set_input_files({
                "name": filename, "mimeType": "application/octet-stream", "buffer": payload,
            })
            page.locator(".migration .error").filter(has_text=expected).wait_for()
            assert "private" not in page.locator(".migration .error").inner_text()
            assert page.locator(".migration .primary").is_disabled()
            assert not page.locator("#import-options input").count()
        page.locator("#csv").set_input_files({
            "name": "tag-limit.csv", "mimeType": "text/csv",
            "buffer": (
                "Title,Url,Username,Password,OTPAuth,Favorite,Archived,Tags,Notes\n"
                "Old,,trial,,,,1,,\n"
                'Full,,trial,,,,,"' + ",".join(str(i) for i in range(32)) + '",\n'
                "Other,,trial,,,,,Example,"
            ).encode(),
        })
        page.locator("#split-tags").check()
        page.locator("#select-import").check()
        page.locator("#import-search").fill("Other")
        page.locator("#login-batch-tag").fill("Group")
        assert page.locator(".migration .primary").is_disabled()
        page.get_by_role("button", name="Review file record 2").press("Enter")
        assert page.locator("#import-search").input_value() == ""
        assert page.locator("#import-options input:checked").count() == 2
        assert page.locator("#import-options input").first.evaluate("e => e === document.activeElement")
        page.keyboard.press("Space")
        assert page.locator("#review-full-tag").is_hidden()
        assert page.locator(".migration .primary").is_enabled()
        page.locator("#csv").set_input_files({
            "name": "classic.csv",
            "mimeType": "text/csv",
            "buffer": (b'"Account","Login Name","Password","Web Site","Comments"\n'
                       b'"Trial","demo","a\\\\b\\"c","",""'),
        })
        page.locator("#csv-dialect").wait_for()
        assert page.locator(".migration .primary").is_disabled()
        page.locator("#csv-dialect").select_option("standard")
        page.locator(".migration .error").filter(has_text="Cannot read").wait_for()
        page.locator("#csv-dialect").select_option("classic")
        page.locator("#import-options input").wait_for()
        assert page.locator(".migration .primary").is_disabled()
        page.locator("#select-import").check()
        page.locator(".migration .primary:enabled").wait_for()
        assert page.locator(".migration").evaluate("e => e.scrollWidth <= e.clientWidth")
        # Both interpretations parse this file but yield different passwords.
        page.locator("#csv").set_input_files({
            "name": "paired.csv", "mimeType": "text/csv",
            "buffer": (b'\r\n"",""\r\n"Account","Login Name","Password","Web Site","Comments"\n'
                       b'"Trial","demo","a\\\\b","",""\n"Other","demo","example","",""'),
        })
        page.locator("#csv-dialect").select_option("classic")
        page.locator("#import-options input").first.check()
        page.locator("#csv-dialect").select_option("standard")
        page.locator("#import-options input").first.wait_for()
        assert not page.locator("#import-options input:checked").count()
        page.locator("#import-options input").first.check()
        page.locator(".migration .primary").click()
        assert "both backslashes" in page.locator("#dialect-summary").inner_text()
        page.locator("#review-selection").click()
        assert page.locator("#import-options input:checked").count() == 1
        page.locator("#clear-export").click()
        assert page.locator("#csv").evaluate("e => !e.files.length && e === document.activeElement")
        assert page.locator("#csv-format").is_hidden()
        assert page.locator("#clear-export").is_hidden()
        assert page.locator(".migration .primary").is_disabled()
        assert not page.locator("#import-options input").count()
        for source, label, count in [
            ("Bitwarden JSON", "Bitwarden JSON", 2), ("KeePass", "KeePass CSV", 1),
            ("1Password", "1Password CSV", 1), ("1Password data", "1Password data", 3),
            ("KeePassXC", "KeePassXC CSV", 2), ("Bitwarden", "Bitwarden CSV", 2),
        ]:
            page.locator(".samples").get_by_role("button", name=label, exact=True).click()
            page.locator(".migration [role=status]").filter(
                has_text=f"Sample · {source} ·"
            ).wait_for()
            if source == "Bitwarden JSON":
                page.emulate_media(media="print")
                for selector in ("#app", "#dialog", "#toast"):
                    assert page.locator(selector).evaluate("e => getComputedStyle(e).display === 'none'")
                page.emulate_media(media="screen")
                assert page.locator("#dialog").is_visible()
            notice = page.locator(".migration [role=status]").first.inner_text()
            omissions = {
                "1Password": "security questions",
                "Bitwarden": "SSH keys",
                "Bitwarden JSON": "trash and Sends",
            }
            assert ("Counts cover only records in this file" in notice) == (source in omissions)
            if source in omissions:
                assert omissions[source] in notice
            assert page.locator("#import-options input").count() == count
            page.locator("#import-coverage summary").click()
            totals = page.locator("#import-coverage dd").all_inner_texts()
            if source == "KeePassXC":
                review = page.locator("#preview-selection")
                for _ in range(4):
                    review.click()
                    page.keyboard.press("Escape")
                    assert review.evaluate("e => e === document.activeElement")
                    assert page.locator("#import-options input:checked").count() == 2
                review.click()
                assert page.locator("#selected-records").evaluate("e => e.open")
                assert page.locator("#selected-records li").count() == 2
                assert "Line one" not in page.locator("#confirm-import").inner_html()
                page.keyboard.press("Escape")
                assert review.evaluate("e => e === document.activeElement")
                assert page.locator("#import-options input:checked").count() == 2
                assert totals[:4] == ["2", "0", "2", "2"]
                page.locator("#choose-import summary").click()
                filters = page.locator("#import-kind")
                assert filters.locator('option[value="loginNotes"]').text_content() == "Logins with notes · 2"
                assert filters.locator('option[value="multiline"]').text_content() == "Multiline notes · 1"
                filters.select_option("loginNotes")
                assert page.locator("#import-options label:visible").count() == 2
                page.locator("#import-kind").select_option("multiline")
                assert "Work demo" in page.locator("#import-options label:visible").inner_text()
                assert page.locator("#import-options input:checked").count() == 2
                page.locator("#remove-matches").click()
                assert filters.locator('option[value="multiline"]').text_content() == "Multiline notes · 1"
                assert page.locator("#import-options input:checked").count() == 1
                page.locator("#import-tag").select_option(label="Tag · Root/Work")
                assert "Work demo" in page.locator("#import-options label:visible").inner_text()
                assert "Line one" not in page.locator("dialog").inner_html()
                continue
            if source == "1Password data":
                assert totals[:3] == ["2", "1", "2"]
                assert "1 unsupported" in page.locator(".migration [role=status]").first.inner_text()
                page.locator("#choose-import summary").click()
                page.locator("#import-kind").select_option("note")
                assert "3. Private note demo" in page.locator("#import-options label:visible").inner_text()
                page.locator("#import-kind").select_option("multiline")
                assert "Private note demo" in page.locator("#import-options label:visible").inner_text()
                page.locator("#import-kind").select_option("loginNotes")
                assert "Private login demo" in page.locator("#import-options label:visible").inner_text()
                assert "Notebook and charger" not in page.locator("dialog").inner_html()
                for check in ("noSite", "noUsername"):
                    page.locator("#import-kind").select_option(check)
                    assert "4. Private password demo" in page.locator("#import-options label:visible").inner_text()
                assert totals[-2:] == ["1", "1"]
                for check in ("multiSite", "multiTag", "textField", "hiddenField"):
                    page.locator("#import-kind").select_option(check)
                    assert page.locator("#import-options label:visible").count() == 1
                assert "Demo text" not in page.locator("dialog").inner_html()
                page.locator("#import-scope").select_option("tree")
                page.locator("#import-search").fill("Wor")
                assert not page.locator("#import-options label:visible").count()
                page.locator("#import-search").fill("WORK")
                assert page.locator("#import-options label:visible").count() == 1
                page.locator("#import-tag").select_option(label="Tag · Work/Trial")
                assert page.locator("#import-options label:visible").count() == 1
                continue
            assert totals[:3] == ["1", str(count - 1), "2" if source == "Bitwarden JSON" else "1"]
            if source == "Bitwarden JSON":
                page.locator("#choose-import summary").click()
                for key in ["rule3", "rule5", "multiSite"]:
                    page.locator("#import-kind").select_option(key)
                    row = page.locator("#import-options label:visible").inner_text()
                    assert "Website rules: Exact, Never" in row
                    assert "demo.test" not in row
                page.locator("#clear-import-filters").click()
                page.locator("#import-favorites").check()
                assert "Favorite" in page.locator("#import-options label:visible").inner_text()
                assert page.locator("#import-options input:checked").count() == 2
                page.locator(".migration .primary").click()
                assert "hide 1 selected item" in page.locator("#confirm-summary").inner_text()
                assert page.locator("#review-selection").evaluate("e => e === document.activeElement")
                page.keyboard.press("Escape")
                assert page.locator("#import-favorites").is_checked()
                assert page.locator("#import-options input:checked").count() == 2
                page.locator(".migration .primary:visible").click()
                page.locator("#selected-records summary").click()
                rows = page.locator("#selected-records button")
                assert rows.count() == 2
                assert rows.first.inner_text().startswith("Hidden · 2. Demo memo")
                rows.first.click()
                assert page.locator("#import-options input").last.evaluate("e => e === document.activeElement")
                assert page.locator("#import-options input:checked").count() == 2
                assert not page.locator("#import-favorites").is_checked()
                page.locator("#import-favorites").check()
                page.locator("#only-matches").click()
                page.locator("#import-kind").select_option("note")
                assert not page.locator("#import-options label:visible").count()
                page.locator("#clear-import-filters").click()
                assert page.locator("#import-options label:visible").count() == 2
                assert page.locator("#import-options input:checked").count() == 1
                assert page.locator("#import-search").evaluate("e => e === document.activeElement")
                page.locator("#import-favorites").check()
            if source == "1Password":
                assert not page.locator("#import-favorites").is_checked()
                assert page.locator("#import-favorites").is_hidden()
                assert "Passkeys" in page.locator("#import-coverage").inner_text()
                page.locator("#choose-import summary").click()
                page.locator("#import-scope").select_option("hostname")
                page.locator("#import-search").fill("demo.test")
                assert page.locator("#import-options label:visible").count() == 1
        assert len(requests) == before_samples
        page.locator("#csv").set_input_files({
            "name": "titles.csv", "mimeType": "text/csv",
            "buffer": (b"Account,Login Name,Password,Web Site,Comments\n"
                       b"Trial,one,,,\nTrial,two,,,\ntrial,three,,,\nTrial,one,,,"),
        })
        page.locator("#choose-import summary").click()
        page.locator("#import-kind").select_option(label="Repeated titles · 2")
        twins = page.locator("#import-options label:visible")
        assert twins.count() == 2
        assert all("Same title in file" in row for row in twins.all_inner_texts())
        assert page.locator("#import-options input:checked").count() == 3
        assert len(requests) == before_samples
        page.locator("#csv").set_input_files({
            "name": "overlap.csv", "mimeType": "text/csv",
            "buffer": (b"Account,Login Name,Password,Web Site,Comments\n"
                       b"One,trial,,https://demo.test/path,\n"
                       b"Two,trial,,https://DEMO.test:443/other,\n"
                       b"Three,Trial,,https://demo.test,\n"
                       b"Four,trial,,https://sub.demo.test,"),
        })
        page.locator("#choose-import summary").click()
        state = page.locator("#import-state")
        boxes = page.locator("#import-options input:visible")
        boxes.nth(1).uncheck()
        boxes.nth(3).uncheck()
        undo_bulk = page.locator("#undo-selection")
        page.locator("#select-import").check()
        assert page.locator("#import-options input:checked").count() == 4
        undo_bulk.press("Enter")
        assert page.locator("#select-import").evaluate("e => e === document.activeElement")
        assert undo_bulk.is_hidden()
        state.select_option(label="Unchecked items · 2")
        assert boxes.count() == 2
        boxes.first.press("Space")
        assert boxes.first.get_attribute("data-record") == "4"
        assert boxes.first.evaluate("e => e === document.activeElement")
        boxes.first.press("Space")
        assert not boxes.count()
        assert state.evaluate("e => e === document.activeElement")
        state.select_option(label="Selected items · 4")
        page.locator("#import-search").fill("Three")
        page.locator("#remove-matches").click()
        assert not boxes.count()
        assert page.locator("#clear-import-filters").evaluate("e => e === document.activeElement")
        undo_bulk.click()
        assert page.locator("#import-search").input_value() == "Three"
        assert boxes.count() == 1
        page.locator("#remove-matches").click()
        state.select_option("no")
        page.locator("#add-matches").click()
        assert undo_bulk.is_visible()
        page.locator("#clear-import-filters").click()
        boxes.first.uncheck()
        assert undo_bulk.is_hidden()
        boxes.first.check()
        assert state.input_value() == ""
        assert page.locator("#import-options input:checked").count() == 4
        page.locator("#import-scope").select_option("hostname")
        page.locator("#import-search").fill("demo.test")
        assert page.locator("#import-options label:visible").count() == 3
        page.locator("#import-scope").select_option("origin")
        for value, count in [("https://demo.test", 3), ("https://demo.test:8443", 0),
                             ("https://sub.demo.test", 1), ("demo.test", 0)]:
            page.locator("#import-search").fill(value)
            assert page.locator("#import-options label:visible").count() == count
        page.locator("#import-scope").select_option("hostTree")
        assert page.locator("#import-options label:visible").count() == 4
        page.locator("#import-search").fill("emo.test")
        assert not page.locator("#import-options label:visible").count()
        page.locator("#import-search").fill("")
        page.locator("#import-kind").select_option("similar")
        assert page.locator("#import-options label:visible").count() == 2
        page.locator("#only-matches").click()
        page.locator(".migration .primary").click()
        assert "selection: 2" in page.locator("#similar-warning").inner_text()
        assert "demo.test" not in page.locator("#confirm-import").inner_text()
        page.locator("#review-selection").click()
        assert len(requests) == before_samples
        page.locator("#csv").set_input_files({
            "name": "groups.csv",
            "mimeType": "text/csv",
            "buffer": (b"Account,Login Name,Password,Web Site,Comments\n"
                       b"A,,fixture-one,,\nB,,fixture-two,,\nC,,fixture-one,,\nD,,fixture-two,,"),
        })
        page.locator("#choose-import summary").click()
        page.locator("#import-kind").select_option("reuse")
        page.locator("#reuse-group").select_option(label="Group 2 · File only")
        assert page.locator("#import-options label:visible").count() == 2
        assert "fixture-two" not in page.locator(".migration").inner_html()
        page.locator("#remove-matches").click()
        assert page.locator("#import-options input:checked").count() == 2
        assert "2 selected outside" in page.locator("#import-matches").inner_text()
        page.locator("#clear-import-filters").click()
        assert "Group 2" not in page.locator("#import-options").inner_text()
        assert page.locator("#reuse-group").is_hidden()
        page.locator("#csv").set_input_files({
            "name": "restricted.json", "mimeType": "application/json",
            "buffer": json.dumps({"encrypted": False, "folders": [], "items": [
                {"type": 1, "name": "Restricted", "login": {}, **extra} for extra in [
                    {"organizationId": "demo"}, {"collectionIds": ["demo"]},
                    {"deletedDate": "demo"}, {"reprompt": 1}, {"login": {"totp": "demo"}},
                    {"login": {"fido2Credentials": [{}]}},
                    {"login": {"totp": "demo", "fido2Credentials": [{}]}},
                ]
            ]}).encode(),
        })
        page.get_by_text("Review skipped records", exact=True).click()
        for label, numbers in [
            ("Shared entry", [1, 2]), ("Deleted entry", [3]),
            ("Requires password confirmation", [4]), ("Contains a one-time code", [5]),
            ("Contains a passkey", [6]), ("Contains a one-time code and passkey", [7]),
        ]:
            page.locator("#skip-filter").select_option(label=f"{label} · {len(numbers)}")
            assert page.locator(".migration li:visible").evaluate_all(
                "rows => rows.map(row => Number(row.dataset.record))") == numbers
        assert page.locator(".migration .primary").is_disabled()
        page.locator("#csv").set_input_files({
            "name": "locations.json", "mimeType": "application/json",
            "buffer": json.dumps({"encrypted": False, "folders": [], "items": [
                {"type": 1, "name": "Fieldwork", "login": {
                    "username": "alice@fieldwork.test", "password": "sample-only",
                    "uris": [{"uri": "https://" + host + ".test"} for host in hosts],
                }} for hosts in [["other", "fieldwork"], ["fieldwork"], ["other"], ["fieldwork", "other"]]
            ]}).encode(),
        })
        page.get_by_text("Review skipped records", exact=True).click()
        page.locator("#choose-import summary").click()
        toggle = page.locator("#show-import-users")
        users = page.locator("#import-options bdi")
        assert not toggle.is_checked() and not users.text_content()
        toggle.press("Space")
        assert "alice@fieldwork.test" in users.inner_text()
        assert "sample-only" not in page.locator("#import-options").text_content()
        page.evaluate("window.dispatchEvent(new Event('blur'))")
        assert not toggle.is_checked() and not users.text_content()
        page.locator("#choose-import summary").click()
        for label, numbers in [("Active vault · 2", [2, 4]), ("Earlier in file · 2", [3, 4]),
                               ("Both locations · 1", [4])]:
            page.locator("#skip-filter").select_option(label=label)
            assert page.locator(".migration li:visible").evaluate_all(
                "rows => rows.map(row => Number(row.dataset.record))") == numbers
        assert page.locator("#import-options input:checked").count() == 1
        page.locator("#csv").set_input_files({
            "name": "issues.csv", "mimeType": "text/csv",
            "buffer": (
                b"Title,Url,Username,Password,OTPAuth,Favorite,Archived,Tags,Notes\n"
                b"Example,,trial,fixture,omitted-value,,,,\n"
                b"Old,,trial,fixture,,,1,,\n"
                b"Second,,trial,fixture,omitted-value,,,,"
            ),
        })
        page.get_by_text("Review skipped records", exact=True).click()
        page.locator("#skip-filter").select_option(label="Contains a one-time code · 2")
        assert page.locator(".migration li:visible").count() == 2
        page.locator("#skip-record").fill("2-3")
        assert page.locator(".migration li:visible").inner_text().startswith("Record 3 ·")
        assert "omitted-value" not in page.locator(".migration").inner_html()
        assert page.locator(".migration .primary").is_disabled()
        page.locator("#csv").set_input_files({
            "name": "sample.csv",
            "mimeType": "text/csv",
            "buffer": (
                b"Group,Title,Username,Password,URL,Notes,TOTP,Icon,Last Modified,Created\n"
                b",Skip,trial,,,,,1,2025-01-02,2025-01-01\n"
                b",Skip,trial,,,omitted-note,,1,2025-01-02,2025-01-01\n"
                b",Skip,trial,omitted-credential-marker,,,,1,2025-01-02,2025-01-01\n"
                b"private" + b"x" * 40 + b",Long,trial,,,,,1,2025-01-02,2025-01-01\n"
                b"Demo,Pick <trial>,trial,short-example,http://example.test,,,1,2025-01-02,2025-01-01"
            ),
        })
        page.get_by_text("Password differences found", exact=False).wait_for()
        assert "new random passwords" not in page.locator(".migration [role=status]").inner_text()
        page.get_by_text("Item details differ", exact=False).wait_for()
        page.get_by_text("Review skipped records", exact=True).click()
        links = page.locator(".migration li [data-source]")
        assert links.all_text_contents() == ["File record 1 (selected for import)"] * 2
        links.first.click()
        assert page.locator("#import-options input").first.evaluate("e => e === document.activeElement")
        assert page.locator("#import-options input:checked").count() == 2
        page.locator("#choose-import summary").click()
        skipped = page.locator("#skip-filter")
        records = page.locator(".migration li:visible")
        assert records.count() == 3
        lookup = page.locator("#skip-record")
        lookup.fill("2, 4–5")
        assert records.count() == 2
        skipped.select_option(label="Different notes · 1")
        assert records.count() == 1 and records.inner_text().startswith("Record 2 ·")
        skipped.select_option("Password differences")
        assert records.count() == 0
        assert "No skipped records" in page.locator("#skip-count").inner_text()
        lookup.fill("4-2")
        assert lookup.get_attribute("aria-invalid") == "true"
        lookup.fill("2-4, 3")
        assert records.count() == 1
        assert lookup.get_attribute("aria-invalid") == "false"
        lookup.fill("")
        assert page.locator("#import-options input:checked").count() == 2
        for group, number in [("Other differences", 2), ("Password differences", 3), ("Unsupported", 4)]:
            skipped.select_option(group)
            assert records.count() == 1
            assert records.inner_text().startswith(f"Record {number} ·")
            assert ("Check notes." in records.inner_text()) == (number == 2)
        skipped.select_option("")
        assert records.count() == 3
        page.get_by_text("Tag or folder exceeds the limit of 40 characters", exact=False).wait_for()
        assert "private" not in page.locator(".migration").text_content()
        page.get_by_text("Review skipped records", exact=True).click()
        assert "omitted-note" not in page.locator(".migration").text_content()
        assert "omitted-credential-marker" not in page.locator(".migration").inner_html()
        assert len(requests) == before_samples
        page.locator("#choose-import summary").click()
        assert "No password in export for 1 ready login" in page.locator(".migration [role=status]").inner_text()
        page.locator("#import-checks summary").click()
        checks = page.locator("#import-checks dd")
        assert checks.all_inner_texts() == ["0", "1", "1", "1"]
        folders = page.locator("#import-tag")
        folders.select_option(label="Tag · Demo")
        assert "Pick <trial>" in page.locator("#import-options label:visible").inner_text()
        assert "1 selected outside" in page.locator("#import-matches").inner_text()
        page.locator("#import-kind").select_option("empty")
        assert page.locator("#only-matches").is_disabled()
        folders.select_option(label="Untagged")
        assert not page.locator("#only-matches").is_disabled()
        folders.select_option(index=0)
        assert "Skip · Login · No password" in page.locator("#import-options label:visible").inner_text()
        assert page.locator("#import-options input:checked").count() == 2
        page.locator("#remove-matches").click()
        assert page.locator("#import-options input:checked").count() == 1
        assert page.locator("#remove-matches").is_disabled()
        assert links.all_text_contents() == ["File record 1 (not selected)"] * 2
        page.locator("#import-kind").select_option("note")
        assert page.locator("#only-matches").is_disabled()
        assert page.locator("#add-matches").is_disabled()
        assert page.locator("#remove-matches").is_disabled()
        page.locator("#import-kind").select_option("empty")
        page.locator("#add-matches").click()
        assert page.locator("#import-options input:checked").count() == 2
        assert page.locator("#add-matches").is_disabled()
        assert len(requests) == before_samples
        page.locator("#import-kind").select_option("login")
        assert "Pick <trial>" in page.locator("#import-options label:visible").inner_text()
        page.locator("#import-kind").select_option("")
        http_row = page.locator("#import-options label").filter(has_text="Pick <trial>").inner_text()
        assert "Unencrypted HTTP: 1" in http_row and "example.test" not in http_row
        for key, expected in [("http", 1), ("short", 1), ("reuse", 0)]:
            page.locator("#import-kind").select_option(key)
            assert page.locator("#import-options label:visible").count() == expected
        page.locator("#clear-import-filters").click()
        assert page.locator("#reuse-scope").is_hidden()
        scope = page.locator("#import-scope")
        scope.select_option("record")
        # A long pasted filter must not silently drop its last record.
        long_filter = ", ".join(map(str, range(6, 501))) + ", 5"
        page.locator("#import-search").fill(long_filter)
        assert page.locator("#import-search").input_value() == long_filter
        assert "Pick <trial>" in page.locator("#import-options label:visible").inner_text()
        page.locator("#import-search").fill("1," * 2048 + "5")
        assert page.locator(".migration .primary").is_disabled()
        page.get_by_text("The record filter exceeds", exact=False).wait_for()
        page.locator("#import-search").fill("1, 3-5, 5")
        assert page.locator("#import-options label:visible").count() == 2
        page.locator("#import-search").fill("1, 5-2")
        assert page.locator("#import-search").get_attribute("aria-invalid") == "true"
        assert not page.locator("#import-options label:visible").count()
        assert page.locator("#only-matches").is_disabled()
        assert page.locator(".migration .primary").is_disabled()
        page.locator("#import-search").fill("5-2")
        assert page.locator(".migration .primary").is_disabled()
        page.locator("#import-search").fill("2-4")
        assert not page.locator("#import-options label:visible").count()
        assert page.locator(".migration .primary").is_disabled()
        page.locator("#import-search").fill("4–5")
        assert "Pick <trial>" in page.locator("#import-options label:visible").inner_text()
        assert "1 selected outside" in page.locator("#import-matches").inner_text()
        assert page.locator(".migration .primary").is_enabled()
        # Replacing the file also replaces the preview's origin index.
        scope.select_option("origin")
        for value in ["https://demo.test", "https://example.test", "http://example.test:8443"]:
            page.locator("#import-search").fill(value)
            assert not page.locator("#import-options label:visible").count()
        page.locator("#import-search").fill("http://example.test:80/path")
        assert "Pick <trial>" in page.locator("#import-options label:visible").inner_text()
        scope.select_option("hostname")
        page.locator("#import-search").fill("demo.test")
        assert not page.locator("#import-options label:visible").count()
        page.locator("#import-search").fill("https://EXAMPLE.test:8443/path")
        assert "Pick <trial>" in page.locator("#import-options label:visible").inner_text()
        scope.select_option("exactTitle")
        page.locator("#import-search").fill("pick <trial>")
        assert not page.locator("#import-options label:visible").count()
        page.locator("#import-search").fill("Pick <trial>")
        assert page.locator("#import-options label:visible").count() == 1
        scope.select_option("exactUser")
        page.locator("#import-search").fill("TRIAL")
        assert not page.locator("#import-options label:visible").count()
        page.locator("#import-search").fill("trial")
        assert page.locator("#import-options label:visible").count() == 2
        scope.select_option("username")
        page.locator("#import-search").fill("TRIAL")
        assert page.locator("#import-options label:visible").count() == 2
        page.locator("#import-search").fill("short-example")
        assert not page.locator("#import-options label:visible").count()
        assert page.locator("#import-options input:checked").count() == 2
        assert len(requests) == before_samples
        scope.select_option("title")
        page.locator("#import-search").fill("changed")
        assert page.locator(".item").count() == 8
        assert page.locator("#only-matches").is_disabled()
        page.locator("#import-search").fill("pICK")
        assert "1 selected outside" in page.locator("#import-matches").inner_text()
        assert page.locator("#import-options label:visible").count() == 1
        page.locator("#only-matches").click()
        page.locator("#import-coverage summary").click()
        assert checks.all_inner_texts() == ["0", "1", "0", "1"]
        assert page.locator("#import-coverage dd").all_inner_texts()[:4] == ["1", "0", "1", "1"]
        assert page.locator("#import-options input:checked").count() == 1
        page.locator("#import-search").clear()
        assert page.locator("#import-options label:visible").count() == 2
        page.locator("#select-import").check()
        page.locator("#select-import").uncheck()
        assert page.locator("#import-checks").is_hidden()
        assert not checks.count()
        assert page.locator("#import-coverage dd").all_inner_texts() == ["0"] * 7
        assert page.locator(".migration .primary").is_disabled()
        page.locator("#import-options input").last.check()
        assert page.locator("#select-import").evaluate("e => e.indeterminate")
        page.locator(".migration .primary").click()
        page.locator(".item").filter(has_text="Pick <trial>").wait_for()
        assert page.locator(".item").count() == 9
        page.locator("#field-filter").select_option("exactTitle")
        page.locator(".search input").fill("Pick")
        assert not page.locator(".item").count()
        page.locator(".search input").fill("Pick <trial>")
        assert page.locator(".item").count() == 1
        page.locator(".search input").fill("")
        page.locator("#field-filter").select_option("")
        ordering = page.locator("#sort-order")
        titles = page.locator(".item strong")
        newest = titles.first.inner_text()
        ordering.select_option("oldest")
        assert titles.last.inner_text() == newest
        ordering.select_option("asc")
        ascending = titles.all_inner_texts()
        ordering.select_option("desc")
        assert titles.all_inner_texts() == ascending[::-1]
        ordering.select_option("recent")
        assert not page.locator("trial").count()
        if width < 600:
            page.locator('header [data-a="menu"]').click()
        page.locator('[data-view="imported"]').click()
        review = page.locator("#import-filter")
        for check, count in [("http", 1), ("short", 1), ("missing", 0), ("reuse", 0)]:
            review.select_option(check)
            assert page.locator(".item").count() == count
        page.locator('[data-a="resetSearch"]').click()
        assert review.input_value() == ""
        assert page.locator(".item").count() == 1
        assert "Pick <trial>" in page.locator(".item").inner_text()
        if width < 600:
            page.locator('header [data-a="menu"]').click()
        page.locator('[data-view="short"]').click()
        assert page.locator(".item").count() == 1
        assert "Pick <trial>" in page.locator(".item").inner_text()
        assert "short-example" not in page.locator("body").inner_text()
        if width < 600:
            page.locator('header [data-a="menu"]').click()
        page.locator('[data-view="http"]').click()
        assert page.locator(".item").count() == 1
        page.locator(".item").click()
        page.get_by_text("Website · Unencrypted HTTP", exact=True).wait_for()
        page.evaluate("""Object.defineProperty(navigator, 'clipboard', {
            value: { writeText: async () => { throw Error("denied") } }
        })""")
        page.locator('[data-a="reveal"]').click()
        page.locator('[data-a="copy:password"]').click()
        page.locator("#toast").filter(has_text="Clipboard blocked").wait_for()
        assert "short-example" not in page.locator("body").inner_text()
        page.locator('[data-a="editItem"]').click()
        page.locator("#password").clear()
        page.locator("#edit .primary").click()
        page.get_by_text("No password saved", exact=True).wait_for()
        assert not page.locator('[data-a="copy:password"],[data-a="reveal"]').count()
        if width < 600:
            page.locator('header [data-a="menu"]').click()
        assert page.locator('[data-view="missing"] .count').inner_text() == "1"
        page.locator('[data-view="missing"]').click()
        assert page.locator(".item").count() == 1
        page.locator("#type-filter").select_option("note")
        assert not page.locator(".item").count()
        page.locator("#type-filter").select_option("login")
        page.locator(".item").click()
        page.get_by_text("No password saved", exact=True).wait_for()
        # Keep a rejected draft separate from a confirmed write followed by a failed read.
        page.locator('[data-a="editItem"]').click()
        page.locator("#title").fill("Confirmed edit")
        page.evaluate("""() => {
            const save = vault.save, read = vault.read;
            window.writes = 0;
            let failures = 2;
            vault.save = entry => {
                if (++window.writes === 1) throw Error("synthetic write failure");
                return save(entry);
            };
            vault.read = () => {
                if (failures === 2) {
                    failures--;
                    return new Promise((_, reject) => {
                        window.failRefresh = () => reject(Error("synthetic read failure"));
                    });
                }
                if (failures-- > 0) throw Error("synthetic read failure");
                return read();
            };
        }""")
        page.locator("#edit .primary").click()
        page.locator("#edit .error").filter(has_text="Save not confirmed").wait_for()
        assert page.locator("#title").input_value() == "Confirmed edit"
        page.locator("#edit .primary").click()
        page.locator("#saving-status").wait_for()
        assert not page.locator("#edit").count()
        page.keyboard.press("Escape")
        assert page.locator("#saving-status").is_visible()
        page.evaluate("window.failRefresh()")
        page.locator("#saved-refresh").wait_for()
        assert not page.locator(".item, #edit").count()
        page.keyboard.press("Escape")
        page.keyboard.press("/")
        page.locator('[data-a="retryRead"]').click()
        page.locator("#saved-refresh .error").filter(has_text="Refresh failed").wait_for()
        assert "synthetic read failure" not in page.locator("body").inner_text()
        page.locator('[data-a="retryRead"]').click()
        page.locator(".item").filter(has_text="Confirmed edit").wait_for()
        assert page.evaluate("window.writes") == 2
        # Existing multi-line credentials must survive unrelated edits.
        page.evaluate(r"""async () => {
            const source = {id: "trial", kind: "login", title: "Test\nTitle", username: "a\r\nb",
                tags: ["A", "B\nC"], tag: "A", sites: [{url: "https://demo.test/\ntrial", match: 3}],
                password: "example\nfixture", updated: new Date().toISOString()};
            vault.read = async () => [source];
            vault.save = async item => {
                window.kept = item.title === source.title && item.username === source.username &&
                    JSON.stringify(item.sites) === JSON.stringify(source.sites) &&
                    JSON.stringify(item.tags) === JSON.stringify(source.tags) &&
                    item.password === source.password && item.notes === "Updated";
                return source.id;
            };
            await refresh(generation, true);
        }""")
        page.locator(".item").click()
        page.locator('[data-a="editItem"]').click()
        assert page.locator(".preserved-value").count() == 5
        assert not page.locator('#username, #password, [data-a="generateUser"], [data-a="generate"]').count()
        page.locator("#notes").fill("Updated")
        page.locator("#edit .primary").click()
        page.locator("dialog").wait_for(state="hidden")
        assert page.evaluate("window.kept")
        # Simulate a lost response after the second preview write, then a failed read.
        page.reload()
        page.locator(".item").first.wait_for()
        page.evaluate("""() => {
            const save = vault.save, read = vault.read;
            window.writes = 0;
            vault.save = async entry => {
                const id = await save(entry);
                if (++window.writes === 2) throw Error("synthetic lost response");
                return id;
            };
            vault.read = async () => {
                vault.read = read;
                throw Error("synthetic read failure");
            };
        }""")
        def open_import():
            if width < 600:
                page.locator('header [data-a="menu"]').click()
            page.locator('[data-a="import"]').click()
        open_import()
        page.locator(".samples").get_by_role("button", name="Bitwarden JSON", exact=True).click()
        page.locator(".migration .primary").click()
        page.get_by_text("1 of 2 saves confirmed.", exact=True).wait_for()
        page.get_by_text("File record 2 has an unknown save status", exact=False).wait_for()
        assert "not attempted" not in page.locator("dialog").inner_text()
        page.keyboard.press("Escape")
        reminder = page.locator("#import-reminder")
        reminder.wait_for()
        assert "Review interrupted import" in page.locator('aside [data-a="import"]').text_content()
        reminder.press("Enter")
        page.get_by_text("1 of 2 saves confirmed.", exact=True).wait_for()
        assert page.evaluate("window.writes") == 2
        page.keyboard.press("Escape")
        open_import()
        assert not page.locator("#csv").count()
        page.locator("#review-import").click()
        page.locator(".migration .error").filter(has_text="Refresh failed").wait_for()
        page.locator("#review-import").click()
        page.locator("dialog").wait_for(state="hidden")
        assert page.locator(".item").count() == 10
        assert not reminder.count()
        assert page.evaluate("window.writes") == 2
        open_import()
        page.locator(".samples").get_by_role("button", name="Bitwarden JSON", exact=True).click()
        page.locator(".migration [role=status]").filter(has_text="2 matching").wait_for()
        assert "new random passwords" in page.locator(".migration [role=status]").inner_text()
        assert page.locator(".migration .primary").is_disabled()
        assert page.evaluate("window.writes") == 2
        page.keyboard.press("Escape")
        page.evaluate("""() => {
            const read = vault.read;
            vault.read = async () => {
                vault.read = read;
                const entries = await read();
                return entries.map(item => ({...item, password: "synthetic-mismatch"}));
            };
        }""")
        open_import()
        page.locator(".samples").get_by_role("button", name="KeePass CSV", exact=True).click()
        page.locator(".migration .primary").click()
        # Both demos intentionally use the same test account and host.
        assert "selection: 1" in page.locator("#similar-warning").inner_text()
        assert page.evaluate("window.writes") == 2
        page.locator("#save-selection").click()
        page.get_by_text("Only 0 of 1 items matched", exact=False).wait_for()
        page.get_by_text("File records to verify · 1", exact=True).wait_for()
        assert "synthetic-mismatch" not in page.locator("dialog").text_content()
        page.keyboard.press("Escape")
        reminder.click()
        page.get_by_text("File records to verify · 1", exact=True).wait_for()
        page.locator("#review-import").click()
        page.locator("dialog").wait_for(state="hidden")
        assert page.evaluate("window.writes") == 3
        # A large selection needs explicit confirmation, even with no filters.
        page.reload()
        page.locator(".item").first.wait_for()
        open_import()
        page.locator("#csv").set_input_files({
            "name": "batch.csv", "mimeType": "text/csv",
            "buffer": ("Account,Login Name,Password,Web Site,Comments\n" +
                       "".join(f"Item {i},demo,synthetic,,\n" for i in range(13))).encode(),
        })
        page.locator("#choose-import summary").click()
        page.locator("#first-ten").press("Enter")
        assert page.locator("#import-options input:checked").count() == 10
        assert page.locator("#undo-selection").evaluate("e => e === document.activeElement")
        page.locator("#undo-selection").press("Enter")
        assert page.locator("#import-options input:checked").count() == 13
        page.locator("#first-ten").click()
        more = page.locator("#next-ten")
        assert more.inner_text() == "Add 3 more from view"
        more.press("Enter")
        assert more.is_hidden()
        assert page.locator("#import-options input:checked").count() == 13
        page.locator("#undo-selection").press("Enter")
        assert page.locator("#import-options input:checked").count() == 10
        page.locator(".migration .primary").click()
        assert page.locator("#selection-ranges").text_content() == "1–10"
        assert "10 of 13" in page.locator("#confirm-summary").inner_text()
        assert "synthetic" not in page.locator("#confirm-import").inner_text()
        page.locator("#review-selection").click()
        assert page.locator("#import-options input:checked").count() == 10
        assert page.locator(".item").count() == 8
        page.locator(".migration .primary").click()
        page.locator("#save-selection").click()
        page.locator("dialog").wait_for(state="hidden")
        assert page.locator(".item").count() == 18
        if width < 600:
            page.locator('header [data-a="menu"]').click()
        page.locator('[data-view="imported"]').click()
        page.locator("#import-totals summary").click()
        assert "Unchecked file records · 11–13" in page.locator("#import-totals").inner_text()
        # Hold a single synthetic write in flight while requesting a stop.
        page.reload()
        page.locator(".item").first.wait_for()
        page.evaluate("""() => {
            const save = vault.save;
            window.writes = 0;
            vault.save = async entry => {
                if (++window.writes === 1)
                    await new Promise(resolve => { window.finishWrite = resolve; });
                return save(entry);
            };
        }""")
        open_import()
        page.locator(".samples").get_by_role("button", name="Bitwarden JSON", exact=True).click()
        page.locator(".migration .primary").click()
        page.locator("#stop-import").click()
        assert page.locator("#stop-import").is_disabled()
        page.keyboard.press("Escape")
        assert page.locator("dialog").is_visible()
        page.evaluate("window.finishWrite()")
        page.get_by_text("1 saved and verified. 1 remaining.", exact=True).wait_for()
        page.get_by_text("File records not attempted · 2", exact=True).wait_for()
        assert page.evaluate("window.writes") == 1
        page.locator(".migration .primary").click()
        if width < 600:
            page.locator('header [data-a="menu"]').click()
        page.locator('[data-view="imported"]').click()
        summary = page.locator("#import-totals")
        summary.locator("summary").press("Enter")
        assert "1 verified · 1 not attempted" in summary.inner_text()
        assert "File records not attempted · 2" in summary.inner_text()
        assert "Unchecked file records" not in summary.inner_text()
        open_import()
        page.locator(".samples").get_by_role("button", name="Bitwarden JSON", exact=True).click()
        page.locator(".migration [role=status]").filter(has_text="1 ready · 1 matching").wait_for()
        page.locator(".migration .primary").click()
        page.locator("dialog").wait_for(state="hidden")
        assert page.evaluate("window.writes") == 2
        assert page.locator(".item").count() == 10
        # Delay the first response until a new preview has its own import.
        page.reload()
        page.locator(".item").first.wait_for()
        page.evaluate("""() => {
            const save = vault.save;
            window.responses = [];
            vault.save = async entry => {
                const id = await save(entry);
                await new Promise(resolve => window.responses.push(resolve));
                return id;
            };
        }""")
        open_import()
        page.locator(".samples").get_by_role("button", name="Bitwarden JSON", exact=True).click()
        page.locator(".migration .primary").click()
        page.wait_for_function("window.responses.length === 1")
        page.locator('dialog [data-a="lock"]').click()
        assert not page.locator("dialog").is_visible()
        assert "Bitwarden demo" not in page.locator("body").inner_text()
        page.locator("#unlock .primary").click()
        page.locator(".item").first.wait_for()
        open_import()
        page.locator(".samples").get_by_role("button", name="KeePass CSV", exact=True).click()
        page.locator(".migration .primary").click()
        page.wait_for_function("window.responses.length === 2")
        page.evaluate("window.responses[0]()")
        page.keyboard.press("Escape")
        assert page.locator("dialog").is_visible()
        page.evaluate("window.responses[1]()")
        page.locator("dialog").wait_for(state="hidden")
        assert page.evaluate("window.responses.length") == 2
        if width <= 440:
            page.locator('header [data-a="menu"]').click()
            page.locator('[data-a="sync:menu"]').click()
        else:
            assert page.locator('[data-a="sync:menu"]').is_hidden()
            page.locator('header [data-a="sync"]').click()
        page.get_by_text("Items refreshed", exact=True).wait_for()
        assert page.locator(".item").count() == 9
        assert "KeePass demo" in page.locator(".listbody").inner_text()
        assert "Bitwarden demo" not in page.locator(".listbody").inner_text()
        assert all(req.startswith(base) for req in requests)
        page.close()
    print(
        "PASS  desktop and mobile preview, local requests only, edit, generation and reset"
    )


def check_preview(browser):
    import threading
    from http.server import ThreadingHTTPServer

    from lab.preview import Preview

    with ThreadingHTTPServer(("127.0.0.1", 0), Preview) as http:
        thread = threading.Thread(target=http.serve_forever, daemon=True)
        thread.start()
        try:
            preview(browser, f"http://127.0.0.1:{http.server_port}/")
        finally:
            http.shutdown()
            thread.join()


def run():
    with serve() as (home, url, pin), sync_playwright() as runtime:
        browser = runtime.chromium.launch(
            args=["--ignore-certificate-errors-spki-list=" + pin]
        )

        check_preview(browser)

        def click(page, key):
            page.locator(f'[data-a="{key}"]:visible').first.click()

        def signin(name, width=1350):
            context = browser.new_context(
                viewport={"width": width, "height": 850}, locale="en-US"
            )
            page = context.new_page()
            page.set_default_timeout(60000)
            page.goto(url)
            page.locator("#name").fill(name)
            page.locator("#password").fill((home / "passwords" / name).read_text())
            page.locator("#code").fill(issue("factor", name))
            page.locator("#login button").click()
            page.locator('[data-a="openVault"]').wait_for()
            cookie = context.cookies()[0]
            assert (
                cookie["secure"]
                and cookie["httpOnly"]
                and cookie["sameSite"] == "Strict"
            )
            return page

        def shot(page, name):
            if Path("/shots").is_dir():
                page.screenshot(path="/shots/" + name + ".png")

        alice = signin("alice")
        shot(alice, "locked")
        assert (
            alice.request.post(
                url + "/api/state",
                data={},
                headers={"Origin": "https://other.invalid"},
                ignore_https_errors=True,
            ).status
            == 403
        )
        assert (
            alice.request.get(url + "/lab.db", ignore_https_errors=True).status == 404
        )
        assert not alice.evaluate(
            "document.cookie || localStorage.length || sessionStorage.length"
        )
        stock(browser, alice, click)
        click(alice, "openVault")
        alice.frame_locator("#personal").locator("input[type=email]:visible").wait_for()
        for path in home.glob("lab.db*"):
            assert b"Fieldwork" not in path.read_bytes()
        click(alice, "menu")
        click(alice, "nav:folder")
        alice.locator('[data-a="editProject"]').wait_for()
        assert alice.locator('[data-a="nav:lock"]').count() == 0
        click(alice, "editProject")
        alice.locator("#LABEL").fill("Browser trial")
        alice.keyboard.press("Escape")
        alice.locator("#discard-preview").wait_for()
        click(alice, "keepPreview")
        assert alice.locator("#LABEL").input_value() == "Browser trial"
        mobile = signin("bob", 390)
        click(mobile, "menu")
        click(mobile, "nav:folder")
        click(mobile, "editProject")
        mobile.locator("#LABEL").fill("Other draft")
        mobile.locator("#SUFFIX").fill("Mobile edit")
        mobile.locator("#projectForm .primary").click()
        mobile.get_by_text("Other draft", exact=True).wait_for()
        alice.locator("#projectForm .primary").click()
        alice.locator("#resolve-LABEL").wait_for(timeout=6000)
        assert alice.locator("#LABEL").input_value() == "Browser trial"
        assert alice.locator("#SUFFIX").input_value() == "Mobile edit"
        assert not alice.locator("#projectForm").evaluate("f=>f.checkValidity()")
        alice.locator("#resolve-LABEL").select_option("mine")
        alice.locator("#projectForm .primary").click()
        alice.get_by_text("Browser trial", exact=True).wait_for()
        click(alice, "submit")
        alice.get_by_text("Pending", exact=True).wait_for()
        assert alice.locator('[data-a="nav:history"]').count() == 0
        assert alice.locator('[data-a="revisionAudit"]').count() == 0
        task = '[data-a="nav:folder"] .count'
        assert not alice.locator(task).inner_text()
        reviewer = signin("casey")
        assert reviewer.locator(task).inner_text() == "Review"
        click(reviewer, "nav:folder")
        reviewer.locator(".revision-changes").wait_for()
        assert '"Browser trial"' in reviewer.locator(".revision-changes").inner_text()
        assert not reviewer.locator('[data-a="approve"]').count()
        reviewer.locator(".revision-changes summary").click()
        reviewer.locator(".revision-changes summary").click()
        click(reviewer, "review")
        reviewer.get_by_text("You marked this revision", exact=False).wait_for()
        assert reviewer.locator(task).inner_text() == "Decide"
        for width, action in [(390, "request-changes"), (1280, "approve")]:
            reviewer.set_viewport_size({"width": width, "height": 780})
            click(reviewer, action)
            reviewer.locator("#vote-title").wait_for()
            assert "revision" in reviewer.locator("#vote-title").inner_text()
            effect = "After confirmation, 1 of 1 approvals" if action == "approve" else "Review stops"
            assert effect in reviewer.locator("dialog").inner_text()
            assert "Browser trial" in reviewer.locator("dialog").inner_text()
            assert reviewer.locator("dialog .output").inner_text() == reviewer.locator(".page .output").inner_text()
            assert reviewer.locator("dialog").evaluate("e => e.scrollWidth <= e.clientWidth")
            assert reviewer.locator('dialog [data-a="close"]').evaluate("e => e === document.activeElement")
            context = reviewer.locator("dialog .preview-context")
            assert "Unchanged preview fields" in context.locator("summary").inner_text()
            assert not context.evaluate("e => e.open")
            context.locator("summary").press("Enter")
            assert '"Mobile edit"' in context.inner_text()
            assert "Browser trial" not in context.inner_text()
            assert reviewer.locator("dialog").evaluate("e => e.scrollWidth <= e.clientWidth")
            reviewer.keyboard.press("Escape")
            reviewer.get_by_text("Pending", exact=True).wait_for()
        admin = signin("admin")
        click(admin, "nav:folder")
        admin.get_by_text("Pending", exact=True).wait_for()
        assert not admin.locator(task).inner_text()
        parallel = signin("drew", 360)
        click(parallel, "menu")
        click(parallel, "nav:folder")
        click(parallel, "review")
        click(parallel, "approve")
        parallel.locator("#vote-title").wait_for()
        click(reviewer, "approve")
        reviewer.locator("#cast-vote").click()
        reviewer.get_by_text("Approved", exact=True).wait_for()
        assert not reviewer.locator(task).inner_text()
        parallel.locator("#cast-vote").click()
        refresh_vote = parallel.get_by_role("button", name="Refresh revision", exact=True)
        refresh_vote.wait_for(timeout=6000)
        assert refresh_vote.evaluate("e => e === document.activeElement")
        assert parallel.locator('[data-a="approve"]').is_disabled()
        refresh_vote.click()
        parallel.get_by_text("Approved", exact=True).wait_for(timeout=6000)
        assert not parallel.locator('[data-a="approve"]').count()
        parallel.context.close()
        click(reviewer, "withdraw")
        assert "Approved by Casey" in reviewer.locator("dialog").inner_text()
        assert "After confirmation, 0 of 1 approvals" in reviewer.locator("dialog").inner_text()
        assert "Your review is also removed" in reviewer.locator("dialog").inner_text()
        reviewer.locator('dialog [data-a="close"]').click()
        reviewer.get_by_text("Approved", exact=True).wait_for()
        click(reviewer, "nav:vault")
        click(reviewer, "openVault")
        reviewer.frame_locator("#personal").locator(
            "input[type=email]:visible"
        ).wait_for()
        click(admin, "policy")
        admin.locator("#cast-vote").click()
        admin.get_by_text("Project or reviews changed.", exact=False).wait_for()
        click(admin, "refresh")
        admin.get_by_text("Approved", exact=True).wait_for()
        roster = admin.locator(".review-roster")
        roster.locator("summary").press("Enter")
        assert roster.locator("strong").all_inner_texts() == ["Casey", "Drew"]
        assert roster.locator("small").all_inner_texts() == ["Vote recorded", "Reviewed"]
        admin.set_viewport_size({"width": 360, "height": 850})
        click(admin, "policy")
        dialog = admin.locator("dialog")
        assert "1 of 1 approvals recorded" in dialog.inner_text()
        assert "Reviews will be cleared for Casey, Drew" in dialog.inner_text()
        assert "Approved by Casey" in dialog.inner_text()
        assert "2 active independent reviewers" in dialog.inner_text()
        assert dialog.evaluate("e => e.scrollWidth <= e.clientWidth")
        assert dialog.locator('[data-a="close"]').evaluate("e => e === document.activeElement")
        admin.keyboard.press("Escape")
        admin.get_by_text("Approved", exact=True).wait_for()
        click(admin, "policy")
        admin.locator("#cast-vote").click()
        admin.get_by_text("Require 1 approval", exact=True).wait_for()
        admin.get_by_text("No votes yet", exact=True).wait_for()
        admin.set_viewport_size({"width": 1350, "height": 850})
        click(admin, "revisionAudit")
        revision = admin.locator("#audit-revision").input_value()
        assert revision.isdigit() and int(revision) > 1
        assert admin.locator(".page .data:visible").count()
        assert admin.locator(".page .data:visible").evaluate_all(
            "(rows, rev) => rows.every(row => row.dataset.revision === rev)", revision
        )
        click(admin, "nav:users")
        admin.on("dialog", lambda dialog: dialog.accept())
        click(admin, "revoke:casey")
        admin.get_by_text("Revoked", exact=True).wait_for()
        click(admin, "nav:folder")
        admin.get_by_text("Approval needs 1 more.", exact=False).wait_for()
        assert roster.locator("strong").all_text_contents() == ["Drew"]
        click(admin, "nav:users")
        reviewer.locator("#login").wait_for(timeout=20000)
        assert not reviewer.locator("#personal").count()
        def refresh_filters():
            old = admin.locator("#filter").element_handle()
            click(admin, "refresh")
            old.wait_for_element_state("hidden")

        for width in [360, 1350]:
            admin.set_viewport_size({"width": width, "height": 850})
            admin.locator("#member-access").select_option("expired")
            admin.get_by_text("No matches found").wait_for()
            admin.locator("#member-role").select_option("reviewers")
            admin.locator("#member-access").select_option("revoked")
            admin.locator("#filter").fill("casey")
            refresh_filters()
            assert admin.locator("#member-role").input_value() == "reviewers"
            assert admin.locator("#member-access").input_value() == "revoked"
            assert admin.locator("#filter").input_value() == "casey"
            assert "Casey" in admin.locator(".page .data:visible").inner_text()
            admin.locator("#member-access").select_option("current")
            admin.get_by_text("No matches found").wait_for()
            admin.locator("#reset-filters").click()
            assert admin.locator("#filter").evaluate("e => e === document.activeElement")
            assert admin.locator("#reset-filters").is_disabled()
            assert admin.evaluate("document.documentElement.scrollWidth <= innerWidth")
        admin.get_by_role("button", name="Activity for Casey").press("Enter")
        assert admin.locator("#audit-member").input_value() == "casey"
        assert admin.locator("#audit-member").evaluate("e => e === document.activeElement")
        admin.get_by_text("Admin · revoke", exact=False).first.wait_for()
        assert admin.locator(".page .data:visible").filter(has_text="Casey · approve").count()
        refresh_filters()
        assert admin.locator("#audit-member").input_value() == "casey"
        # Revisiting the current page refreshes its snapshot. Wait for the
        # replacement controls before editing filters on a slow server.
        previous = admin.locator("#audit-member").element_handle()
        click(admin, "nav:history")
        previous.wait_for_element_state("hidden")
        assert admin.locator("#audit-member").input_value() == "casey"
        admin.locator("#reset-filters").click()
        admin.get_by_text("Admin · revoke", exact=False).first.wait_for()
        for width in [1350, 360]:
            admin.set_viewport_size({"width": width, "height": 850})
            order = admin.locator("#audit-order")
            rows = admin.locator("#audit-events strong")
            newest = rows.all_inner_texts()
            assert order.input_value() == "newest" and len(newest) > 1
            order.select_option("oldest")
            assert rows.all_inner_texts() == newest[::-1]
            admin.locator("#audit-revision").select_option("1")
            assert admin.locator(".page .data:visible").count()
            assert not admin.locator('.page .data:not([data-revision="1"]):visible').count()
            admin.locator("#audit-outcome").select_option("allowed")
            day = admin.locator("#audit-day")
            timestamp = admin.locator(".page .data:visible small").first.inner_text()
            assert " UTC" in timestamp
            day.select_option(timestamp[:10])
            admin.locator("#filter").fill("revision")
            refresh_filters()
            assert day.input_value() == timestamp[:10]
            assert admin.locator(".page .data:visible small").evaluate_all(
                "(rows, date) => rows.length > 0 && rows.every(r => r.textContent.startsWith(date))",
                timestamp[:10],
            )
            assert admin.locator("#audit-revision").input_value() == "1"
            assert admin.locator("#audit-outcome").input_value() == "allowed"
            assert admin.locator("#filter").input_value() == "revision"
            admin.locator("#reset-filters").click()
            assert admin.locator("#reset-filters").is_disabled()
            assert day.input_value() == ""
            assert order.input_value() == "oldest"
            order.select_option("newest")
            admin.locator("#audit-action").select_option("revoke")
            admin.locator("#audit-actor").select_option("casey")
            admin.locator("#audit-subject").select_option(label="casey")
            # Casey was the subject of this revocation, not the actor.
            admin.get_by_text("No matches found").wait_for()
            admin.locator("#audit-actor").select_option("admin")
            admin.locator("#filter").fill("revoke ADMIN")
            admin.locator("#audit-outcome").select_option("allowed")
            refresh_filters()
            assert admin.locator("#audit-actor").input_value() == "admin"
            assert admin.locator("#audit-subject").input_value() == ":casey"
            assert admin.locator("#audit-action").input_value() == "revoke"
            assert admin.locator(".page .data:visible").count() >= 1
            admin.locator("#filter").fill("no-such-event")
            admin.get_by_text("No matches found").wait_for()
            admin.locator("#filter").clear()
            admin.locator("#audit-outcome").select_option("denied")
            assert not admin.locator('.page .data[data-outcome="allowed"]:visible').count()
            assert admin.evaluate("document.documentElement.scrollWidth <= innerWidth")
            admin.locator("#reset-filters").click()
        click(alice, "refresh")
        alice.get_by_text("Pending", exact=True).wait_for()
        click(mobile, "menu")
        click(mobile, "nav:vault")
        assert mobile.evaluate("document.documentElement.scrollWidth<=innerWidth")
        click(mobile, "openVault")
        mobile.frame_locator("#personal").locator(
            "input[type=email]:visible"
        ).wait_for()
        assert mobile.evaluate("document.documentElement.scrollWidth<=innerWidth")
        click(mobile, "menu")
        click(mobile, "nav:device")
        mobile.get_by_text("This browser").wait_for()
        mobile.get_by_text("Password and authenticator", exact=False).first.wait_for()
        click(mobile, "menu")
        click(mobile, "logout")
        mobile.locator("#login").wait_for()
        print("PASS  separate origins, review, revocation, mobile and logout")
        keys = alice.context.new_cdp_session(alice)
        keys.send("WebAuthn.enable")

        def device():
            return keys.send(
                "WebAuthn.addVirtualAuthenticator",
                {
                    "options": {
                        "protocol": "ctap2",
                        "transport": "usb",
                        "hasUserVerification": True,
                        "isUserVerified": True,
                        "automaticPresenceSimulation": True,
                    }
                },
            )["authenticatorId"]

        first = device()
        password = (home / "passwords/alice").read_text()
        click(alice, "nav:device")
        shot(alice, "sessions")
        click(alice, "enroll")
        alice.locator("#enroll #password").fill(password)
        alice.locator("#enroll .primary").click()
        code = alice.locator("#recovery").inner_text(timeout=12000)
        assert len(code) == 32 and code.encode() not in (home / "lab.db").read_bytes()
        click(alice, "done")

        def keylogin(method="signin", recovery=None):
            alice.locator("#name").fill("alice")
            alice.locator("#password").fill(password)
            alice.locator("#method").select_option(method)
            if recovery:
                alice.locator("#code").fill(recovery)
            alice.locator("#login button").click()

        from unittest.mock import patch

        from lab.common import Failure
        from lab.sessions import request

        db = home / "lab.db"

        def begin():
            return request(
                db,
                "",
                "key-begin",
                {"name": "alice", "password": password, "purpose": "signin"},
                url,
            )[0]

        def denied(ticket, credential, origin):
            try:
                request(
                    db,
                    "",
                    "key-finish",
                    {"ticket": ticket, "credential": credential},
                    origin,
                )
            except Failure:
                return
            raise AssertionError("Unexpected assertion accepted")

        options = begin()
        proof = alice.evaluate(
            """async options => (await navigator.credentials.get({
            publicKey:PublicKeyCredential.parseRequestOptionsFromJSON(options)
        })).toJSON()""",
            options["publicKey"],
        )
        denied(options["ticket"], proof, "https://localhost:1")
        denied(options["ticket"], proof, url)
        denied(begin()["ticket"], proof, url)
        options = begin()
        proof = alice.evaluate(
            """async options => (await navigator.credentials.get({
            publicKey:PublicKeyCredential.parseRequestOptionsFromJSON(options)
        })).toJSON()""",
            options["publicKey"],
        )
        with patch("lab.sessions.time.time", return_value=time.time() + 61):
            denied(options["ticket"], proof, url)
        print(
            "PASS  wrong origin, spent ticket, challenge mismatch and expiry rejected"
        )
        keylogin()
        alice.locator('[data-a="openVault"]').wait_for(timeout=10000)
        click(alice, "nav:device")
        alice.get_by_text("Required", exact=True).wait_for()
        shot(alice, "key")

        def manage(action):
            click(alice, action)
            alice.locator("#enroll #password").fill(password)
            alice.locator("#enroll .primary").click()

        def complete_change(old):
            fresh = alice.locator("#recovery").inner_text(timeout=12000)
            assert fresh != old
            click(alice, "done")
            keylogin()
            alice.locator('[data-a="openVault"]').wait_for(timeout=10000)
            click(alice, "nav:device")
            alice.get_by_text("Required", exact=True).wait_for()
            return fresh

        original = begin()["publicKey"]["allowCredentials"][0]["id"]
        manage("add")
        swap = alice.get_by_role("button", name="Register spare key")
        swap.wait_for(timeout=10000)
        keys.send("WebAuthn.removeVirtualAuthenticator", {"authenticatorId": first})
        second = device()
        swap.click()
        code = complete_change(code)
        registered = begin()["publicKey"]["allowCredentials"]
        assert len(registered) == 2 and registered[0]["id"] == original
        assert alice.get_by_text("Used for this session", exact=False).count() == 1
        alice.get_by_text("Password and security key", exact=False).first.wait_for()
        shot(alice, "spares")
        remove = alice.locator('[data-a^="remove:"]').first.get_attribute("data-a")
        manage(remove)
        code = complete_change(code)
        assert begin()["publicKey"]["allowCredentials"] == registered[1:]
        assert not alice.locator('[data-a^="remove:"]').count()
        previous_code = code
        manage("rotate")
        code = complete_change(code)
        try:
            request(
                db,
                "",
                "key-begin",
                {
                    "purpose": "recover",
                    "name": "alice",
                    "password": password,
                    "code": previous_code,
                },
                url,
            )
        except Failure:
            pass
        else:
            raise AssertionError("Previous recovery code still works")
        print(
            "PASS  spare key sign-in, removal with retained key and independent code rotation"
        )

        previous = alice.context.cookies(url)[0]["value"]
        alice.context.clear_cookies()
        alice.reload()
        keys.send("WebAuthn.removeVirtualAuthenticator", {"authenticatorId": second})
        device()
        # Abort after creating a candidate. The original key and code must survive.
        pending = request(
            db,
            "",
            "key-begin",
            {"purpose": "recover", "name": "alice", "password": password, "code": code},
            url,
        )[0]
        candidate = alice.evaluate(
            """async options => (await navigator.credentials.create({
            publicKey:PublicKeyCredential.parseCreationOptionsFromJSON(options)
        })).toJSON()""",
            pending["publicKey"],
        )
        test = request(
            db,
            "",
            "key-finish",
            {"ticket": pending["ticket"], "credential": candidate},
            url,
        )[0]
        assert test["stage"] == "confirm"
        denied(test["ticket"], proof, url)
        assert begin()["publicKey"]["allowCredentials"] == registered[1:]
        request(db, previous, "state", {})
        print(
            "PASS  failed replacement proof preserved original key, recovery code and session"
        )
        keylogin("recover", code)
        replacement = alice.locator("#recovery").inner_text(timeout=12000)
        assert replacement != code
        click(alice, "done")
        try:
            request(home / "lab.db", previous, "state", {})
        except Failure:
            pass
        else:
            raise AssertionError("Previous session survived recovery")
        keylogin("recover", code)
        alice.get_by_text("Sign-in failed", exact=True).wait_for(timeout=5000)
        keylogin()
        alice.locator('[data-a="openVault"]').wait_for(timeout=10000)
        print(
            "PASS  virtual USB security key, sign-in, lost-key replacement, session invalidation and recovery replay rejection"
        )
        click(alice, "logout")
        alice.locator("#name").fill("alice")
        alice.locator("#method").select_option("reset")
        alice.locator("#code").fill(replacement)
        new_password = secrets.token_urlsafe(24)
        alice.locator("#newPassword").fill(new_password)
        alice.locator("#login button").click()
        rotated = alice.locator("#recovery").inner_text(timeout=12000)
        assert rotated != replacement
        click(alice, "done")
        keylogin()
        alice.get_by_text("Sign-in failed", exact=True).wait_for(timeout=5000)
        password = new_password
        keylogin()
        alice.locator('[data-a="openVault"]').wait_for(timeout=10000)
        for path in home.glob("lab.db*"):
            assert all(
                value.encode() not in path.read_bytes()
                for value in (code, replacement, rotated, password)
            )
        print(
            "PASS  password reset with registered key and recovery code, old password rejected"
        )
        browser.close()


if __name__ == "__main__":
    try:
        run()
    except Exception as exc:  # noqa: BLE001
        print(
            type(exc).__name__,
            [
                (Path(x.filename).name, x.lineno)
                for x in traceback.extract_tb(exc.__traceback__)
                if "/app/" in x.filename
            ],
        )
        sys.exit(1)
