import { expect, test } from "vitest";
import {
  baseDomain,
  matchesTarget,
  sitePatterns,
  targetFor,
} from "../src/background/matching.js";
import { addMessages, consume, offer, prune } from "../src/background/vault.js";

const origin = "https://login.example.com";
const target = targetFor(origin + "/signin?x=1");
const host = "notifications.example.com";

test("targets valid HTTPS origins by default", () => {
  expect(target).toEqual({ origin, base: "example.com" });
  expect(targetFor("https://shop.example.com")).toEqual({
    origin: "https://shop.example.com",
    base: "example.com",
  });
  for (const invalid of [
    "https://mail.google.com/mail/u/0",
    "http://login.example.org",
    "https://login.example.com:9000",
    "edge://extensions",
    "file:///a",
    "https://co.uk",
    null,
  ]) {
    expect(targetFor(invalid)).toBeNull();
  }
});

test.each(["example.com", host, "mail.notify.example.com"])(
  "matches %s to the target base domain",
  (sender) => {
    expect(matchesTarget(target, sender)).toBe(true);
  },
);

test.each([
  "wrongexample.com",
  "example.com.evil.net",
  "example.co",
  "not-example.com",
  "",
  undefined,
])("rejects unrelated or invalid domain %s", (sender) => {
  expect(matchesTarget(target, sender)).toBe(false);
});

test("respects country-code and hosted tenant boundaries and builds wildcard patterns", () => {
  expect(baseDomain("login.example.co.uk")).toBe("example.co.uk");
  const hosted = targetFor("https://one.github.io/login");
  expect(matchesTarget(hosted, "two.github.io")).toBe(false);
  expect(matchesTarget(hosted, "mail.one.github.io")).toBe(true);
  expect(sitePatterns("example.com")).toEqual([
    "https://example.com/*",
    "https://*.example.com/*",
  ]);
});

test("new ambiguous sender blocks stale clicks and pausing clears active codes", () => {
  const now = Date.now();
  const settings = { enabled: true };
  const entries = [];
  const item = { host, code: "000000", received: now };
  addMessages(entries, [item], settings, now);
  const { id } = offer(entries, target);
  addMessages(
    entries,
    [{ ...item, host: "alerts.example.com" }],
    settings,
    now,
  );
  expect(offer(entries, target)).toBeNull();
  expect(consume(entries, target, id, now)).toBeNull();
  expect(
    prune(entries, { enabled: false }, now).every(
      (entry) => !entry.code,
    ),
  ).toBe(true);
});
