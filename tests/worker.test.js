import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { GMAIL } from "../src/lib/messages.js";

const origin = "https://login.example.test";
const host = "notice.example.test";
const target = {
  id: "extension",
  origin,
  url: origin + "/verify",
  frameId: 0,
  tab: { id: 7 },
};
const inbox = {
  ...target,
  origin: GMAIL,
  url: GMAIL + "/mail/",
  tab: { id: 8 },
};
const ui = {
  id: "extension",
  url: "chrome-extension://extension/src/popup/popup.html",
};
let listener, storage, localStorage;

function atomFeed(entries, title = "Gmail - Inbox") {
  return `<?xml version="1.0" encoding="UTF-8"?><feed version="0.3" xmlns="http://purl.org/atom/ns#"><title>${title}</title>${entries.join("")}</feed>`;
}

function atomEntry(code, received, senderHost = host, extra = "") {
  return `<entry><title>Security code</title><summary>Verification code ${code}</summary><issued>${new Date(received).toISOString()}</issued>${extra}<author><email>alerts@${senderHost}</email></author></entry>`;
}

function setupGlobals(initialLocal, initialSession = {}) {
  localStorage = structuredClone(initialLocal);
  storage = structuredClone(initialSession);
  const event = { addListener: vi.fn() };
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response("", { status: 401 })),
  );
  vi.stubGlobal("chrome", {
    runtime: {
      id: "extension",
      onMessage: {
        addListener: (handler) => {
          listener = handler;
        },
      },
      onStartup: event,
      onInstalled: event,
      getURL: (path) => "chrome-extension://extension/" + path,
    },
    storage: {
      local: {
        get: async (keys) => {
          if (typeof keys === "string") {
            return keys in localStorage
              ? { [keys]: structuredClone(localStorage[keys]) }
              : {};
          }
          if (Array.isArray(keys)) {
            const out = {};
            for (const key of keys) {
              if (key in localStorage) out[key] = structuredClone(localStorage[key]);
            }
            return out;
          }
          return structuredClone(localStorage);
        },
        set: async (values) => {
          Object.assign(localStorage, structuredClone(values));
        },
        remove: async (keys) => {
          for (const key of Array.isArray(keys) ? keys : [keys]) {
            delete localStorage[key];
          }
        },
      },
      session: {
        get: async () => structuredClone(storage),
        set: async (value) => {
          storage = structuredClone(value);
        },
      },
    },
    alarms: { create: vi.fn(), clear: vi.fn(), onAlarm: event },
    action: { setIcon: vi.fn(async () => {}), setTitle: vi.fn(async () => {}) },
    scripting: {
      executeScript: vi.fn(),
    },
    tabs: {
      query: vi.fn(async (query) =>
        query.url?.includes(GMAIL + "/*")
          ? [{ id: 8, url: inbox.url }]
          : [{ id: 7, url: target.url }],
      ),
      sendMessage: vi.fn(async (_, message) =>
        message.type === "latest"
          ? { items: structuredClone(storage.entries ?? []) }
          : undefined,
      ),
    },
  });
}

function routeFeeds(map) {
  globalThis.fetch.mockImplementation(async (targetUrl) => {
    const hit = map[targetUrl];
    if (!hit) return new Response("", { status: 401 });
    return new Response(hit.body ?? "", {
      status: hit.status ?? 200,
      headers: hit.headers ?? {},
    });
  });
}

function send(sender, type, data = {}) {
  return new Promise((resolve) => {
    if (!listener({ type, ...data }, sender, resolve)) resolve(null);
  });
}

beforeEach(async () => {
  vi.resetModules();
  setupGlobals({
    preferences: { enabled: true },
  });
  await import("../src/background/service-worker.js");
});
afterEach(() => vi.unstubAllGlobals());

async function pending() {
  const result = await send(inbox, "inbox", {
    items: [{ host, received: Date.now(), code: "012345" }],
  });
  expect(result.ok).toBe(true);
  return storage.entries[0].id;
}

test("only the matching site base gets a refresh, with no code attached", async () => {
  await pending();
  expect(chrome.tabs.query).toHaveBeenCalledWith({
    url: ["https://example.test/*", "https://*.example.test/*"],
  });
  expect(chrome.tabs.sendMessage.mock.calls).toEqual([
    [7, { type: "refresh" }, { frameId: 0 }],
  ]);
  expect((await send(target, "offer")).value).not.toHaveProperty("code");
});

