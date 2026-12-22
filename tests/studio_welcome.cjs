// Run with Playwright and its Chromium browser installed. All requests are intercepted.
const { chromium, firefox } = require("playwright");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname, "..");
const assets = {
  "/qr.js": "web/items/qr.js",
  "/ui.js": "web/items/ui.js",
  "/app.js": "web/app.js",
  "/style.css": "web/style.css",
  "/kit.js": "studio/kit.js",
  "/setup.js": "studio/setup.js",
};
async function exercise(browser, width, scenario) {
  const page = await browser.newPage({ viewport: { width, height: 900 } });
  page.setDefaultTimeout(4000);
  let release, calls = 0;
  const preferences = [];
  const gate = new Promise((resolve) => { release = resolve; });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    assert.equal(url.origin, "https://workspace.test");
    const file = url.pathname;
    if (file === "/") {
      const body = fs.readFileSync(path.join(root, "web/index.html"), "utf8")
        .replace('<script defer src="/app.js"', '<script defer src="/kit.js"></script><script defer src="/setup.js"></script><script defer src="/app.js"');
      return route.fulfill({ contentType: "text/html", body });
    }
    if (scenario === "rotate" && file === "/api/replace-finish") {
      calls++;
      return route.fulfill({ json: {} });
    }
    if ((scenario === "rotate" && file === "/api/replace-begin") ||
        (scenario === "member" && file === "/api/prepare"))
      return route.fulfill({ json: {
        ticket: "sample", secret: "A".repeat(32),
        qr: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg'/%3E",
      } });
    if (scenario === "member" && file === "/api/finish") {
      assert.equal(route.request().postDataJSON().code, "012345");
      return route.fulfill({ status: 400, json: { error: "Try a fresh code." } });
    }
    if (scenario === "kit" && file === "/api/setup-done") {
      calls++;
      return route.fulfill({ status: calls === 1 ? 503 : 200, json: {} });
    }
    if (["kit", "guide", "rotate"].includes(scenario) && file === "/api/state")
      return route.fulfill({ json: {
        name: "trial", team: "owners", permissions: [], sid: "current",
        sessions: [{ id: "current", started: 100, seen: 120, key_slot: null }],
        keys: [], passkeys: [], showGuide: scenario !== "rotate", setup: scenario === "kit" ? "kit" : null,
      } });
    if (scenario === "guide" && file === "/api/dismiss-guide") {
      preferences.push(route.request().postDataJSON().hide);
      if (preferences.length === 1) return route.fulfill({ status: 503, json: {} });
      return route.fulfill({ json: {} });
    }
    if (file === "/api/state") return route.fulfill({ status: 401, json: {} });
    if (file === "/api/welcome") {
      calls++;
      await gate;
      if (calls === 1 && scenario === "retry")
        return route.fulfill({ status: 401, json: {} });
      return route.fulfill({ json: { first: scenario === "owner" } });
    }
    if (assets[file]) return route.fulfill({ path: path.join(root, assets[file]) });
    return route.abort();
  });
  if (scenario === "rotate") {
    release();
    await page.goto("https://workspace.test/#device");
    await page.getByRole("button", { name: "Replace authenticator" }).click();
    await page.fill("dialog #password", require("node:crypto").randomUUID());
    await page.fill("#code", "012345");
    await page.click("dialog .primary");
    await page.locator("#includeSeed").waitFor();
    assert.equal(await page.isChecked("#includeSeed"), false);
    await page.evaluate(() => {
      window.print = () => {
        const kit = document.querySelector(".paper-kit");
        window.backup = [kit.querySelectorAll(".kit-qr").length,
          kit.textContent.includes("AAAA AAAA")];
      };
    });
    await page.click("#printBackup");
    assert.deepEqual(await page.evaluate(() => window.backup), [1, false]);
    await page.check("#includeSeed");
    await page.click("#printBackup");
    assert.deepEqual(await page.evaluate(() => window.backup), [2, true]);
    assert.equal(await page.locator(".paper-kit").count(), 0);
    assert(await page.locator("dialog").evaluate(e => e.scrollWidth <= e.clientWidth));
    await page.fill("#code", "654321");
    await page.click("dialog .primary");
    await page.locator("#passkey-login").waitFor();
    assert.equal(calls, 2);
    assert.equal(await page.locator("#recovery").count(), 0);
    assert.deepEqual(errors, []);
    await page.close();
    return;
  }
  if (scenario === "kit") {
    await page.goto("https://workspace.test/#device");
    const next = page.locator("#continueSetup");
    await next.waitFor();
    assert(await page.locator(".shell").evaluate(e => e.inert));
    assert(await page.locator("#printKit").evaluate(e => e === document.activeElement));
    await next.press("Enter");
    await page.getByText("Couldn’t finish setup. Check your connection and try again.").waitFor();
    assert.equal(await next.innerText(), "Go to workspace");
    assert(await next.evaluate(e => e === document.activeElement), "Kit retry lost keyboard focus");
    assert(await page.locator(".shell").evaluate(e => e.inert));
    await page.keyboard.press("Enter");
    await page.locator("#hide-guide").waitFor();
    assert.equal(calls, 2);
    assert.equal(await next.count(), 0);
    assert.equal(await page.locator(".shell").evaluate(e => e.inert), false);
    assert.deepEqual(errors, []);
    await page.close();
    return;
  }
  if (scenario === "guide") {
    await page.goto("https://workspace.test/#device");
    await page.locator("#hide-guide").waitFor();
    assert.equal(await page.isChecked("#hide-guide"), false);
    if (width > 600) await page.check("#hide-guide");
    const start = width === 320;
    const choice = page.locator(start ? "#guide-start" : "#guide-later");
    await choice.press("Enter");
    await page.getByText("Couldn’t save your choice. Try again.").waitFor();
    assert.equal(await page.isChecked("#hide-guide"), width > 600);
    assert(await choice.evaluate(e => e === document.activeElement), "Retry lost keyboard focus");
    await page.keyboard.press("Enter");
    if (!start) {
      await page.locator("dialog").waitFor({ state: "hidden" });
      const kit = page.getByRole("button", { name: "Print / Save PDF" });
      await kit.waitFor();
      await page.evaluate(() => {
        window.print = () => {
          const article = document.querySelector(".paper-kit");
          window.printCheck = {
            label: article.textContent.includes("Authenticator app"),
            isolated: document.body.classList.contains("printing-kit"),
            fields: article.querySelectorAll(".write-in").length,
            inputs: article.querySelectorAll("input, textarea").length,
          };
        };
      });
      await kit.press("Enter");
      assert.deepEqual(await page.evaluate(() => window.printCheck),
        { label: true, isolated: true, fields: 5, inputs: 0 });
      assert.equal(await page.locator(".printing-kit, .paper-kit").count(), 0);
      await page.emulateMedia({ media: "print" });
      assert(await page.locator("#app").isHidden());
      await page.emulateMedia({ media: "screen" });
      const replay = page.getByRole("button", { name: "View guide" });
      await replay.click();
      assert.equal(await page.locator("#hide-guide").count(), 0);
      await page.keyboard.press("Escape");
      await page.locator("dialog").waitFor({ state: "hidden" });
      await replay.click();
      assert(await page.evaluate(() => document.querySelector("dialog").scrollWidth <= document.querySelector("dialog").clientWidth));
      await page.click("#guide-start");
    }
    await page.locator("dialog input[name=label]").waitFor();
    assert.deepEqual(preferences, [width > 600, width > 600]);
    assert.deepEqual(errors, []);
    await page.close();
    return;
  }
  const pending = page.waitForRequest("**/api/welcome");
  await page.goto("https://workspace.test/");
  await pending;
  try {
    assert.equal(await page.locator("form").count(), 0, "premature credentials form");
    assert.equal(await page.getByRole("status").filter({hasText: "Opening"}).count(), 1);
  } finally { release(); }
  if (scenario === "retry") {
    const retry = page.getByRole("button", { name: "Try again" });
    await retry.waitFor();
    assert.equal(calls, 1);
    assert.equal(await page.locator("form").count(), 0);
    await page.keyboard.press("Tab");
    assert(await retry.evaluate((e) => e === document.activeElement));
    await page.keyboard.press("Enter");
  }
  await page.locator(scenario === "owner" ? "#confirm" : "#passkey-login").waitFor();
  if (scenario === "member") {
    const code = page.locator("#code");
    await code.fill("012 345");
    assert.equal(await code.inputValue(), "012345");
    await code.fill("0123456");
    assert.equal(await code.evaluate(e => e.validity.valid), false);
    await page.selectOption("#method", "recover");
    await code.fill("012 345");
    assert.equal(await code.inputValue(), "012 345");
    await page.locator(".pk-help summary").press("Enter");
    assert(await page.locator(".pk-help strong").isVisible());
    assert.equal(await page.locator(".pk-help strong").innerText(), "Sessions → Add passkey");
  }
  if (scenario === "member") {
    await page.getByRole("button", { name: "Join with an invitation" }).click();
    await page.fill("#invite", "synthetic");
    await page.fill("#name", "Trial");
    const password = require("node:crypto").randomUUID();
    await page.fill("#password", password);
    await page.fill("#confirm", password);
    await page.getByRole("button", { name: "Set up authenticator" }).click();
    const code = page.locator("#code");
    await code.fill("012\u202f345");
    assert.equal(await code.inputValue(), "012345");
    await page.getByRole("button", { name: "Verify and create vault" }).click();
    await page.getByText("Try a fresh code.").waitFor();
    assert.equal(await code.inputValue(), "");
    assert(await code.evaluate(e => document.activeElement === e));
  }
  assert.equal(await page.locator("form").count(), 1);
  assert.equal(calls, scenario === "retry" ? 2 : 1);
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert.deepEqual(errors, []);
  await page.close();
}
(async () => {
  const engine = process.argv.includes("--firefox") ? firefox : chromium;
  const browser = await engine.launch(engine === chromium ? { executablePath: process.env.CHROMIUM } : {});
  try {
    for (const width of [320, 360, 1440])
      for (const scenario of ["owner", "member", "retry", "kit", "guide", "rotate"])
        await exercise(browser, width, scenario);
    console.log(engine.name(), "owner, member, keyboard retry, Emergency Kit and passkey tutorial passed at all three widths");
  } finally { await browser.close(); }
})();
