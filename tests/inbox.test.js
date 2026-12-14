import { expect, test, describe } from "vitest";
import { readMessage, gmailTime } from "../src/lib/gmail.js";
import { extractOtp } from "../src/lib/otp-extractor.js";

const now = Date.UTC(2026, 11, 12, 12, 45);
const host = "notify.example.test";
const expected = { code: "000123", host, received: now - 60000 };
function row() {
  document.body.innerHTML = `<table><tr class="zA"><td class="yW"><span email="account@notify.example.test"></span></td>
    <td><span class="bog">Your verification code is 000123</span></td>
    <td class="xW"><span data-time="${expected.received}"></span></td></tr></table>`;
  return document.querySelector("tr");
}
describe("Gmail parsing", () => {
  test("reads a subject without a snippet and forwards minimal data", () => {
    expect(readMessage(row(), [host], 5, now)).toEqual(expected);
  });
  test("supports an open message with a timestamp and a grouped code", () => {
    document.body.innerHTML = `<div role="main"><h2 class="hP">Sign-in code</h2><div class="adn">
      <span class="gD" email="mail@notify.example.test"></span><span class="g3" title="2026-12-12T12:44:00Z"></span>
      <div class="a3s">Your sign-in code is 000 123.</div></div></div>`;
    expect(readMessage(document.querySelector(".a3s"), [host], 5, now)).toEqual(
      expected,
    );
  });
  test("interprets Gmail English timestamps with nonbreaking spaces", () => {
    const stamp = document.createElement("span");
    stamp.title = "Sat, Dec 12, 2026, 12:44\u202fPM (1 minute ago)";
    expect(gmailTime(stamp)).toBe(new Date(2026, 11, 12, 12, 44).getTime());
  });
  test("does not use the current time as a fallback", () => {
    const el = row();
    el.querySelector(".xW").remove();
    expect(readMessage(el, [host], 5, now)).toBeNull();
  });
  test("supports wildcard sender rule and minute-truncated DOM slack for 1-minute window", () => {
    expect(readMessage(row(), ["*"], 1, now)).toEqual(expected);
    // expected.received is 12:44:00 (:00); with 1m window + 59s slack, readable at 12:45:20 and expired at 12:45:59
    expect(readMessage(row(), [host], 1, now + 20000)).toEqual(expected);
    expect(readMessage(row(), [host], 1, now + 59000)).toBeNull();
  });
  test("skips multi-sender threads, expired, unpaired and mismatched senders", () => {
    const el = row();
    expect(readMessage(el, [host], 1, now + 60000)).toBeNull();
    expect(readMessage(el, [], 5, now)).toBeNull();
    expect(readMessage(el, ["example.test"], 5, now)).toBeNull();
    el.querySelector(".yW").append(el.querySelector("[email]").cloneNode());
    el.querySelector("[email]").setAttribute(
      "email",
      "different@notify.example.test",
    );
    expect(readMessage(el, [host], 5, now)).toBeNull();
  });
  test("accepts a repeated sender and a code before the security phrase", () => {
    const el = row();
    el.querySelector(".yW").append(el.querySelector("[email]").cloneNode());
    el.querySelector(".bog").textContent =
      "Here's the security code you requested";
    const preview = document.createElement("span");
    preview.className = "y2";
    preview.textContent =
      "Log in to Online Banking · Hello, 000123 is the security code you requested.";
    el.querySelector(".bog").after(preview);
    expect(readMessage(el, [host], 5, now)).toEqual(expected);
  });
});

describe("extraction edge cases", () => {
  const extract = (bodyText) =>
    extractOtp({ bodyText, receivedAt: expected.received }, 300000, now);
  test("anchors expiry to receipt and keeps leading zeros", () => {
    const result = extract("Verification code: 000-123");
    expect(result.code).toBe("000123");
    expect(Date.parse(result.expiresAt)).toBe(expected.received + 300000);
  });
  test.each([
    "Your verification code is 123456 or 987654",
    "Your discount code is 888888",
    "Your security code is 555-123-4567",
    "Your verification code is https://example.test/888888",
    "Your postal code is 12345",
    "Here is your invoice 000000",
    "Your code is 123456789",
  ])("rejects %s", (text) => expect(extract(text)).toBeNull());
});
