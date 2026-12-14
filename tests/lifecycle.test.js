import { describe, expect, test } from "vitest";
import { addMessages, consume, offer, prune } from "../src/background/vault.js";
import {
  CODE_WINDOW_MS,
  domain,
  formatAge,
  isFreshForField,
  PRE_FIELD_GRACE_MS,
  shortHash,
  site,
} from "../src/lib/messages.js";

const now = Date.UTC(2026, 11, 12, 12, 45);
const target = { origin: "https://login.example.test", base: "example.test" };
const host = "send.example.test";
const second = { origin: "https://login.other.test", base: "other.test" };
const secondHost = "send.other.test";
const settings = { enabled: true };
const item = { host, received: now - 30000, code: "003215", feed: true };
function pending() {
  const entries = [];
  addMessages(entries, [item], settings, now);
  return entries;
}

describe("code lifecycle", () => {
  test("never discloses digits to offer requests or unrelated sites", () => {
    const entries = pending();
    expect(offer(entries, target)).toEqual({
      host,
      length: 6,
      id: entries[0].id,
      received: item.received,
      expires: item.received + CODE_WINDOW_MS,
      feed: true,
    });
    expect(offer(entries, second)).toBeNull();
    expect(offer(entries, null)).toBeNull();
    expect(consume(entries, second, entries[0].id, now)).toBeNull();
    expect(entries[0].code).toBe(item.code);
  });

  test("uses one code once across worker restarts, without retaining digits", () => {
    const entries = pending();
    const { id } = entries[0];
    expect(consume(entries, target, id, now)).toBe(item.code);
    expect(consume(entries, target, id, now)).toBeNull();
    const restarted = JSON.parse(JSON.stringify(entries));
    addMessages(
      restarted,
      [item, { ...item, received: item.received - 100 }],
      settings,
      now,
    );
    expect(restarted).toEqual([{ host, received: item.received, feed: true }]);
    expect(prune(restarted, settings, item.received + 600000)).toEqual([]);
  });

  test("newer code supersedes an old prompt without disturbing another sender", () => {
    const entries = pending();
    const old = entries[0].id;
    addMessages(
      entries,
      [
        { ...item, received: now, code: "001999" },
        { ...item, host: secondHost },
        item,
      ],
      settings,
      now,
    );
    expect(consume(entries, target, old, now)).toBeNull();
    expect(consume(entries, target, offer(entries, target).id, now)).toBe(
      "001999",
    );
    expect(offer(entries, second)).not.toBeNull();
    expect(
      offer(prune(entries, settings, item.received + CODE_WINDOW_MS), second),
    ).toBeNull();
  });

  test("expiry is enforced on claim even if the alarm is delayed, and minute-truncated DOM gets 59s slack", () => {
    const entries = pending();
    expect(
      consume(entries, target, entries[0].id, item.received + CODE_WINDOW_MS),
    ).toBeNull();

    const domEntries = [];
    const domMinute = Date.UTC(2026, 11, 12, 12, 44, 0);
    addMessages(
      domEntries,
      [{ host, received: domMinute, position: 1, code: "112233" }],
      settings,
      domMinute + 20000,
    );
    const domOffer = offer(domEntries, target);
    expect(domOffer.expires).toBe(domMinute + CODE_WINDOW_MS + 59000);
    expect(
      consume(domEntries, target, domOffer.id, domMinute + 80000),
    ).toBe("112233");
  });

  test("pausing invalidates outstanding codes and prevents replay", () => {
    const entries = prune(pending(), { enabled: false }, now + 5000);
    expect(entries[0].code).toBeUndefined();
    addMessages(entries, [item], settings, now + 6000);
    expect(offer(entries, target)).toBeNull();
  });

  test("malformed, unpaired, future and expired messages are ignored", () => {
    const entries = [];
    addMessages(
      entries,
      [
        null,
        {},
        ...[
          { code: 123456 },
          { code: "0x81919" },
          { code: "123456789" },
          { host: "test" },
          { received: now + 1 },
          { received: now - CODE_WINDOW_MS },
        ].map((bad) => ({ ...item, ...bad })),
      ],
      settings,
      now,
    );
    addMessages(entries, [item], { enabled: false }, now);
    expect(entries).toEqual([]);
  });

  test("enforces pre-field freshness, formats age, and hashes irreversibly", () => {
    const fieldAt = Date.UTC(2026, 11, 12, 12, 45, 20);
    const prevMinute = Date.UTC(2026, 11, 12, 12, 44, 0);
    expect(isFreshForField(fieldAt - PRE_FIELD_GRACE_MS, fieldAt, true)).toBe(
      true,
    );
    expect(
      isFreshForField(fieldAt - PRE_FIELD_GRACE_MS - 1, fieldAt, true),
    ).toBe(false);
    expect(isFreshForField(prevMinute, fieldAt, false)).toBe(true);
    expect(isFreshForField(prevMinute, fieldAt, true)).toBe(false);
    expect(isFreshForField(prevMinute - 60000, fieldAt, false)).toBe(false);
    expect(isFreshForField(prevMinute - 120000, null, true)).toBe(true);

    expect(formatAge(now, now + 4999)).toBe("just now");
    expect(formatAge(now, now + 9000)).toBe("9s ago");
    expect(formatAge(now, now + 125000)).toBe("2m ago");
    expect(formatAge(NaN, now)).toBe("");

    const h1 = shortHash("tag:gmail.google.com,2004:msg-1");
    const h2 = shortHash("tag:gmail.google.com,2004:msg-2");
    expect(h1).toMatch(/^[0-9a-f]{16}$/);
    expect(h1).toBe(shortHash("tag:gmail.google.com,2004:msg-1"));
    expect(h1).not.toBe(h2);
    expect(shortHash("")).toBeNull();
  });
});

describe("pairing", () => {
  test.each([
    "http://login.example.test",
    "https://login.example.test:9000",
    "edge://extensions",
    "file:///a",
    "https://mail.google.com/mail/u/0",
    null,
  ])("cannot target %s", (url) => expect(site(url)).toBeNull());
  test("normalizes full URLs without guessing a registrable domain", () => {
    expect(site("https://LOGIN.example.test/signin?x=1")).toBe(target.origin);
    expect(domain("  SEND.example.test  ")).toBe(host);
  });
  test.each([
    "*",
    "*.example.test",
    "person@example.test",
    "https://example.test",
    "a..test",
    "-a.test",
    "example.test:8080",
    "example.test/",
  ])("rejects invalid sender %s", (senderHost) =>
    expect(domain(senderHost)).toBeNull(),
  );
});
