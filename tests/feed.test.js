import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  checkFeed,
  feedInfo,
  feedStatus,
  parseFeed,
  resetFeed,
} from "../src/background/gmail-feed.js";
import {
  addMessages,
  consume,
  extractWatermarks,
  mergeEntries,
  offer,
} from "../src/background/vault.js";
import { CODE_WINDOW_MS, shortHash } from "../src/lib/messages.js";

const now = Date.UTC(2026, 11, 12, 12, 45, 0);
const pair = { origin: "https://onlinebanking.example.test", base: "example.test" };
const host = "notifications.example.test";
const settings = { enabled: true };
const defaultSubjectHash = shortHash("here's the security code you requested");

function atom(entries, title = "Gmail - Inbox") {
  return `<?xml version="1.0" encoding="UTF-8"?>
<feed version="0.3" xmlns="http://purl.org/atom/ns#">
  <title>${title}</title>
  ${entries.join("\n")}
</feed>`;
}

function entry({
  id = "",
  linkHref = "",
  title = "Here's the security code you requested",
  summary = "Log in to Online Banking · Hello, 123456 is the security code you requested.",
  issued = new Date(now - 20000).toISOString(),
  modified = "",
  email = `alerts@${host}`,
  extraAuthor = "",
} = {}) {
  return `<entry>
    <title>${title}</title>
    <summary>${summary}</summary>
    ${id ? `<id>${id}</id>` : ""}
    ${linkHref ? `<link rel="alternate" href="${linkHref}"/>` : ""}
    ${issued ? `<issued>${issued}</issued>` : ""}
    ${modified ? `<modified>${modified}</modified>` : ""}
    <author><name>Bank</name><email>${email}</email>${extraAuthor}</author>
  </entry>`;
}