test("simultaneous claims release digits exactly once", async () => {
  const id = await pending();
  const results = await Promise.all([
    send(target, "fill", { id }),
    send(target, "fill", { id }),
  ]);
  expect(results.map((r) => r.value)).toEqual(["012345", null]);
});

test.each(["fill", "copy"])(
  "a resend discovered during %s invalidates the stale click",
  async (type) => {
    const id = await pending();
    const received = storage.entries[0].received;
    chrome.tabs.sendMessage.mockImplementation(async (_, message) =>
      message.type === "latest"
        ? { items: [{ host, received, position: 4, code: "444444" }] }
        : undefined,
    );
    const sender = type === "copy" ? ui : target;
    expect((await send(sender, type, { origin, id })).value).toBeNull();
    const latest = storage.entries[0].id;
    expect(latest).not.toBe(id);
    expect((await send(sender, type, { origin, id: latest })).value).toBe(
      "444444",
    );
  },
);

test("an unavailable Gmail tab cannot confirm a cached code", async () => {
  const id = await pending();
  chrome.tabs.sendMessage.mockRejectedValueOnce(new Error("Tab closed"));
  expect((await send(target, "fill", { id })).value).toBeNull();
  expect((await send(target, "fill", { id })).value).toBe("012345");
});

test("denies a background tab, switched origin, and subframe", async () => {
  const id = await pending();
  expect(
    (await send({ ...target, tab: { id: 9 } }, "fill", { id })).value,
  ).toBeNull();
  expect(
    (
      await send({ ...target, origin: "https://other.example.test" }, "fill", {
        id,
      })
    ).ok,
  ).toBe(false);
  expect((await send({ ...target, frameId: 4 }, "fill", { id })).ok).toBe(
    false,
  );
  expect(storage.entries[0].id).toBe(id);
});

test.each([
  "status",
  "watch",
  "copy",
  "inbox",
  "toggleSite",
  "toggleGlobal",
])("content scripts cannot request %s", async (type) => {
  expect(
    (
      await send(target, type, {
        origin,
        enabled: false,
        items: [],
      })
    ).ok,
  ).toBe(false);
});

test("toggleGlobal pauses watching and clears pending codes, and toggleSite is removed", async () => {
  await pending();
  expect((await send(inbox, "watch")).value).toEqual({
    senders: ["*"],
    minutes: 1,
  });

  expect((await send(ui, "toggleSite", { origin })).ok).toBe(false);
  expect((await send(target, "offer")).value).toMatchObject({ host, length: 6 });

  expect((await send(ui, "toggleGlobal", { enabled: false })).ok).toBe(true);
  expect(storage.entries[0].code).toBeUndefined();
  expect((await send(inbox, "watch")).value).toEqual({
    senders: [],
    minutes: 1,
  });
  expect((await send(target, "offer")).value).toBeNull();

  expect((await send(ui, "toggleGlobal", { enabled: true })).ok).toBe(true);
  expect((await send(inbox, "watch")).value).toEqual({
    senders: ["*"],
    minutes: 1,
  });
});

test("only the active matching tab can request a recovery scan", async () => {
  await send({ ...target, tab: { id: 9 } }, "offer", { rescan: true });
  expect(chrome.tabs.sendMessage).not.toHaveBeenCalled();
  await send(target, "offer", { rescan: true });
  expect(chrome.tabs.sendMessage).toHaveBeenCalledWith(
    8,
    { type: "rescan" },
    { frameId: 0 },
  );
});

test("popup diagnostics report matching and rendering without digits", async () => {
  await pending();
  chrome.tabs.sendMessage.mockImplementation(async (_, message) =>
    message.type === "ping" ? { ready: true, check: "found" } : "shown",
  );
  const { value } = await send(ui, "status");
  expect(value).toMatchObject({
    gmail: "ready",
    check: "found",
    field: "shown",
  });
  expect(value.offer).not.toHaveProperty("code");
});

