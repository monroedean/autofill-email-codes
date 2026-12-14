import assert from "node:assert/strict";
import path from "node:path";
import { chromium } from "playwright-core";
import { cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";

// Opt-in live Gmail integration harness using an isolated Edge profile
// (.live-test-profile) separate from the user's daily Edge profile.
const extension = await mkdtemp(path.join(tmpdir(), "otp-live-"));
await cp("dist", extension, { recursive: true });

const verifyUrl = "https://signin.gmail.com/verify";
const mailUrl = "https://mail.google.com/mail/u/0/#inbox";
const edgePath =
  process.env.CHROMIUM_PATH ||
  path.join(
    process.env["ProgramFiles(x86)"] || "C:\\Program Files (x86)",
    "Microsoft",
    "Edge",
    "Application",
    "msedge.exe",
  );

async function sendSelfEmail(page, to, subject, body) {
  const compose = page.locator('div[gh="cm"], [role="button"][gh="cm"]').first();
  await compose.waitFor({ timeout: 15000 });
  await compose.click();

  const toInput = page
    .locator(
      'input[aria-label*="To" i], input[peoplekit-id], textarea[name="to"]',
    )
    .first();
  await toInput.waitFor({ timeout: 10000 });
  await toInput.fill(to);
  await toInput.press("Enter");

  const subjectInput = page.locator('input[name="subjectbox"]').first();
  await subjectInput.waitFor({ timeout: 10000 });
  await subjectInput.fill(subject);

  const bodyBox = page
    .locator('div[aria-label="Message Body"][contenteditable="true"]')
    .first();
  await bodyBox.waitFor({ timeout: 10000 });
  await bodyBox.click();
  await bodyBox.fill(body);

  const sendButton = page
    .locator('[role="button"][aria-label*="Send" i][data-tooltip*="Send" i]')
    .first();
  await sendButton.click();
  await markRowUnread(page, subject);
}

async function markRowUnread(page, subject) {
  const row = page.locator("tr.zA", { hasText: subject }).first();
  await row.waitFor({ timeout: 20000 });
  const isUnread = await row.evaluate((el) => el.classList.contains("zE"));
  if (isUnread) return;
  const checkbox = row.locator('[role="checkbox"]').first();
  await checkbox.click();
  const markUnread = page.locator('[aria-label="Mark as unread"]').first();
  if (await markUnread.isVisible().catch(() => false)) {
    await markUnread.click();
  } else {
    await page.keyboard.press("Shift+U");
  }
  await page
    .locator("tr.zA.zE", { hasText: subject })
    .first()
    .waitFor({ timeout: 10000 });
  if ((await checkbox.getAttribute("aria-checked")) === "true") {
    await checkbox.click();
  }
}

let context;
try {
  context = await chromium.launchPersistentContext(
    path.resolve(".live-test-profile"),
    {
      headless: false,
      executablePath: edgePath,
      args: [
        "--disable-extensions-except=" + extension,
        "--load-extension=" + extension,
      ],
    },
  );
  context.setDefaultTimeout(20000);

  await context.route("https://signin.gmail.com/*", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: '<!doctype html><body><label for="challenge" style="position:absolute;margin:100px;z-index:2;width:165px;height:39px">Six-digit code</label><input id="challenge" style="margin:100px;height:36px"></body>',
    }),
  );

  const worker =
    context.serviceWorkers()[0] ??
    (await context.waitForEvent("serviceworker"));

  let gmail = await context.newPage();
  await gmail.goto(mailUrl);
  await gmail.waitForLoadState("domcontentloaded");

  if (!gmail.url().startsWith("https://mail.google.com/")) {
    process.stdout.write(
      "Sign in to your disposable test Gmail account in the opened Edge window (waiting up to 3 minutes)...\n",
    );
  }
  await gmail.waitForFunction(
    () =>
      location.origin === "https://mail.google.com" &&
      /[^\s]+@[^\s]+/.test(document.title),
    null,
    { timeout: 180000 },
  );

  const title = await gmail.title();
  const address = title.match(/([^\s<>]+@[^\s<>]+)\s*-\s*Gmail/i)?.[1];
  assert.ok(address, "Could not detect signed-in Gmail address from tab title");

  const probe = await worker.evaluate(async () => {
    const res = await fetch("https://mail.google.com/mail/u/0/feed/atom", {
      credentials: "include",
      cache: "no-store",
      redirect: "error",
    });
    const text = await res.text();
    const entryCount = (text.match(/<entry>/g) || []).length;
    return { status: res.status, entryCount };
  });
  process.stdout.write(
    `Atom feed probe: HTTP ${probe.status}, entries=${probe.entryCount}\n`,
  );
  assert.equal(probe.status, 200);

  // Scenario 1: Single fresh code with Gmail closed + reload replay prevention
  const runTag = Date.now().toString(36);
  await sendSelfEmail(
    gmail,
    address,
    `OTP live single ${runTag}`,
    "Your verification code is 482913.",
  );
  await gmail.close();

  const form = await context.newPage();
  await form.goto(verifyUrl);
  const chip = form.locator("html > div");
  await chip.waitFor({ timeout: 30000 });
  const rect1 = await chip.boundingBox();
  await form.mouse.click(rect1.x + 35, rect1.y + rect1.height / 2);
  await form.waitForFunction(
    () => document.querySelector("input").value === "482913",
  );

  await worker.evaluate(async () => chrome.storage.session.clear());
  await form.reload();
  await form.waitForTimeout(4500);
  assert.equal(await chip.count(), 0);

  // Scenario 2: 2-code grouped thread (U.S. Bank resend scenario)
  const threadSubject = `Here is the security code you requested ${runTag}`;
  gmail = await context.newPage();
  await gmail.goto(mailUrl);
  await sendSelfEmail(
    gmail,
    address,
    threadSubject,
    "112233 is the security code you requested.",
  );
  await gmail.waitForTimeout(10000);
  await sendSelfEmail(
    gmail,
    address,
    threadSubject,
    "445566 is the security code you requested.",
  );
  await gmail.close();

  await form.reload();
  await form.waitForTimeout(6000);
  const sessionEntries = await worker.evaluate(
    async () => (await chrome.storage.session.get("entries")).entries ?? [],
  );
  assert.equal(
    sessionEntries.some((entry) => entry.code === "112233"),
    false,
  );
  if ((await chip.count()) > 0) {
    const blockedRect = await chip.boundingBox();
    await form.mouse.click(
      blockedRect.x + 35,
      blockedRect.y + blockedRect.height / 2,
    );
    assert.equal(await form.locator("input").inputValue(), "");
  }

  await form.evaluate(() => {
    window.__chipReady = false;
    const obs = new MutationObserver((changes) => {
      if (
        changes.some((c) => [...c.addedNodes].some((n) => n.tagName === "DIV"))
      ) {
        window.__chipReady = true;
        obs.disconnect();
      }
    });
    obs.observe(document.documentElement, { childList: true });
  });

  gmail = await context.newPage();
  await gmail.goto(mailUrl);
  const row = gmail.locator("tr.zA", { hasText: threadSubject }).first();
  await row.waitFor({ timeout: 20000 });
  await row.click();
  await gmail.locator(".adn").nth(1).waitFor({ timeout: 15000 });

  await form.bringToFront();
  await form.waitForFunction(() => window.__chipReady === true, null, {
    timeout: 15000,
  });
  await chip.waitFor({ timeout: 15000 });
  const rect2 = await chip.boundingBox();
  await form.mouse.click(rect2.x + 35, rect2.y + rect2.height / 2);
  await form.waitForFunction(
    () => document.querySelector("input").value === "445566",
  );
  process.stdout.write("Live Gmail Edge harness passed all scenarios.\n");
} finally {
  await context?.close();
  await rm(extension, { recursive: true, force: true });
}
