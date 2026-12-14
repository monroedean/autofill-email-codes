import assert from "node:assert/strict";
import path from "node:path";
import { chromium } from "playwright-core";

import { cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";

// Exercise the unmodified production manifest in an isolated browser profile.
const extension = await mkdtemp(path.join(tmpdir(), "otp-test-"));
await cp("dist", extension, { recursive: true });
const login = "https://login.example.test";
const mail = "https://mail.google.com/mail/u/0/#inbox";
const other = "https://different.other.test";
const field =
  '<label for="challenge" style="position:absolute;margin:100px;z-index:2;width:165px;height:39px">Six-digit code</label><input id="challenge" style="margin:100px;height:36px">';
let context;
try {
  context = await chromium.launchPersistentContext("", {
    channel: "chromium",
    headless: true,
    executablePath: process.env.CHROMIUM_PATH || chromium.executablePath(),
    args: [
      "--disable-extensions-except=" + extension,
      "--load-extension=" + extension,
    ],
  });
  context.setDefaultTimeout(8000);
  const errors = [];
  context.on("weberror", (e) => errors.push(e.error().message));
  // All external pages are local fixtures, including the Gmail URL.
  await context.route("https://**", (route) => {
    const url = new URL(route.request().url());
    if (![login, other, "https://mail.google.com"].includes(url.origin))
      return route.abort();
    if (url.pathname.includes("/feed/atom")) {
      return route.fulfill({ status: 401, contentType: "text/plain", body: "" });
    }
    return route.fulfill({
      contentType: "text/html",
      body:
        "<!doctype html><body>" +
        (url.host === "mail.google.com"
          ? '<table role="main"><tbody></tbody></table>'
          : field) +
        "</body>",
    });
  });
  const worker =
    context.serviceWorkers()[0] ??
    (await context.waitForEvent("serviceworker"));
  await worker.evaluate(() => {
    const nativeFetch = globalThis.fetch;
    globalThis.__feedMock = {};
    globalThis.fetch = async (input, init) => {
      const reqUrl = typeof input === "string" ? input : input?.url;
      if (reqUrl?.startsWith("https://mail.google.com/mail/u/")) {
        const hit = globalThis.__feedMock[reqUrl];
        return new Response(hit?.body ?? "", {
          status: hit?.status ?? 401,
          headers: { "content-type": "application/atom+xml" },
        });
      }
      return nativeFetch.call(globalThis, input, init);
    };
  });
  const root = "chrome-extension://" + new URL(worker.url()).host;
  const page = async (url) => {
    const p = await context.newPage();
    await p.goto(url);
    return p;
  };
  const gmail = await page(mail);
  const popup = await page(root + "/src/popup/popup.html");
  const form = await page(login);
  const chip = form.locator("html > div");
  const show = async (code, age, host = "notify.example.test") =>
    gmail.evaluate(
      ({ code, age, host }) => {
        const row = document.createElement("tr");
        row.className = "zA";
        row.innerHTML =
          '<td class="yW"><span email="notice@' +
          host +
          '"></span></td><td><span class="bog">Your verification code</span><span class="y2"></span></td><td class="xW"><span></span></td>';
        row.querySelector(".xW span").title = new Date(
          Date.now() - age,
        ).toISOString();
        document.querySelector("tbody").prepend(row);
        setTimeout(() => {
          row.querySelector(".y2").textContent = "Verification code " + code;
        }, 250);
      },
      { code, age, host },
    );
  const read = () =>
    worker.evaluate(
      async () => (await chrome.storage.session.get("entries")).entries ?? [],
    );
  await popup.reload();

  await popup.waitForFunction(
    () => document.querySelector("#site").textContent === "login.example.test",
  );
  assert.equal(await popup.locator("input").count(), 0);
  await popup.locator("#activeBtn.selected").waitFor();
  await popup.locator("#reconnectGuide").waitFor();
  await popup.locator("#warnIcon").waitFor();
  await popup
    .getByText("Action required · Reconnect Gmail", { exact: true })
    .waitFor();
  await form.bringToFront();
  // A recycled row becomes recognizable without a text/child mutation.
  // The visible form must rediscover the code without reopening the popup.
  await popup.close();
  await gmail.evaluate(() => {
    const tr = document.createElement("tr");
    tr.innerHTML =
      '<td><span email="alerts@notify.example.test"></span></td><td><span class="bog">Security code</span><span class="y2">045679 is the security code you requested.</span></td><td class="xW"><span></span></td>';
    tr.querySelector(".xW span").title = new Date(
      Date.now() - 20000,
    ).toISOString();
    document.querySelector("tbody").append(tr);
  });
  await gmail.evaluate(() =>
    document.querySelector("tr").setAttribute("role", "row"),
  );
  await chip.waitFor({ timeout: 10000 });
  assert.equal(await form.locator("input").inputValue(), "");
  await fill();
  await form.waitForFunction(
    () => document.querySelector("input").value === "045679",
  );
  await form.reload();
  await gmail.evaluate(() => {
    const stamp = new Date(Date.now() - 15000).toISOString();
    const row = document.querySelector("tr");
    row.querySelector(".xW span").title = stamp;
    row.querySelector(".y2").textContent =
      "111111 is the security code you requested.";
    row.insertAdjacentHTML(
      "afterbegin",
      '<td class="yW"><span class="bx0">4</span></td>',
    );
  });
  await chip.waitFor();
  assert.equal((await read())[0].blocked, true);
  assert.equal((await read())[0].code, undefined);
  const reminder = await chip.boundingBox();
  await form.mouse.click(reminder.x + 35, reminder.y + reminder.height / 2);
  assert.equal(await form.locator("input").inputValue(), "");
  await form.keyboard.press("Escape");
  await chip.waitFor({ state: "detached" });
  await gmail.evaluate(() => {
    const stamp = document.querySelector("tr .xW span").title;
    const thread = document.createElement("section");
    thread.setAttribute("role", "main");
    thread.innerHTML =
      '<h2 class="hP">Your security code</h2>' +
      ["111111", "222222", "333333", "044444"]
        .map(
          (code) =>
            '<div class="adn"><span class="gD" email="notice@notify.example.test"></span><span class="g3" title="' +
            stamp +
            '"></span><div class="a3s">' +
            code +
            " is the security code you requested.</div></div>",
        )
        .join("");
    document.body.append(thread);
  });
  await fill();
  await form.waitForFunction(
    () => document.querySelector("input").value === "044444",
  );
  await form.reload();
  await show("987651", 400000);
  await show("123453", 20000, "not-example.test");
  await show("042619", 10000);
  await chip.waitFor();
  assert.equal(await form.locator("input").inputValue(), "");
  assert.equal(
    await form.evaluate(() =>
      document.documentElement.innerHTML.includes("042619"),
    ),
    false,
  );
  assert.equal(
    await form.evaluate(() =>
      document.documentElement.innerHTML.includes("123453"),
    ),
    false,
  );
  const allEntries = await read();
  assert.equal(
    allEntries.filter((entry) => entry.base === "example.test").length,
    1,
  );
  assert.equal(
    allEntries.some(
      (entry) =>
        entry.host === "not-example.test" && entry.base === "not-example.test",
    ),
    true,
  );

  await form.evaluate(() => {
    window.renders = 0;
    new MutationObserver(() => window.renders++).observe(
      document.documentElement,
      { childList: true },
    );
    for (let i = 0; i < 15; i++)
      document.body.append(document.createElement("span"));
  });
  await form.waitForTimeout(350);
  assert.equal(await form.evaluate(() => window.renders), 0);
  const unrelated = await page(other);
  await unrelated.waitForTimeout(150);
  assert.equal(await unrelated.locator("html > div").count(), 0);
  await unrelated.close();
  await form.bringToFront();
  async function assertBelowInput() {
    await chip.waitFor();
    const chipRect = await chip.boundingBox();
    const inputRect = await form.locator("input").first().boundingBox();
    assert.ok(chipRect.y >= inputRect.y + inputRect.height + 6);
    assert.ok(Math.abs(chipRect.x - inputRect.x) <= 2);
  }
  async function fill() {
    await chip.waitFor();
    const rect = await chip.boundingBox();
    await form.mouse.click(rect.x + 35, rect.y + rect.height / 2);
    await chip.waitFor({ state: "detached" });
  }
  await assertBelowInput();
  await fill();
  await form.waitForFunction(
    () => document.querySelector("input").value === "042619",
  );
  assert.equal((await read())[0].code, undefined);
  await gmail.evaluate(() => {
    document
      .querySelector("tbody")
      .replaceWith(document.querySelector("tbody").cloneNode(true));
  });
  await form.waitForTimeout(400);
  assert.equal((await read())[0].code, undefined);
  await form.reload();
  await form.evaluate(() => document.body.replaceChildren());
  await show("123407", 5000);
  const statusPage = await page(root + "/src/popup/popup.html");
  await form.bringToFront();
  await statusPage.reload();
  await statusPage.locator("#copy").waitFor();
  await statusPage.getByText(/Matching email detected/).waitFor();
  await statusPage.close();
  assert.equal((await read())[0].code, "123407");
  assert.equal(await chip.count(), 0);
  await form.evaluate(() => {
    document.body.innerHTML =
      '<form style="margin:100px"><label>Verification code</label><div>' +
      '<input style="width:26px" maxlength="1" inputmode="numeric">'.repeat(6) +
      "</div></form>";
  });
  await assertBelowInput();
  await fill();
  await form.waitForFunction(
    () =>
      Array.from(document.querySelectorAll("input"), (i) => i.value).join(
        "",
      ) === "123407",
  );
  await form.reload();
  await show("654328", 2000);
  await chip.waitFor();
  await form.keyboard.press("Escape");
  await chip.waitFor({ state: "detached" });
  assert.equal(await form.locator("input").inputValue(), "");

  // Verify global pause/resume via the simplified popup (and absence of per-site pause UI).
  await show("998877", 0);
  await chip.waitFor();
  const sitePopup = await page(root + "/src/popup/popup.html");
  await form.bringToFront();
  await sitePopup.reload();
  await sitePopup.locator("#activeBtn.selected").waitFor();
  assert.equal(await sitePopup.locator("#toggleSite").count(), 0);
  assert.equal(await sitePopup.locator("#resumeSite").count(), 0);
  await sitePopup.locator("#pausedBtn").click();
  await sitePopup.locator("#pausedBtn.selected").waitFor();
  await sitePopup.getByText("Watching paused", { exact: true }).waitFor();
  assert.equal((await read())[0].code, undefined);

  // Verify background Atom feed works with Gmail closed and picks the 4th code.
  const prevReceived = (await read())[0]?.received ?? 0;
  await gmail.close();
  await worker.evaluate((minTime) => {
    const base = Math.max(Date.now() - 10, minTime + 40);
    const entries = ["111111", "222222", "333333", "044444"]
      .map(
        (code, i) =>
          `<entry><title>Your security code</title><summary>${code} is the security code you requested.</summary><issued>${new Date(base - (3 - i) * 10).toISOString()}</issued><author><email>notice@notify.example.test</email></author></entry>`,
      )
      .join("");
    globalThis.__feedMock = {
      "https://mail.google.com/mail/u/0/feed/atom": {
        status: 200,
        body: `<?xml version="1.0" encoding="UTF-8"?><feed version="0.3" xmlns="http://purl.org/atom/ns#"><title>Primary</title></feed>`,
      },
      "https://mail.google.com/mail/u/1/feed/atom": {
        status: 200,
        body: `<?xml version="1.0" encoding="UTF-8"?><feed version="0.3" xmlns="http://purl.org/atom/ns#"><title>Secondary</title>${entries}</feed>`,
      },
    };
  }, prevReceived);

  await sitePopup.locator("#activeBtn").click();
  await sitePopup.locator("#activeBtn.selected").waitFor();
  await sitePopup.close();

  await form.bringToFront();
  await form.reload();
  await chip.waitFor();
  const bgPopup = await page(root + "/src/popup/popup.html");
  await form.bringToFront();
  await bgPopup.reload();
  await bgPopup
    .getByText("Gmail connected in background (2 accounts)")
    .waitFor();
  assert.equal(await bgPopup.locator("#lamp.on").count(), 1);
  assert.equal(await bgPopup.locator("#open").isHidden(), true);
  await bgPopup
    .getByText(/notify\.example\.test · (?:just now|\d+s ago)/)
    .waitFor();
  await bgPopup.getByText(/Matching email detected/).waitFor();
  await bgPopup.close();

  await form.bringToFront();
  await chip.waitFor();
  assert.ok((await chip.boundingBox()).width > 120);
  await fill();
  await form.waitForFunction(
    () => document.querySelector("input").value === "044444",
  );
  await form.reload();
  await form.waitForTimeout(300);
  assert.equal(await chip.count(), 0);
  assert.equal((await read())[0].code, undefined);

  // Verify popup diagnostics for empty unread feed and Updates fallback.
  await worker.evaluate(() => {
    globalThis.__feedMock["https://mail.google.com/mail/u/1/feed/atom"] = {
      status: 200,
      body: `<?xml version="1.0" encoding="UTF-8"?><feed version="0.3" xmlns="http://purl.org/atom/ns#"><title>Secondary</title></feed>`,
    };
  });
  const emptyPopup = await page(root + "/src/popup/popup.html");
  await form.bringToFront();
  await emptyPopup.reload();
  await emptyPopup.getByText(/No unread emails in Gmail/).waitFor();
  await emptyPopup
    .getByText("Auto-matching codes from example.test", { exact: true })
    .waitFor();
  await emptyPopup.close();

  await worker.evaluate((minTime) => {
    const t = Math.max(Date.now(), minTime + 60);
    globalThis.__feedMock[
      "https://mail.google.com/mail/u/0/feed/atom/%5Esmartlabel_notification"
    ] = {
      status: 200,
      body: `<?xml version="1.0" encoding="UTF-8"?><feed version="0.3" xmlns="http://purl.org/atom/ns#"><title>Updates</title><entry><title>Verify</title><summary>Single-use code: 889900</summary><issued>${new Date(t).toISOString()}</issued><author><email>notice@notify.example.test</email></author></entry></feed>`,
    };
  }, prevReceived);
  await form.bringToFront();
  await form.reload();
  await fill();
  await form.waitForFunction(
    () => document.querySelector("input").value === "889900",
  );

  // 1. Session wipe / extension reload must never replay consumed code or store digits locally.
  await worker.evaluate(async () => {
    await chrome.storage.session.clear();
  });
  const savedMarks = await worker.evaluate(
    async () => (await chrome.storage.local.get("watermarks")).watermarks ?? [],
  );
  assert.ok(savedMarks.length >= 1);
  assert.equal(JSON.stringify(savedMarks).includes("889900"), false);
  await form.reload();
  await form.waitForTimeout(350);
  assert.equal(await chip.count(), 0);

  // 2. Pre-existing stale feed code stays hidden (outside 35s grace inside 1m window),
  // while a new code arriving after load auto-polls in.
  await worker.evaluate(() => {
    globalThis.__feedMock = {
      "https://mail.google.com/mail/u/0/feed/atom": {
        status: 200,
        body: `<?xml version="1.0" encoding="UTF-8"?><feed version="0.3" xmlns="http://purl.org/atom/ns#"><title>Primary</title><entry><title>Stale code</title><summary>Verification code 123999</summary><issued>${new Date(Date.now() - 45000).toISOString()}</issued><author><email>stale@stale.example.test</email></author></entry></feed>`,
      },
    };
  });
  await form.bringToFront();
  await form.reload();
  await form.waitForTimeout(450);
  assert.equal(await chip.count(), 0);
  const stalePopup = await page(root + "/src/popup/popup.html");
  await form.bringToFront();
  await stalePopup.reload();
  await stalePopup.getByText(/Older code hidden/).waitFor();
  await stalePopup.getByText(/stale\.example\.test · \d+s ago/).waitFor();
  await stalePopup.close();

  await form.bringToFront();
  await worker.evaluate(() => {
    globalThis.__feedMock["https://mail.google.com/mail/u/0/feed/atom"] = {
      status: 200,
      body: `<?xml version="1.0" encoding="UTF-8"?><feed version="0.3" xmlns="http://purl.org/atom/ns#"><title>Primary</title><entry><title>Stale code</title><summary>Verification code 123999</summary><issued>${new Date(Date.now() - 45000).toISOString()}</issued><author><email>stale@stale.example.test</email></author></entry><entry><title>Fresh code</title><summary>Verification code 778899</summary><issued>${new Date().toISOString()}</issued><author><email>stale@stale.example.test</email></author></entry></feed>`,
    };
  });
  await fill();
  await form.waitForFunction(
    () => document.querySelector("input").value === "778899",
  );

  // 3. Grouped Atom thread (modified > issued + 5s) blocks stale snippet.
  await worker.evaluate(() => {
    const now = Date.now();
    globalThis.__feedMock["https://mail.google.com/mail/u/0/feed/atom"] = {
      status: 200,
      body: `<?xml version="1.0" encoding="UTF-8"?><feed version="0.3" xmlns="http://purl.org/atom/ns#"><title>Primary</title><entry><title>Login alert</title><summary>Verification code 101010</summary><issued>${new Date(now - 20000).toISOString()}</issued><modified>${new Date(now - 2000).toISOString()}</modified><author><email>alerts@thread.example.test</email></author></entry></feed>`,
    };
  });
  await form.reload();
  await chip.waitFor();
  assert.ok(
    (await read()).some(
      (entry) =>
        entry.host === "thread.example.test" && entry.blocked && !entry.code,
    ),
  );
  const groupedRect = await chip.boundingBox();
  await form.mouse.click(
    groupedRect.x + 35,
    groupedRect.y + groupedRect.height / 2,
  );
  assert.equal(await form.locator("input").inputValue(), "");
  await form.keyboard.press("Escape");
  await chip.waitFor({ state: "detached" });

  // 4. Single-entry collapsed same-subject resend is blocked and never fills old code.
  await worker.evaluate(() => {
    globalThis.__feedMock["https://mail.google.com/mail/u/0/feed/atom"] = {
      status: 200,
      body: `<?xml version="1.0" encoding="UTF-8"?><feed version="0.3" xmlns="http://purl.org/atom/ns#"><title>Primary</title><entry><id>tag:gmail.google.com,2004:msg-1</id><title>One-time code</title><summary>Verification code 212121</summary><issued>${new Date(Date.now() - 8000).toISOString()}</issued><author><email>alerts@resend.example.test</email></author></entry></feed>`,
    };
  });
  await form.reload();
  await fill();
  await form.waitForFunction(
    () => document.querySelector("input").value === "212121",
  );
  await worker.evaluate(() => {
    globalThis.__feedMock["https://mail.google.com/mail/u/0/feed/atom"] = {
      status: 200,
      body: `<?xml version="1.0" encoding="UTF-8"?><feed version="0.3" xmlns="http://purl.org/atom/ns#"><title>Primary</title><entry><id>tag:gmail.google.com,2004:msg-2</id><title>One-time code</title><summary>Verification code 343434</summary><issued>${new Date(Date.now() - 1000).toISOString()}</issued><author><email>alerts@resend.example.test</email></author></entry></feed>`,
    };
  });
  await form.reload();
  await chip.waitFor();
  await form.waitForTimeout(350);
  assert.ok(
    (await read()).some(
      (entry) =>
        entry.host === "resend.example.test" && entry.blocked && !entry.code,
    ),
  );
  const resendRect = await chip.boundingBox();
  await form.mouse.click(
    resendRect.x + 35,
    resendRect.y + resendRect.height / 2,
  );
  assert.equal(await form.locator("input").inputValue(), "");
  await form.keyboard.press("Escape");
  await chip.waitFor({ state: "detached" });

  // 5. Open Gmail grouped row revokes same-minute feed entry until 4th message expands.
  let precise = Date.now() - 2000;
  if (precise % 60000 === 0) precise -= 1000;
  const minute = Math.floor(precise / 60000) * 60000;
  await worker.evaluate((timestamp) => {
    globalThis.__feedMock["https://mail.google.com/mail/u/0/feed/atom"] = {
      status: 200,
      body: `<?xml version="1.0" encoding="UTF-8"?><feed version="0.3" xmlns="http://purl.org/atom/ns#"><title>Primary</title><entry><title>Bank security code</title><summary>111111 is the security code you requested.</summary><issued>${new Date(timestamp).toISOString()}</issued><author><email>notice@bank.example.test</email></author></entry></feed>`,
    };
  }, precise);
  await form.reload();
  await chip.waitFor();

  const gmail2 = await page(mail);
  await gmail2.evaluate((rowMinute) => {
    const row = document.createElement("tr");
    row.className = "zA";
    row.innerHTML =
      '<td class="yW"><span email="alerts@bank.example.test"></span><span class="bx0">4</span></td>' +
      '<td><span class="bog">Bank security code</span><span class="y2">111111 is the security code you requested.</span></td>' +
      '<td class="xW"><span data-time="' +
      rowMinute +
      '"></span></td>';
    document.querySelector("tbody").prepend(row);
  }, minute);
  await form.bringToFront();
  for (let i = 0; i < 40; i++) {
    if (
      (await read()).some(
        (entry) =>
          entry.host === "bank.example.test" && entry.blocked && !entry.code,
      )
    )
      break;
    await form.waitForTimeout(100);
  }
  assert.ok(
    (await read()).some(
      (entry) =>
        entry.host === "bank.example.test" && entry.blocked && !entry.code,
    ),
  );
  const bankBlockedRect = await chip.boundingBox();
  await form.mouse.click(
    bankBlockedRect.x + 35,
    bankBlockedRect.y + bankBlockedRect.height / 2,
  );
  assert.equal(await form.locator("input").inputValue(), "");

  await form.evaluate(() => {
    window.__chipReplaced = false;
    const obs = new MutationObserver((changes) => {
      if (
        changes.some((c) => [...c.addedNodes].some((n) => n.tagName === "DIV"))
      ) {
        window.__chipReplaced = true;
        obs.disconnect();
      }
    });
    obs.observe(document.documentElement, { childList: true });
  });

  await gmail2.evaluate((msgMinute) => {
    const thread = document.createElement("section");
    thread.setAttribute("role", "main");
    thread.innerHTML =
      '<h2 class="hP">Bank security code</h2>' +
      ["111111", "222222", "333333", "044444"]
        .map(
          (code) =>
            '<div class="adn"><span class="gD" email="alerts@bank.example.test"></span><span class="g3" data-time="' +
            msgMinute +
            '"></span><div class="a3s">' +
            code +
            " is the security code you requested.</div></div>",
        )
        .join("");
    document.body.append(thread);
  }, minute);
  await form.bringToFront();
  await form.waitForFunction(() => window.__chipReplaced === true);
  await fill();
  await form.waitForFunction(
    () => document.querySelector("input").value === "044444",
  );
  await gmail2.close();

  // Verify action-required icon badge state and 2-step reconnect UI with gmail.com link.
  await worker.evaluate(() => {
    globalThis.__feedMock = {};
  });
  const reconnectPopup = await page(root + "/src/popup/popup.html");
  await form.bringToFront();
  await reconnectPopup.reload();
  await reconnectPopup.locator("#reconnectGuide").waitFor();
  await reconnectPopup.locator("#warnIcon").waitFor();
  await reconnectPopup.locator("#statusChip.is-warn.is-action").waitFor();
  await reconnectPopup
    .getByText("Action required · Reconnect Gmail", { exact: true })
    .waitFor();
  const gmailAnchor = reconnectPopup.locator("#gmailLink");
  assert.equal(await gmailAnchor.textContent(), "gmail.com ↗");
  assert.equal(
    await gmailAnchor.getAttribute("href"),
    "https://mail.google.com",
  );
  assert.equal(await reconnectPopup.locator("#open").isHidden(), true);

  await worker.evaluate(() => {
    globalThis.__feedMock = {
      "https://mail.google.com/mail/u/0/feed/atom": {
        status: 200,
        body: `<?xml version="1.0" encoding="UTF-8"?><feed version="0.3" xmlns="http://purl.org/atom/ns#"><title>Primary</title></feed>`,
      },
    };
  });
  await reconnectPopup.reload();
  await reconnectPopup
    .getByText("Gmail connected in background", { exact: true })
    .waitFor();
  assert.equal(await reconnectPopup.locator("#reconnectGuide").isHidden(), true);
  assert.equal(await reconnectPopup.locator("#lamp.on").count(), 1);
  await reconnectPopup.close();

  assert.deepEqual(errors, []);
  process.stdout.write(
    "Browser checks passed: all-HTTPS default injection, popup pause/resume, automatic sender matching, grouped preview reminder, fourth same-minute resend, closed-Gmail Atom feed, inbox updates, privacy, single and split fields, replay, dismissal and 1-minute window.\n",
  );
} finally {
  await context?.close();
  await rm(extension, { recursive: true, force: true });
}
