import { expect, test } from "vitest";
import { collectMessages } from "../src/lib/gmail.js";
import { addMessages, consume, offer, prune } from "../src/background/vault.js";

const now = Date.UTC(2026, 11, 12, 12, 45);
const time = now - 60000;
const host = "notify.example.test";
const pair = { base: "example.test", origin: "https://login.example.test" };
const settings = { enabled: true };
const codes = ["111111", "222222", "333333", "044444"];
const scan = () => collectMessages(document, [host], 5, now);
function body(code, received = time) {
  return `<div class="adn"><span class="gD" email="alerts@${host}"></span>
  <span class="g3" title="${new Date(received).toISOString()}"></span>
  ${code ? `<div class="a3s">${code} is the security code you requested.<blockquote>Security code: 111111</blockquote></div>` : ""}</div>`;
}
function preview(count) {
  return `<table><tr class="zA"><td class="yW"><span email="alerts@${host}"></span><span class="bx0">${count}</span></td>
  <td><span class="bog">Your security code</span><span class="y2">111111 is the security code you requested.</span></td>
  <td class="xW"><span data-time="${time}"></span></td></tr></table>`;
}

test("four messages in one minute select the fourth, even with a stale inbox row and quoted history", () => {
  document.body.innerHTML =
    preview(4) +
    '<div role="main"><h2 class="hP">Security code</h2>' +
    codes.map((code) => body(code)).join("") +
    "</div>";
  expect(scan()).toEqual([
    { host, received: time, position: 4, code: codes[3] },
  ]);
  const all = codes.map((code, i) => ({
    host,
    received: time,
    position: i + 1,
    code,
  }));
  for (const items of [scan(), all, all.slice().reverse()]) {
    const entries = [];
    addMessages(entries, items, settings, now);
    expect(consume(entries, pair, offer(entries, pair).id, now)).toBe(codes[3]);
    addMessages(entries, scan(), settings, now);
    expect(offer(entries, pair)).toBeNull();
  }
});

test("collapsed Gmail headers count once even when a message has nested wrappers", () => {
  const entries = [];
  document.body.innerHTML = preview(4);
  addMessages(entries, scan(), settings, now);
  document.body.innerHTML =
    '<main role="main"><h2 class="hP">Your security code</h2>' +
    '<div class="kv"></div><div class="kv"></div><div data-legacy-message-id="third"><div class="kv"></div></div>' +
    '<div data-legacy-message-id="last">' +
    body(codes[3]) +
    "</div></main>";
  addMessages(entries, scan(), settings, now);
  expect(entries[0]).toMatchObject({ position: 4, code: codes[3] });
});

test("a last header with no metadata blocks the earlier expanded message", () => {
  document.body.innerHTML = body(codes[0]) + '<div class="kv"></div>';
  expect(scan()).toEqual([
    { host, received: time, position: 2, blocked: true },
  ]);
});

test("a new reply replaces a used code in the same minute without replaying old mail", () => {
  const entries = [];
  document.body.innerHTML = '<div role="main"></div>';
  for (const code of codes) {
    document
      .querySelector('[role="main"]')
      .insertAdjacentHTML("beforeend", body(code));
    addMessages(entries, scan(), settings, now);
    expect(consume(entries, pair, offer(entries, pair).id, now)).toBe(code);
    addMessages(entries, scan(), settings, now);
    expect(offer(entries, pair)).toBeNull();
  }
});

test("the actual timestamp takes precedence over document order", () => {
  document.body.innerHTML = body(codes[3], now - 1000) + body(codes[0], time);
  const entries = [];
  addMessages(entries, scan(), settings, now);
  expect(entries[0].code).toBe(codes[3]);
});

test("a grouped inbox preview revokes a stale offer until the last message expands", () => {
  const entries = [];
  document.body.innerHTML = body(codes[0]);
  addMessages(entries, scan(), settings, now);
  const old = offer(entries, pair).id;
  document.body.innerHTML = preview(4);
  expect(scan()[0]).not.toHaveProperty("code");
  addMessages(entries, scan(), settings, now);
  expect(consume(entries, pair, old, now)).toBeNull();
  document.body.innerHTML =
    '<main role="main"><h2 class="hP">Your security code</h2>' +
    codes
      .slice(0, 3)
      .map((c) => body(c))
      .join("") +
    body(null) +
    "</main>";
  const restored = prune(entries, settings, now);
  addMessages(restored, scan(), settings, now);
  expect(offer(restored, pair)).toBeNull();
  document.querySelector(".adn:last-child").outerHTML = body(codes[3]);
  addMessages(restored, scan(), settings, now);
  expect(restored[0].code).toBe(codes[3]);
});

test("an unparseable latest message never falls back to a prior code", () => {
  document.body.innerHTML =
    '<main role="main"><h2 class="hP">Your security code</h2>' +
    body(codes[0]) +
    body("unavailable") +
    "</main>";
  const entries = [];
  addMessages(entries, scan(), settings, now);
  expect(offer(entries, pair)).toBeNull();
});
