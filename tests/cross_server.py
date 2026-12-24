"""Two independent databases, no published ports. Only invented accounts and items."""
from pathlib import Path
import secrets
from playwright.sync_api import sync_playwright
from native_v2 import stock_client

TARGET = "https://127.0.0.1:8443"
SOURCE = "https://127.0.0.1:9443"


def trial(browser):
    old, new, marker = [secrets.token_urlsafe(27) + "Aa1!" for _ in range(3)]
    source, target = "source@example.test", "destination@example.com"
    leaks, requests, writes = [], [], []

    def fresh(route, origin=TARGET, fixture=False):
        page = browser.new_page(ignore_https_errors=True, locale="en-US")
        page.set_default_timeout(20000)

        def watch(request):
            body = request.post_data_buffer or b""
            if not request.url.startswith(origin + "/") or any(
                x.encode() in body or x in request.url for x in (old, new, marker)
            ):
                leaks.append(True)
            if request.url in (TARGET + "/api/folders", TARGET + "/api/ciphers") and request.method == "POST":
                writes.append(request.url)
            if "/nk-source/" in request.url:
                requests.append((request.method, request.url.split("/nk-source/")[1]))

        def studio_entry(r):
            response = r.fetch()
            headers = dict(response.headers)
            key = "content-security-policy"
            headers[key] = (headers[key] + ", " if key in headers else "") + "connect-src 'self'"
            r.fulfill(response=response, headers=headers)

        def fixture_store(r):
            # Test instrumentation only. Expose helpers in disposable setup/readback pages.
            response = r.fetch()
            body = response.text().replace("return { register, unlock, read, save,",
                "return { api, seal, bytes, current:()=>session, register, unlock, read, save,")
            if origin == SOURCE:
                body = body.replace("const result = await api(\n        prefix",
                    "window.enrollmentProof = proof; const result = await api(\n        prefix")
            r.fulfill(response=response, body=body)

        page.route(origin + "/", studio_entry)
        if fixture:
            page.route(origin + "/kp/store.js", fixture_store)
        page.on("request", watch)
        page.goto(origin + route)
        return page

    p = fresh("/kp/index.html", SOURCE, True)
    script = Path(__file__).with_name("cross_fixture.js").read_text()
    before = p.evaluate(script, [source, old, marker, "seed"])
    print("PASS  seeded 569 logins, 319 notes and 11 folders")
    owner = p
    owner.evaluate("""async () => {
      const session = vault.current();
      const request = (path, data) => vault.api("/api/two-factor/"+path, "POST", data, session.token);
      const setup = await request("get-authenticator", {masterPasswordHash:window.enrollmentProof});
      delete window.enrollmentProof;
      const key = setup.authenticator.key;
      let period = -1;
      window.nextOtp = async () => {
        while (Math.floor(Date.now()/30000)<=period || Date.now()%30000>26000)
          await new Promise(resolve=>setTimeout(resolve,300));
        period = Math.floor(Date.now()/30000);
        return rollingCode(key, Date.now());
      };
      await request("authenticator", {key,token:await window.nextOtp(),
        userVerificationToken:setup.userVerificationToken});
    }""")
    print("PASS  enrolled disposable source authenticator")
    stock_client(fresh, target, new, True).close()
    def preview(auth=True, resume=False):
        p = fresh("/kp/index.html#v2")
        assert p.request.post(TARGET + "/nk-source/api/ciphers").status == 404
        assert p.request.post(TARGET + "/nk-source/api/sync").status == 405
        p.fill("#email", target)
        p.fill("#master", new)
        p.click("#unlock .primary")
        p.click("[data-a=copyV1]")
        p.select_option("#copy-server", "https://source.test")
        if resume:
            p.check("#copy-resume")
        p.fill("#copy-email", source)
        p.fill("#copy-master", old)
        if auth:
            p.fill("#copy-otp", owner.evaluate("nextOtp()"))
        p.click("#copy-v1 .primary")
        p.wait_for_function("""()=>/ready|stopped/.test(document.querySelector('#copy-v1 [role=status]').textContent)""",timeout=120000)
        return p, p.locator("#copy-v1 [role=status]")

    p, status = preview(False)
    assert "Nothing was copied" in status.inner_text() and not writes
    p.close()
    p, status = preview()
    assert "888 ready · 11 folders · 0 unsupported" in status.inner_text()
    assert p.evaluate("async()=> (await vault.read()).length") == 0
    assert not writes
    print("PASS  zero-write preview")
    def interrupt(route):
        if writes.count(TARGET + "/api/ciphers") == 113:
            assert route.fetch().ok  # Saved, but the client never receives the response.
            route.abort()
        else:
            route.continue_()

    def confirm():
        p.click("#copy-v1 .primary")
        p.wait_for_function("""()=>/Verified|incomplete/.test(document.querySelector('#copy-v1 [role=status]').textContent)""",timeout=180000)

    p.route(TARGET + "/api/ciphers", interrupt)
    confirm()
    assert "Verification incomplete" in status.inner_text()
    p.close()
    p, status = preview(resume=True)
    assert "113 already matched" in status.inner_text()
    confirm()
    print("PASS  required MFA and recovered after lost acknowledgement at item 113")
    assert "Verified 888 copies and 11 folders" in status.inner_text()
    assert writes.count(TARGET + "/api/folders") == 11 and writes.count(TARGET + "/api/ciphers") == 888
    assert set(requests) == {("GET","info"), ("POST","identity/accounts/prelogin"),
                             ("POST","identity/connect/token"), ("GET","api/sync")}
    print("PASS  verified cross-server copy and source route restrictions")
    p.close()
    for origin, email, password, mode in [(TARGET,target,new,"verify"),(SOURCE,source,old,"source")]:
        p = owner if mode == "source" else fresh("/kp/index.html", origin, True)
        result = p.evaluate(script, [email, password, marker, mode])
        if mode == "source":
            assert before == result
        p.close()
    assert not leaks
    print("PASS  fresh unlock, all custom fields and password history, folder membership, source unchanged")


if __name__ == "__main__":
    with sync_playwright() as pw:
        trial(pw.chromium.launch())
