"""Stock Chromium extension against a disposable direct Vaultwarden endpoint only."""
import secrets
from playwright.sync_api import sync_playwright
from native_v2 import stock_client

ORIGIN = "https://127.0.0.1:8443"


def trial(pw, modern):
    email = "v2@example.com" if modern else "extension@example.com"
    password = secrets.token_urlsafe(27) + "Aa1!"
    browser = pw.chromium.launch()

    def fresh(route):
        page = browser.new_page(ignore_https_errors=True, locale="en-US")
        page.goto(ORIGIN + route)
        return page

    if modern:
        stock_client(fresh, email, password, True).close()
    q = fresh("/kp/index.html" + ("#v2" if modern else ""))
    q.evaluate("""async ([email, master, modern]) => {
        if (!modern) await vault.register(email, master);
        await vault.unlock(email, master, modern);
        await vault.read();
        await vault.save({kind:"login",title:"Synthetic Orbit",username:"tester",password:crypto.randomUUID()});
        vault.lock();
    }""", [email,password,modern])
    browser.close()
    with pw.chromium.launch_persistent_context("/tmp/profile-" + str(modern), headless=False,
            channel="chromium", ignore_https_errors=True, locale="en-US",
            args=["--disable-extensions-except=/ext", "--load-extension=/ext",
                  "--disable-background-networking", "--disable-dev-shm-usage",
                  "--disable-gpu", "--ignore-certificate-errors"]) as ctx:
        worker = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event("serviceworker")
        p = ctx.pages[0]
        p.set_default_timeout(45000)
        p.goto(worker.url.rsplit("/",1)[0] + "/popup/index.html?uilocation=popout")
        login = p.get_by_role("button", name="Log in",exact=True)
        for _ in range(3):
            login.click()
            p.wait_for_timeout(1500)
            if p.locator("input[type=email]:visible").count():
                break
        p.get_by_text("bitwarden.com",exact=True).first.click()
        p.get_by_text("self-hosted",exact=True).click()
        p.get_by_text("Server URL",exact=True).first.wait_for()
        p.locator("input:visible").last.fill(ORIGIN)
        p.get_by_text("Save",exact=True).click()
        p.get_by_text("self-hosted",exact=True).wait_for()
        p.locator("input[type=email]").fill(email)
        p.get_by_text("Continue",exact=True).click()
        p.locator("input[type=password]:visible").fill(password)
        p.locator("button[type=submit]:visible").click()
        p.get_by_text("Synthetic Orbit",exact=True).first.wait_for()
        assert "tester" in p.locator("body").inner_text()
        print("PASS  direct extension sign-in and sync", "V2" if modern else "V1")


if __name__ == "__main__":
    with sync_playwright() as pw:
        trial(pw, True)
        trial(pw, False)