describe("parseFeed", () => {
  test("parses U.S. Bank style Atom entry and picks the newest of 4 same-minute codes in either XML order", () => {
    const base = now - 50000;
    const list = ["111111", "222222", "333333", "044444"].map((code, i) =>
      entry({
        summary: `Log in to Online Banking · Hello, ${code} is the security code you requested.`,
        issued: new Date(base + i * 10000).toISOString(),
      }),
    );
    for (const ordered of [list, list.slice().reverse()]) {
      expect(parseFeed(atom(ordered), settings, pair, now)).toEqual([
        {
          host,
          received: base + 30000,
          feed: true,
          code: "044444",
          subjectHash: defaultSubjectHash,
          feedCount: 4,
        },
      ]);
    }
  });

  test("blocks same-second different codes and accepts identical same-second duplicates", () => {
    const t = new Date(now - 10000).toISOString();
    expect(
      parseFeed(
        atom([
          entry({ summary: "Verification code 111111", issued: t }),
          entry({ summary: "Verification code 222222", issued: t }),
        ]),
        settings,
        pair,
        now,
      ),
    ).toEqual([
      {
        host,
        received: now - 10000,
        feed: true,
        blocked: true,
        subjectHash: defaultSubjectHash,
        feedCount: 2,
      },
    ]);

    expect(
      parseFeed(
        atom([
          entry({ summary: "Verification code 111111", issued: t }),
          entry({ summary: "Verification code 111111", issued: t }),
        ]),
        settings,
        pair,
        now,
      ),
    ).toEqual([
      {
        host,
        received: now - 10000,
        feed: true,
        code: "111111",
        subjectHash: defaultSubjectHash,
      },
    ]);
  });

  test("newer truncated OTP blocks older OTP, while newer non-OTP does not block older OTP", () => {
    const oldTime = new Date(now - 30000).toISOString();
    const newTime = new Date(now - 10000).toISOString();
    expect(
      parseFeed(
        atom([
          entry({ summary: "Verification code 111111", issued: oldTime }),
          entry({ summary: "Your verification code is...", issued: newTime }),
        ]),
        settings,
        pair,
        now,
      ),
    ).toEqual([
      {
        host,
        received: now - 10000,
        feed: true,
        blocked: true,
        subjectHash: defaultSubjectHash,
        feedCount: 2,
      },
    ]);

    expect(
      parseFeed(
        atom([
          entry({ summary: "Verification code 111111", issued: oldTime }),
          entry({
            title: "Monthly statement ready",
            summary: "Your account statement for November is available.",
            issued: newTime,
          }),
        ]),
        settings,
        pair,
        now,
      ),
    ).toEqual([
      {
        host,
        received: now - 30000,
        feed: true,
        code: "111111",
        subjectHash: defaultSubjectHash,
      },
    ]);
  });

  test("treats old <issued> with recent <modified> as a grouped thread", () => {
    const meta = { title: "", entries: 0, checks: new Set() };
    const result = parseFeed(
      atom([
        entry({
          summary: "111111 is your verification code",
          issued: new Date(now - 600000).toISOString(),
          modified: new Date(now - 10000).toISOString(),
        }),
      ]),
      settings,
      pair,
      now,
      meta,
    );
    expect(result).toEqual([
      {
        host,
        received: now - 10000,
        feed: true,
        blocked: true,
        subjectHash: defaultSubjectHash,
      },
    ]);
    expect(meta.checks.has("thread")).toBe(true);
  });

  test("blocks grouped thread when modified > issued + 5s inside active window, while allowing small 2s delivery lag", () => {
    const meta = { title: "", entries: 0, checks: new Set() };
    const grouped = parseFeed(
      atom([
        entry({
          summary: "111111 is your verification code",
          issued: new Date(now - 25000).toISOString(),
          modified: new Date(now - 5000).toISOString(),
        }),
      ]),
      settings,
      pair,
      now,
      meta,
    );
    expect(grouped).toEqual([
      {
        host,
        received: now - 5000,
        feed: true,
        blocked: true,
        subjectHash: defaultSubjectHash,
      },
    ]);
    expect(meta.checks.has("thread")).toBe(true);

    const single = parseFeed(
      atom([
        entry({
          summary: "111111 is your verification code",
          issued: new Date(now - 12000).toISOString(),
          modified: new Date(now - 10000).toISOString(),
        }),
      ]),
      settings,
      pair,
      now,
    );
    expect(single).toEqual([
      {
        host,
        received: now - 12000,
        feed: true,
        code: "111111",
        subjectHash: defaultSubjectHash,
      },
    ]);
  });

  test("captures entryHash from <id> or <link message_id=> and normalizes Re:/Fwd: prefixes", () => {
    const fromId = parseFeed(
      atom([
        entry({
          id: "tag:gmail.google.com,2004:msg-123",
          title: "Re: Here's the security code you requested",
        }),
      ]),
      settings,
      pair,
      now,
    );
    expect(fromId[0].entryHash).toBe(
      shortHash("tag:gmail.google.com,2004:msg-123"),
    );
    expect(fromId[0].subjectHash).toBe(defaultSubjectHash);

    const fromLink = parseFeed(
      atom([
        entry({
          linkHref:
            "https://mail.google.com/mail?account_id=u@g.com&amp;message_id=1999abc&amp;view=conv",
        }),
      ]),
      settings,
      pair,
      now,
    );
    expect(fromLink[0].entryHash).toBe(shortHash("1999abc"));
  });

  test("rejects multi-author, unapproved, expired, future, and non-feed payloads", () => {
    const t = new Date(now - 10000).toISOString();
    expect(
      parseFeed(
        atom([
          entry({ extraAuthor: "</author><author><email>other@example.test</email>" }),
          entry({ extraAuthor: `<email>second@${host}</email>` }),
          entry({ email: "alert@unrelated.test", issued: t }),
          entry({ issued: new Date(now - CODE_WINDOW_MS).toISOString() }),
          entry({ issued: new Date(now + 1000).toISOString() }),
        ]),
        settings,
        pair,
        now,
      ),
    ).toEqual([]);

    expect(parseFeed(atom([entry()]), settings, null, now)).toEqual([]);
    expect(() => parseFeed("<html><body>Sign in</body></html>", settings, pair, now)).toThrow();
    expect(() =>
      parseFeed('<!DOCTYPE feed><feed></feed>', settings, pair, now),
    ).toThrow();
    expect(() =>
      parseFeed('<!ENTITY x "y"><feed></feed>', settings, pair, now),
    ).toThrow();
    expect(() =>
      parseFeed("<feed>" + "<a>".repeat(25) + "</a>".repeat(25) + "</feed>", settings, pair, now),
    ).toThrow();
    expect(() => parseFeed("x".repeat(512 * 1024 + 1), settings, pair, now)).toThrow();
  });
});