test("reads, offers, fills, and prevents replay from the background Atom feed with Gmail closed", async () => {
  const received = Date.now() - 10000;
  chrome.tabs.query.mockImplementation(async (query) =>
    query.url?.includes(GMAIL + "/*") ? [] : [{ id: 7, url: target.url }],
  );
  routeFeeds({
    "https://mail.google.com/mail/u/0/feed/atom": {
      body: atomFeed([atomEntry("044444", received)]),
    },
  });

  const offered = (await send(target, "offer", { rescan: true })).value;
  expect(offered).toMatchObject({ host, length: 6 });
  expect(offered).not.toHaveProperty("code");

  const status = (await send(ui, "status")).value;
  expect(status).toMatchObject({
    gmail: "closed",
    feed: "available",
    feedCheck: "found",
    feedUnread: 1,
    feedAccounts: 1,
    waiting: false,
  });
  expect(status.offer).toMatchObject({ id: offered.id, host, length: 6 });

  expect((await send(target, "fill", { id: offered.id })).value).toBe("044444");
  expect(storage.entries[0].code).toBeUndefined();

  // Rescanning after consumption must not replay the same feed entry
  expect((await send(target, "offer", { rescan: true })).value).toBeNull();
});

test("feed resend invalidates stale click", async () => {
  const first = Date.now() - 20000;
  const second = first + 5000;
  chrome.tabs.query.mockImplementation(async (query) =>
    query.url?.includes(GMAIL + "/*") ? [] : [{ id: 7, url: target.url }],
  );
  routeFeeds({
    "https://mail.google.com/mail/u/0/feed/atom": {
      body: atomFeed([atomEntry("111111", first)]),
    },
  });
  const firstOffer = (await send(target, "offer", { rescan: true })).value;

  routeFeeds({
    "https://mail.google.com/mail/u/0/feed/atom": {
      body: atomFeed([atomEntry("111111", first), atomEntry("222222", second)]),
    },
  });
  expect((await send(target, "fill", { id: firstOffer.id })).value).toBeNull();
  const latestOffer = (await send(target, "offer")).value;
  expect(latestOffer.id).not.toBe(firstOffer.id);
  expect((await send(target, "fill", { id: latestOffer.id })).value).toBe("222222");
});

test("popup probes feed status on an ineligible page without leaking entries", async () => {
  chrome.tabs.query.mockImplementation(async (query) =>
    query.url?.includes(GMAIL + "/*")
      ? []
      : [{ id: 7, url: "edge://extensions" }],
  );
  routeFeeds({
    "https://mail.google.com/mail/u/0/feed/atom": {
      body: atomFeed([atomEntry("111111", Date.now() - 5000)]),
    },
  });
  const { value } = await send(ui, "status");
  expect(value).toMatchObject({
    gmail: "closed",
    feed: "available",
    current: null,
    count: 0,
  });
});

test("confirming a feed offer via open Gmail DOM when email is read uses same-minute match and blocks mismatched code", async () => {
  const minute = Math.floor((Date.now() - 2000) / 60000) * 60000;
  const received = minute + 1000;
  routeFeeds({
    "https://mail.google.com/mail/u/0/feed/atom": {
      body: atomFeed([atomEntry("044444", received)]),
    },
  });
  const offered = (await send(target, "offer", { rescan: true })).value;

  // User read the email in Gmail, so feed is now empty, while DOM still shows the message.
  routeFeeds({
    "https://mail.google.com/mail/u/0/feed/atom": {
      body: atomFeed([]),
    },
  });
  chrome.tabs.sendMessage.mockImplementation(async (_, message) =>
    message.type === "latest"
      ? { items: [{ host, received: minute, position: 1, code: "999999" }] }
      : undefined,
  );
  expect((await send(target, "fill", { id: offered.id })).value).toBeNull();

  chrome.tabs.sendMessage.mockImplementation(async (_, message) =>
    message.type === "latest"
      ? { items: [{ host, received: minute, position: 1, code: "044444" }] }
      : undefined,
  );
  expect((await send(target, "fill", { id: offered.id })).value).toBe("044444");
});

