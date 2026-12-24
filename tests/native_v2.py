"""Synthetic V1 to V2 migration with independent stock-client readback."""
import secrets
from playwright.sync_api import sync_playwright, TimeoutError as PlaywrightTimeout


def stock_client(fresh, target, new, create):
    page = fresh("/#/" + ("register" if create else "login"))
    page.locator("input[type=email]:visible").fill(target)
    page.get_by_text("Continue", exact=True).first.click()
    page.locator("input[type=password]:visible").first.wait_for()
    for field in page.locator("input[type=password]:visible").all():
        field.fill(new)
    if create:
        page.locator("input[type=checkbox]").uncheck()
    page.get_by_role("button", name="Create account" if create else "Log in", exact=True).click()
    later = page.get_by_text("Add it later", exact=True)
    badge = page.get_by_text("All vaults", exact=True).filter(visible=True).first
    later.or_(badge).first.wait_for()
    if later.is_visible():
        later.click()
        page.get_by_text("Skip to web app", exact=True).click()
    badge.wait_for()
    try:
        page.get_by_text("Skip", exact=True).click(timeout=1500)
    except PlaywrightTimeout:
        pass
    return page

def trial(browser):
    origin = "https://127.0.0.1:8443"
    source, target = "old@example.com", "v2@example.com"
    old, new, secret = [secrets.token_urlsafe(27) + "Aa1!" for _ in range(3)]
    key = "NK1-" + "-".join(secrets.token_hex(2).upper() for _ in range(8))
    title = "Synthetic private entry"
    leaks = []

    def watch(request):
        body = request.post_data_buffer or b""
        if not request.url.startswith(origin + "/") or any(
            x.encode() in body or x in request.url for x in (old, new, secret, title, key)
        ):
            leaks.append(True)

    def fresh(route):
        page = browser.new_page(ignore_https_errors=True, locale="en-US")
        page.set_default_timeout(12000)
        page.on("request", watch)
        # Mirror Studio's additive response policy on the bundled client.
        def studio_entry(request_route):
            response = request_route.fetch()
            headers = dict(response.headers)
            key = "content-security-policy"
            extra = "connect-src 'self'; img-src 'self' data: blob:; frame-src 'none'; form-action 'self'; object-src 'none'"
            headers[key] = (headers[key] + ", " if key in headers else "") + extra
            request_route.fulfill(response=response, headers=headers)

        page.route(origin + "/", studio_entry)
        page.goto(origin + route)
        return page

    p = fresh("/kp/index.html")
    p.evaluate("""async ([email,pw,title,secret])=>{
      await vault.register(email,pw);
      await vault.unlock(email,pw);
      await vault.read();
      await vault.save({kind:"login",title,password:secret,username:"lab",tags:["Test"],
        sites:[{url:"https://example.test"}],custom:[{name:"Private",value:"hidden",type:1}]});
      await vault.save({kind:"note",title:"Test note",notes:"Example note"});
      vault.lock();
    }""", [source, key + ":" + old, title, secret])
    p.close()
    stock_client(fresh, target, new, True).close()
    p = fresh("/kp/index.html#v2")
    p.fill("#email", target)
    p.fill("#master", new)
    p.click("#unlock .primary")
    p.click("[data-a=copyV1]")
    p.fill("#copy-email", source)
    p.fill("#copy-master", old)
    p.click("#copy-proof summary")
    p.fill("#vaultKey", key)
    p.click("#copy-v1 .primary")
    status = p.locator("#copy-v1 [role=status]")
    status.filter(has_text="2 ready").wait_for()
    assert p.evaluate("async()=> (await vault.read()).length") == 0
    p.click("#copy-v1 .primary")
    status.filter(has_text="Verified 2 copies").wait_for()
    print("PASS  V1 preview and V2 copy readback")
    p.click("#copy-v1 .border")
    p.locator(".item").filter(has_text=title).click()
    p.click('[data-a="editItem"]')
    assert p.input_value("#password") == secret
    p.fill("#password","12345")
    p.click("#edit .primary")
    p.locator("#edit").wait_for(state="hidden")
    p.click('[data-view="health"]')
    p.locator(".vh-intro").wait_for()
    p.click('[data-view="review:weak"]')
    assert p.locator(".item").count() == 1 and title in p.locator(".item").inner_text()
    # A changed destination must also fail the explicit resume path.
    for resume in (False, True):
        p.click("[data-a=copyV1]")
        if resume:
            p.check("#copy-resume")
        p.fill("#copy-email", source)
        p.fill("#copy-master", old)
        p.click("#copy-proof summary")
        p.fill("#vaultKey", key)
        p.click("#copy-v1 .primary")
        status.filter(has_text="Nothing was copied").wait_for()
        assert p.evaluate("async()=> (await vault.read()).length") == 2
        p.click("#copy-v1 .border")
    p.click('[data-a="lock"]')
    assert p.evaluate("!items.length && !document.body.innerText.includes('Synthetic private entry')")
    p.close()
    p = stock_client(fresh, target, new, False)
    p.get_by_text(title,exact=True).first.click()
    p.get_by_text("Edit",exact=True).first.click()
    assert p.locator("input[type=password]:visible").first.input_value() == "12345"
    p.close()
    p = fresh("/kp/index.html")
    assert p.evaluate("""async ([email,pw,secret])=>{
      await vault.unlock(email,pw);
      const old = await vault.read();
      return old.length===2 && old.some(i=>i.password===secret);
    }""", [source,key + ":" + old,secret])
    assert not leaks
    print("PASS  native edit, Vault Health, independent readback and original V1 preserved")


if __name__ == "__main__":
    with sync_playwright() as pw:
        trial(pw.chromium.launch())