describe("checkFeed", () => {
  beforeEach(() => {
    resetFeed();
    vi.useFakeTimers();
    vi.setSystemTime(now);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  test("fetches with strict privacy options, handles backoff, force bypass, and resetFeed", async () => {
    let mode = "ok";
    const fetchMock = vi.fn(async (target) => {
      if (target !== "https://mail.google.com/mail/u/0/feed/atom") {
        return new Response("", { status: 401 });
      }
      if (mode === "401") return new Response("", { status: 401 });
      if (mode === "429") return new Response("", { status: 429 });
      return new Response(
        atom([entry({ issued: new Date(Date.now() - 20000).toISOString() })]),
        { status: 200 },
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    const items = await checkFeed(settings, pair);
    expect(items).toEqual([
      {
        host,
        received: now - 20000,
        feed: true,
        code: "123456",
        subjectHash: defaultSubjectHash,
      },
    ]);
    expect(feedStatus()).toBe("available");
    expect(feedInfo().accounts).toBe(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      "https://mail.google.com/mail/u/0/feed/atom",
      expect.objectContaining({
        credentials: "include",
        cache: "no-store",
        redirect: "error",
        referrerPolicy: "no-referrer",
      }),
    );

    mode = "401";
    expect(await checkFeed(settings, pair)).toEqual([]);
    expect(feedStatus()).toBe("unavailable");
    expect(fetchMock).toHaveBeenCalledTimes(3);

    // 15s backoff suppresses non-forced probe
    expect(await checkFeed(settings, null)).toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(3);

    // force = true bypasses backoff and runs discovery probe
    mode = "ok";
    expect(await checkFeed(settings, null, true)).toEqual([]);
    expect(feedStatus()).toBe("available");
    expect(fetchMock).toHaveBeenCalledTimes(5);

    // 429 triggers 60s backoff
    mode = "429";
    expect(await checkFeed(settings, pair)).toEqual([]);
    expect(feedStatus()).toBe("unavailable");
    expect(fetchMock).toHaveBeenCalledTimes(6);
    vi.advanceTimersByTime(30000);
    expect(await checkFeed(settings, pair)).toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(6);
    vi.advanceTimersByTime(30000);
    mode = "ok";
    expect(await checkFeed(settings, pair)).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(8);

    resetFeed();
    expect(feedStatus()).toBe("unknown");
    expect(feedInfo()).toEqual({
      status: "unknown",
      accounts: 0,
      unread: 0,
      check: null,
      clockNow: 0,
    });

    // Disabled settings skips fetch completely
    expect(await checkFeed({ ...settings, enabled: false }, pair)).toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(8);
  });

  test("discovers multiple Gmail accounts u/1 and stops on 401 or duplicate feed title", async () => {
    const fetchMock = vi.fn(async (target) => {
      if (target === "https://mail.google.com/mail/u/0/feed/atom") {
        return new Response(atom([], "Gmail - Inbox for primary@example.test"), {
          status: 200,
        });
      }
      if (target === "https://mail.google.com/mail/u/1/feed/atom") {
        return new Response(
          atom([entry()], "Gmail - Inbox for second@example.test"),
          { status: 200 },
        );
      }
      if (target === "https://mail.google.com/mail/u/2/feed/atom") {
        return new Response(
          atom([], "Gmail - Inbox for primary@example.test"),
          { status: 200 },
        );
      }
      return new Response("", { status: 401 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const items = await checkFeed(settings, pair);
    expect(items).toEqual([
      {
        host,
        received: now - 20000,
        feed: true,
        code: "123456",
        subjectHash: defaultSubjectHash,
      },
    ]);
    expect(feedInfo()).toMatchObject({
      status: "available",
      accounts: 2,
      unread: 1,
      check: "found",
    });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  test("falls back to Updates and unread label feeds when inbox feed has no match", async () => {
    const fetchMock = vi.fn(async (target) => {
      if (target === "https://mail.google.com/mail/u/0/feed/atom") {
        return new Response(atom([], "Primary"), { status: 200 });
      }
      if (
        target ===
        "https://mail.google.com/mail/u/0/feed/atom/%5Esmartlabel_notification"
      ) {
        return new Response(atom([], "Updates"), { status: 200 });
      }
      if (target === "https://mail.google.com/mail/u/0/feed/atom/unread") {
        return new Response(atom([entry()], "Unread"), { status: 200 });
      }
      return new Response("", { status: 401 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const items = await checkFeed(settings, pair);
    expect(items).toEqual([
      {
        host,
        received: now - 20000,
        feed: true,
        code: "123456",
        subjectHash: defaultSubjectHash,
      },
    ]);
  });

  test("compensates for small PC clock skew using HTTP Date header", async () => {
    const serverTime = now + 15000;
    const aheadEmail = entry({ issued: new Date(now + 10000).toISOString() });
    const fetchMock = vi.fn(async (target) => {
      if (target === "https://mail.google.com/mail/u/0/feed/atom") {
        return new Response(atom([aheadEmail], "Primary"), {
          status: 200,
          headers: { date: new Date(serverTime).toUTCString() },
        });
      }
      return new Response("", { status: 401 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const items = await checkFeed(settings, pair);
    expect(items).toEqual([
      {
        host,
        received: now + 10000,
        feed: true,
        code: "123456",
        subjectHash: defaultSubjectHash,
      },
    ]);
    expect(feedInfo().clockNow).toBe(serverTime);
  });

  test("reports privacy-safe diagnostics without exposing subjects, snippets, or digits", async () => {
    let entriesXml = [];
    const fetchMock = vi.fn(async (target) => {
      if (target === "https://mail.google.com/mail/u/0/feed/atom") {
        return new Response(
          atom(entriesXml, "Secret Address &lt;user@gmail.com&gt;"),
          {
            status: 200,
          },
        );
      }
      return new Response("", { status: 401 });
    });
    vi.stubGlobal("fetch", fetchMock);

    await checkFeed(settings, pair);
    expect(feedInfo()).toMatchObject({ status: "available", unread: 0, check: "empty" });

    entriesXml = [entry({ email: "news@unrelated.test", summary: "Secret 999888" })];
    await checkFeed(settings, pair);
    expect(feedInfo()).toMatchObject({ unread: 1, check: "none" });

    entriesXml = [entry({ title: "Statement ready", summary: "Hello 999888" })];
    await checkFeed(settings, pair);
    expect(feedInfo()).toMatchObject({ unread: 1, check: "no_hint" });

    entriesXml = [entry({ issued: new Date(now - CODE_WINDOW_MS).toISOString() })];
    await checkFeed(settings, pair);
    expect(feedInfo()).toMatchObject({ unread: 1, check: "old" });
    expect(JSON.stringify(feedInfo())).not.toMatch(/Secret|999888|gmail\.com/);
  });
});

describe("vault feed and DOM reconciliation", () => {
  test("blocked DOM thread revokes same-minute feed entry at :00 and :23, and feed never overwrites blocked or consumed DOM", () => {
    const entries = [];
    const minute = Date.UTC(2026, 11, 12, 12, 44, 0);
    const precise = minute + 23000;

    // 1. Blocked DOM preview blocks a subsequent same-minute feed entry (even at :00 or :23)
    addMessages(
      entries,
      [{ host, received: minute, position: 4, blocked: true }],
      settings,
      now,
    );
    addMessages(
      entries,
      [{ host, received: minute, code: "044444", feed: true }],
      settings,
      now,
    );
    addMessages(
      entries,
      [{ host, received: precise, code: "044444", feed: true }],
      settings,
      now,
    );
    expect(offer(entries, pair)).toBeNull();
    expect(entries[0]).toMatchObject({
      host,
      received: minute,
      position: 4,
      blocked: true,
    });

    // 2. Active feed entry at :23 is revoked when DOM sees a grouped 4-message thread at :00
    const revokable = [];
    addMessages(
      revokable,
      [{ host, received: precise, code: "111111", feed: true }],
      settings,
      now,
    );
    expect(offer(revokable, pair)?.length).toBe(6);
    addMessages(
      revokable,
      [{ host, received: minute, position: 4, blocked: true }],
      settings,
      now,
    );
    expect(offer(revokable, pair)).toBeNull();
    expect(revokable[0]).toMatchObject({
      host,
      received: precise,
      position: 4,
      blocked: true,
    });

    // 3. Expanding DOM message #4 resolves the block and fills; consumed DOM cannot be replayed by feed
    addMessages(
      revokable,
      [{ host, received: minute, position: 4, code: "044444" }],
      settings,
      now,
    );
    expect(consume(revokable, pair, offer(revokable, pair).id, now)).toBe(
      "044444",
    );
    addMessages(
      revokable,
      [{ host, received: precise, code: "111111", feed: true }],
      settings,
      now,
    );
    expect(offer(revokable, pair)).toBeNull();

    // 4. DOM message #5 in the same minute supersedes consumed message #4
    addMessages(
      revokable,
      [{ host, received: minute, position: 5, code: "055555" }],
      settings,
      now,
    );
    expect(consume(revokable, pair, offer(revokable, pair).id, now)).toBe(
      "055555",
    );
  });

  test("blocks collapsed single-entry feed resend sharing entryHash or subjectHash, while allowing uncollapsed multi-entry or distinct subject", () => {
    const h1 = shortHash("tag:gmail.google.com,2004:msg-1");
    const h2 = shortHash("tag:gmail.google.com,2004:msg-2");
    const s1 = shortHash("here's the security code you requested");
    const s2 = shortHash("login verification code");

    // Case A: Same entryHash advancing timestamp -> blocked even on repeat polls
    const sameIdEntries = [];
    addMessages(
      sameIdEntries,
      [
        {
          host,
          received: now - 30000,
          code: "111111",
          feed: true,
          entryHash: h1,
          subjectHash: s1,
        },
      ],
      settings,
      now,
    );
    expect(
      consume(sameIdEntries, pair, offer(sameIdEntries, pair).id, now),
    ).toBe("111111");
    addMessages(
      sameIdEntries,
      [
        {
          host,
          received: now - 10000,
          code: "111111",
          feed: true,
          entryHash: h1,
          subjectHash: s1,
        },
      ],
      settings,
      now,
    );
    expect(offer(sameIdEntries, pair)).toBeNull();
    expect(sameIdEntries[0].blocked).toBe(true);
    // Repeat poll at same timestamp must stay blocked
    addMessages(
      sameIdEntries,
      [
        {
          host,
          received: now - 10000,
          code: "111111",
          feed: true,
          entryHash: h1,
          subjectHash: s1,
        },
      ],
      settings,
      now,
    );
    expect(offer(sameIdEntries, pair)).toBeNull();
    expect(sameIdEntries[0].blocked).toBe(true);

    // Case B: Different entryHash, same subjectHash, feedCount remains 1 -> blocked
    const collapsedSubjectEntries = [];
    addMessages(
      collapsedSubjectEntries,
      [
        {
          host,
          received: now - 30000,
          code: "111111",
          feed: true,
          entryHash: h1,
          subjectHash: s1,
        },
      ],
      settings,
      now,
    );
    addMessages(
      collapsedSubjectEntries,
      [
        {
          host,
          received: now - 10000,
          code: "222222",
          feed: true,
          entryHash: h2,
          subjectHash: s1,
        },
      ],
      settings,
      now,
    );
    expect(offer(collapsedSubjectEntries, pair)).toBeNull();
    expect(collapsedSubjectEntries[0].blocked).toBe(true);

    // Case C: Uncollapsed multi-entry (feedCount increases 1 -> 2) or distinct subject -> accepted
    const uncollapsed = [];
    addMessages(
      uncollapsed,
      [
        {
          host,
          received: now - 30000,
          code: "111111",
          feed: true,
          entryHash: h1,
          subjectHash: s1,
        },
      ],
      settings,
      now,
    );
    addMessages(
      uncollapsed,
      [
        {
          host,
          received: now - 10000,
          code: "222222",
          feed: true,
          entryHash: h2,
          subjectHash: s1,
          feedCount: 2,
        },
      ],
      settings,
      now,
    );
    expect(consume(uncollapsed, pair, offer(uncollapsed, pair).id, now)).toBe(
      "222222",
    );
    addMessages(
      uncollapsed,
      [
        {
          host,
          received: now - 2000,
          code: "333333",
          feed: true,
          subjectHash: s2,
        },
      ],
      settings,
      now,
    );
    expect(consume(uncollapsed, pair, offer(uncollapsed, pair).id, now)).toBe(
      "333333",
    );
  });

  test("extractWatermarks and mergeEntries persist non-code watermarks without digits and expire after 10 minutes", () => {
    const h1 = shortHash("msg-1");
    const s1 = shortHash("security code");
    const entries = [];
    const otherPair = { origin: "https://shop.other.test", base: "other.test" };
    addMessages(
      entries,
      [
        {
          host,
          received: now - 20000,
          code: "111111",
          feed: true,
          entryHash: h1,
          subjectHash: s1,
        },
        {
          host: "mail.other.test",
          received: now - 15000,
          code: "222222",
          feed: true,
        },
      ],
      settings,
      now,
    );

    // Before consumption, active code is NOT exported to persistent watermarks
    expect(extractWatermarks(entries, now)).toHaveLength(0);
    expect(offer(entries, otherPair)).not.toBeNull();

    // Consume first code; second stays active
    expect(consume(entries, pair, offer(entries, pair).id, now)).toBe("111111");
    const marks = extractWatermarks(entries, now);
    expect(marks).toEqual([
      { host, received: now - 20000, feed: true, entryHash: h1, subjectHash: s1 },
    ]);
    expect(JSON.stringify(marks)).not.toMatch(/111111|222222|expires|base|id/);

    // Simulate worker restart / session wipe
    const restored = mergeEntries([], marks, settings, now);
    expect(offer(restored, pair)).toBeNull();
    expect(offer(restored, otherPair)).toBeNull();
    // Rescanning the same feed entry does not replay 111111
    addMessages(
      restored,
      [
        {
          host,
          received: now - 20000,
          code: "111111",
          feed: true,
          entryHash: h1,
          subjectHash: s1,
        },
      ],
      settings,
      now,
    );
    expect(offer(restored, pair)).toBeNull();

    // Watermark expires after 10 minutes
    expect(mergeEntries([], marks, settings, now - 20000 + 600000)).toEqual([]);
  });

  test("minute-truncated DOM resolves truncated feed block without re-blocking or replaying", () => {
    const entries = [];
    const minute = Date.UTC(2026, 11, 12, 12, 44, 0);
    const precise = minute + 35000;
    addMessages(
      entries,
      [{ host, received: precise, blocked: true, feed: true }],
      settings,
      now,
    );
    expect(entries[0].blocked).toBe(true);

    addMessages(
      entries,
      [{ host, received: minute, position: 4, code: "044444" }],
      settings,
      now,
    );
    const ready = offer(entries, pair);
    expect(ready).not.toBeNull();
    expect(entries[0].received).toBe(precise);

    // Subsequent feed polls with the same truncated entry must not re-block
    addMessages(
      entries,
      [{ host, received: precise, blocked: true, feed: true }],
      settings,
      now,
    );
    expect(consume(entries, pair, ready.id, now)).toBe("044444");

    // Subsequent feed polls after consumption must not re-block or replay
    addMessages(
      entries,
      [{ host, received: precise, blocked: true, feed: true }],
      settings,
      now,
    );
    expect(offer(entries, pair)).toBeNull();
    expect(entries[0].blocked).toBeUndefined();
  });
});