test("accepts clock-skewed feed email and multi-account u/1 delivery through worker", async () => {
  const now = Date.now();
  chrome.tabs.query.mockImplementation(async (query) =>
    query.url?.includes(GMAIL + "/*") ? [] : [{ id: 7, url: target.url }],
  );
  routeFeeds({
    "https://mail.google.com/mail/u/0/feed/atom": {
      body: atomFeed([], "Primary"),
      headers: { date: new Date(now + 20000).toUTCString() },
    },
    "https://mail.google.com/mail/u/1/feed/atom": {
      body: atomFeed([atomEntry("314159", now + 10000)], "Secondary"),
      headers: { date: new Date(now + 20000).toUTCString() },
    },
  });

  const offered = (await send(target, "offer", { rescan: true })).value;
  expect(offered).toMatchObject({ host, length: 6 });

  const status = (await send(ui, "status")).value;
  expect(status).toMatchObject({
    feed: "available",
    feedAccounts: 2,
    feedUnread: 1,
    feedCheck: "found",
  });

  expect((await send(target, "fill", { id: offered.id })).value).toBe("314159");
  expect((await send(target, "offer", { rescan: true })).value).toBeNull();
});

test("rejects spoofed feed items from content scripts", async () => {
  await send(inbox, "inbox", {
    items: [{ host, received: Date.now() - 5000, code: "123456", feed: true }],
  });
  expect(storage.entries ?? []).toEqual([]);
});

test("extension reload persists watermarks in local storage without digits and prevents feed replay", async () => {
  const received = Date.now() - 10000;
  chrome.tabs.query.mockImplementation(async (query) =>
    query.url?.includes(GMAIL + "/*") ? [] : [{ id: 7, url: target.url }],
  );
  const xml = atomFeed([
    atomEntry("044444", received, host, "<id>tag:gmail.google.com,2004:m1</id>"),
  ]);
  routeFeeds({ "https://mail.google.com/mail/u/0/feed/atom": { body: xml } });

  const offered = (await send(target, "offer", { rescan: true })).value;
  expect((await send(target, "fill", { id: offered.id })).value).toBe("044444");
  expect(localStorage.watermarks).toHaveLength(1);
  expect(JSON.stringify(localStorage)).not.toContain("044444");

  // Wipe session storage and reboot the service worker module
  const savedLocal = structuredClone(localStorage);
  vi.resetModules();
  setupGlobals(savedLocal, {});
  chrome.tabs.query.mockImplementation(async (query) =>
    query.url?.includes(GMAIL + "/*") ? [] : [{ id: 7, url: target.url }],
  );
  routeFeeds({ "https://mail.google.com/mail/u/0/feed/atom": { body: xml } });
  await import("../src/background/service-worker.js");

  expect((await send(target, "offer", { rescan: true })).value).toBeNull();
});

test("withholds pre-existing stale code before field appearance while offering fresh code", async () => {
  const now = Date.now();
  const fieldAt = now;
  chrome.tabs.query.mockImplementation(async (query) =>
    query.url?.includes(GMAIL + "/*") ? [] : [{ id: 7, url: target.url }],
  );
  routeFeeds({
    "https://mail.google.com/mail/u/0/feed/atom": {
      body: atomFeed([atomEntry("111111", now - 45000)]),
    },
  });

  const stale = (await send(target, "offer", { rescan: true, since: fieldAt }))
    .value;
  expect(stale).toMatchObject({ stale: true, received: now - 45000 });
  expect(stale).not.toHaveProperty("id");

  routeFeeds({
    "https://mail.google.com/mail/u/0/feed/atom": {
      body: atomFeed([
        atomEntry("111111", now - 45000),
        atomEntry("222222", now - 2000),
      ]),
    },
  });
  const fresh = (await send(target, "offer", { rescan: true, since: fieldAt }))
    .value;
  expect(fresh).toMatchObject({ host, length: 6, received: now - 2000 });
  expect(
    (await send(target, "fill", { id: fresh.id, since: fieldAt })).value,
  ).toBe("222222");
});

test("live-click DOM grouped block revokes same-minute feed offer and transitions to waiting", async () => {
  let precise = Date.now() - 2000;
  if (precise % 60000 === 0) precise -= 1000;
  const minute = Math.floor(precise / 60000) * 60000;
  routeFeeds({
    "https://mail.google.com/mail/u/0/feed/atom": {
      body: atomFeed([atomEntry("111111", precise)]),
    },
  });

  const offered = (await send(target, "offer", { rescan: true })).value;
  chrome.tabs.sendMessage.mockImplementation(async (_, message) =>
    message.type === "latest"
      ? { items: [{ host, received: minute, position: 4, blocked: true }] }
      : undefined,
  );
  expect((await send(target, "fill", { id: offered.id })).value).toBeNull();
  expect((await send(target, "offer")).value).toMatchObject({ thread: true });
});

test("status with probe=false skips network fetch while probe=true checks Atom feed", async () => {
  chrome.tabs.query.mockImplementation(async (query) =>
    query.url?.includes(GMAIL + "/*") ? [] : [{ id: 7, url: target.url }],
  );
  routeFeeds({
    "https://mail.google.com/mail/u/0/feed/atom": {
      body: atomFeed([atomEntry("556677", Date.now() - 5000)]),
    },
  });

  const fast = (await send(ui, "status", { probe: false })).value;
  expect(fast.feed).toBe("unknown");
  expect(globalThis.fetch).not.toHaveBeenCalled();

  const probed = (await send(ui, "status")).value;
  expect(probed.feed).toBe("available");
  expect(probed.offer).toMatchObject({ host, length: 6 });
  expect(globalThis.fetch).toHaveBeenCalled();
});

test("switches toolbar icon on Gmail disconnect and restores on reconnect or global pause", async () => {
  chrome.tabs.query.mockImplementation(async (query) =>
    query.url?.includes(GMAIL + "/*") ? [] : [{ id: 7, url: target.url }],
  );

  const disconnected = (await send(ui, "status")).value;
  expect(disconnected.needsReconnect).toBe(true);
  expect(chrome.action.setIcon).toHaveBeenLastCalledWith({
    path: expect.objectContaining({
      16: "src/icons/icon-alert-16.png",
      128: "src/icons/icon-alert-128.png",
    }),
  });
  expect(chrome.action.setTitle).toHaveBeenLastCalledWith({
    title: "Autofill Email Codes — Action required: Reconnect Gmail",
  });

  await send(ui, "toggleGlobal", { enabled: false });
  expect(chrome.action.setIcon).toHaveBeenLastCalledWith({
    path: expect.objectContaining({
      16: "src/icons/icon-16.png",
      128: "src/icons/icon-128.png",
    }),
  });
  await send(ui, "toggleGlobal", { enabled: true });

  expect((await send(ui, "status")).value.needsReconnect).toBe(true);
  expect(chrome.action.setIcon).toHaveBeenLastCalledWith({
    path: expect.objectContaining({
      16: "src/icons/icon-alert-16.png",
    }),
  });

  routeFeeds({
    "https://mail.google.com/mail/u/0/feed/atom": {
      body: atomFeed([atomEntry("044444", Date.now() - 5000)]),
    },
  });
  const reconnected = (await send(ui, "status", { force: true })).value;
  expect(reconnected.needsReconnect).toBe(false);
  expect(chrome.action.setIcon).toHaveBeenLastCalledWith({
    path: expect.objectContaining({
      16: "src/icons/icon-16.png",
      128: "src/icons/icon-128.png",
    }),
  });
  expect(chrome.action.setTitle).toHaveBeenLastCalledWith({
    title: "Autofill Email Codes",
  });
});

test("collapsed single-entry feed resend during fill rejects stale click and transitions to waiting", async () => {
  const first = Date.now() - 20000;
  const second = first + 10000;
  chrome.tabs.query.mockImplementation(async (query) =>
    query.url?.includes(GMAIL + "/*") ? [] : [{ id: 7, url: target.url }],
  );
  routeFeeds({
    "https://mail.google.com/mail/u/0/feed/atom": {
      body: atomFeed([
        atomEntry(
          "111111",
          first,
          host,
          "<id>tag:gmail.google.com,2004:msg-1</id>",
        ),
      ]),
    },
  });
  const offered = (await send(target, "offer", { rescan: true })).value;

  routeFeeds({
    "https://mail.google.com/mail/u/0/feed/atom": {
      body: atomFeed([
        atomEntry(
          "111111",
          second,
          host,
          "<id>tag:gmail.google.com,2004:msg-1</id>",
        ),
      ]),
    },
  });
  expect((await send(target, "fill", { id: offered.id })).value).toBeNull();
  expect((await send(target, "offer")).value).toMatchObject({ thread: true });
});
