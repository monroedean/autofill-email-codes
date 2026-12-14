import {
  CODE_WINDOW_MS,
  DEFAULT_SETTINGS,
  GMAIL,
  isFreshForField,
  pattern,
  site,
} from "../lib/messages.js";
import {
  addMessages,
  candidates,
  consume,
  extractWatermarks,
  mergeEntries,
  offer,
  prune,
} from "./vault.js";
import { checkFeed, feedInfo, feedStatus, resetFeed } from "./gmail-feed.js";
import {
  baseDomain,
  matchesTarget,
  sitePatterns,
  targetFor,
} from "./matching.js";

const CHIP = "src/content/suggestion-chip.js";
const ALARM = "cleanup";
const popup = chrome.runtime.getURL("src/popup/popup.html");
const ICONS = {
  16: "src/icons/icon-16.png",
  32: "src/icons/icon-32.png",
  48: "src/icons/icon-48.png",
  128: "src/icons/icon-128.png",
};
const ALERT_ICONS = {
  16: "src/icons/icon-alert-16.png",
  32: "src/icons/icon-alert-32.png",
  48: "src/icons/icon-alert-48.png",
  128: "src/icons/icon-alert-128.png",
};
let lastIconAlert = null;

async function syncActionIcon(alert) {
  if (!chrome.action?.setIcon || lastIconAlert === alert) return;
  lastIconAlert = alert;
  await Promise.allSettled([
    chrome.action.setIcon({ path: alert ? ALERT_ICONS : ICONS }),
    chrome.action.setTitle?.({
      title: alert
        ? "Autofill Email Codes — Action required: Reconnect Gmail"
        : "Autofill Email Codes",
    }),
  ]);
}

function computeNeedsReconnect(settings, mailState, feed = feedStatus()) {
  return Boolean(
    settings.enabled &&
      mailState.gmail !== "ready" &&
      (feed === "unavailable" ||
        (feed !== "available" &&
          (mailState.gmail === "reload" || mailState.gmail === "empty"))),
  );
}

async function refreshActionIcon(settings, mailState = null) {
  if (!settings.enabled || feedStatus() === "available") {
    await syncActionIcon(false);
    return;
  }
  const state = mailState ?? (await gmailStatus());
  await syncActionIcon(computeNeedsReconnect(settings, state));
}

// Serialize read-modify-write operations across messages, settings, and alarms.
// Nothing sensitive relies on a service worker global surviving suspension.
let queue = Promise.resolve();
function enqueue(action) {
  const result = queue.then(action);
  queue = result.catch(() => {});
  return result;
}

async function loadSettings() {
  const { preferences } = await chrome.storage.local.get("preferences");
  if (!preferences || typeof preferences !== "object") {
    return { ...DEFAULT_SETTINGS };
  }
  return {
    enabled: preferences.enabled !== false,
  };
}

async function saveEntries(entries, prevWatermarks, nextWatermarks) {
  await chrome.storage.session.set({ entries });
  if (JSON.stringify(prevWatermarks) !== JSON.stringify(nextWatermarks)) {
    await chrome.storage.local.set({ watermarks: nextWatermarks });
  }
  if (!entries.length) return chrome.alarms.clear(ALARM);
  const when = Math.min(
    ...entries.map((entry) => entry.expires ?? entry.received + 600000),
  );
  await chrome.alarms.create(ALARM, { when });
}

async function tabsAt(url) {
  return url.length ? chrome.tabs.query({ url }) : [];
}

async function notify(origins, type) {
  const tabs = await tabsAt([...new Set(origins.map(pattern))]);
  await Promise.allSettled(
    tabs.map((tab) =>
      chrome.tabs.sendMessage(tab.id, { type }, { frameId: 0 }),
    ),
  );
}

async function notifyBases(bases, type) {
  const urls = [...new Set(bases.flatMap((base) => sitePatterns(base)))];
  const tabs = await tabsAt(urls);
  await Promise.allSettled(
    tabs
      .filter((tab) => {
        if (tab.incognito || tab.discarded) return false;
        const target = targetFor(tab.url);
        return target && bases.includes(target.base);
      })
      .map((tab) => chrome.tabs.sendMessage(tab.id, { type }, { frameId: 0 })),
  );
}

async function notifyAllSites(type) {
  const tabs = await tabsAt(["https://*/*"]);
  await Promise.allSettled(
    tabs
      .filter((tab) => !tab.incognito && !tab.discarded && site(tab.url))
      .map((tab) => chrome.tabs.sendMessage(tab.id, { type }, { frameId: 0 })),
  );
}

async function sendTabMessage(tabId, message, timeoutMs = 350) {
  let timer;
  try {
    return await Promise.race([
      chrome.tabs.sendMessage(tabId, message, { frameId: 0 }),
      new Promise((resolve) => {
        timer = setTimeout(resolve, timeoutMs);
      }),
    ]);
  } catch {
    return undefined;
  } finally {
    clearTimeout(timer);
  }
}

async function gmailStatus(rule) {
  const tabs = await tabsAt([pattern(GMAIL)]);
  if (!tabs.length) return { gmail: "closed" };
  const states = await Promise.allSettled(
    tabs.map((tab) => sendTabMessage(tab.id, { type: "ping", rule }, 350)),
  );
  const ready = states.filter((result) => result.value?.ready);
  if (ready.length)
    return {
      gmail: "ready",
      check:
        ready.find((r) => r.value.check === "found")?.value.check ??
        ready[0].value.check,
    };
  return { gmail: states.some((result) => result.value) ? "empty" : "reload" };
}

function effectiveNow() {
  const { clockNow } = feedInfo();
  const now = Date.now();
  return clockNow ? Math.max(now, Math.min(clockNow, now + 120000)) : now;
}

async function scanUnread(entries, settings, target, force = false) {
  const items = await checkFeed(settings, target, force);
  addMessages(entries, items, settings, effectiveNow());
}

async function refreshBeforeClaim(entries, settings, target) {
  const readUnread = checkFeed(settings, target);
  const tabs = await tabsAt([pattern(GMAIL)]);
  const rule = "*." + target.base;
  // Read from the Gmail watcher directly, never from the sign-in page.
  // A slow or discarded tab must not hold the serialized queue indefinitely.
  const results = await Promise.allSettled(
    tabs.map(async (tab) => {
      if (tab.discarded || tab.incognito || new URL(tab.url).origin !== GMAIL)
        return;
      let timer;
      try {
        return await Promise.race([
          chrome.tabs.sendMessage(
            tab.id,
            { type: "latest", rule },
            { frameId: 0 },
          ),
          new Promise((resolve) => {
            timer = setTimeout(resolve, 1200);
          }),
        ]);
      } finally {
        clearTimeout(timer);
      }
    }),
  );
  const fresh = await readUnread;
  await refreshActionIcon(settings);
  for (const result of results) {
    const items = result.value?.items;
    if (Array.isArray(items)) fresh.push(...items.slice(0, 50));
  }
  addMessages(entries, fresh, settings, effectiveNow());
  const [candidate] = candidates(entries, target);
  return (
    candidate &&
    fresh.some(
      (item) =>
        item?.host === candidate.host &&
        item.code === candidate.code &&
        !item.blocked &&
        ((item.received === candidate.received &&
          item.position === candidate.position) ||
          (!item.feed &&
            item.received % 60000 === 0 &&
            Math.floor(candidate.received / 60000) * 60000 === item.received &&
            (candidate.feed || item.position === candidate.position))),
    )
  );
}

async function currentTab() {
  const [tab] = await chrome.tabs.query({
    active: true,
    lastFocusedWindow: true,
  });
  return tab;
}

function inject(tabId, file) {
  return chrome.scripting.executeScript({ target: { tabId }, files: [file] });
}

function expiryForBlocked(entry) {
  return (
    entry.received +
    CODE_WINDOW_MS +
    (!entry.feed && entry.received % 60000 === 0 ? 59000 : 0)
  );
}

function fieldSuggestion(entries, target, since = null) {
  if (!target?.base) return null;
  const ready = offer(entries, target);
  if (ready) {
    if (!isFreshForField(ready.received, since, Boolean(ready.feed))) {
      return {
        stale: true,
        received: ready.received,
        expires: ready.expires,
      };
    }
    return ready;
  }
  const waiting = entries.find(
    (entry) =>
      entry.blocked &&
      expiryForBlocked(entry) > Date.now() &&
      matchesTarget(target, entry.host),
  );
  return waiting &&
    isFreshForField(waiting.received, since, Boolean(waiting.feed))
    ? {
        thread: true,
        received: waiting.received,
        expires: expiryForBlocked(waiting),
      }
    : null;
}

async function dispatch(message, sender) {
  const { type } = message;
  const ui = sender.url === popup;
  const top = sender.tab && sender.frameId === 0 && !sender.tab.incognito;
  const inbox = top && sender.origin === GMAIL;
  const origin = top && site(sender.url);
  const settings = await loadSettings();
  const [{ entries: stored = [] }, { watermarks: storedWatermarks = [] }] =
    await Promise.all([
      chrome.storage.session.get("entries"),
      chrome.storage.local.get("watermarks"),
    ]);
  let entries = mergeEntries(stored, storedWatermarks, settings, effectiveNow());
  let value,
    update = false,
    notifyAll = false;

  if (sender.internal) {
    // Only cleanup alarms dispatch internal messages.
  } else if (inbox && type === "watch") {
    if (feedStatus() === "unavailable") resetFeed();
    await syncActionIcon(false);
    value = {
      senders: settings.enabled ? ["*"] : [],
      minutes: 1,
    };
  } else if (inbox && type === "inbox" && Array.isArray(message.items)) {
    if (feedStatus() === "unavailable") resetFeed();
    await syncActionIcon(false);
    addMessages(
      entries,
      message.items.slice(0, 50).filter((item) => !item?.feed),
      settings,
      Date.now(),
    );
  } else if (ui && type === "status") {
    const shouldProbe = message.probe !== false;
    const force = Boolean(message.force);
    const tab = await currentTab();
    const current = tab && !tab.incognito ? site(tab.url) : null;
    const target = current ? targetFor(tab.url) : null;
    if (shouldProbe) {
      if (target && settings.enabled) {
        await scanUnread(entries, settings, target, force);
      } else if (settings.enabled && (feedStatus() !== "available" || force)) {
        await checkFeed(settings, null, force);
      }
    }
    const info = feedInfo();
    const base = current && baseDomain(new URL(current).hostname);
    const mailState = await gmailStatus(
      target && settings.enabled ? "*." + target.base : undefined,
    );
    const needsReconnect = computeNeedsReconnect(settings, mailState);
    await syncActionIcon(needsReconnect);
    value = {
      settings,
      feed: feedStatus(),
      feedCheck: info.check ?? null,
      feedUnread: info.unread ?? 0,
      feedAccounts: info.accounts ?? 0,
      needsReconnect,
      waiting: Boolean(target && fieldSuggestion(entries, target)?.thread),
      current,
      base,
      ambiguous: candidates(entries, target).length > 1,
      ...mailState,
      field:
        target && settings.enabled
          ? ((await sendTabMessage(tab.id, { type: "fieldStatus" }, 350)) ??
            "offline")
          : null,
      offer: offer(entries, target),
      count: entries.filter((entry) => entry.code).length,
    };
  } else if (
    ui &&
    type === "toggleGlobal" &&
    typeof message.enabled === "boolean"
  ) {
    if (settings.enabled !== message.enabled) resetFeed();
    settings.enabled = message.enabled;
    await syncActionIcon(false);
    update = true;
    notifyAll = true;
  } else if (
    (origin &&
      sender.origin === origin &&
      ["offer", "fill", "dismiss"].includes(type)) ||
    (ui && type === "copy")
  ) {
    const destination = type === "copy" ? message.origin : origin;
    const target = targetFor(destination);
    if (!target || !settings.enabled) return null;
    if (type === "offer") {
      const since =
        Number.isSafeInteger(message.since) && message.since > 0
          ? message.since
          : null;
      if (message.rescan) {
        const active = await currentTab();
        if (
          active?.id !== sender.tab.id ||
          active.incognito ||
          site(active.url) !== destination
        )
          return null;
        await scanUnread(entries, settings, target);
        await refreshActionIcon(settings);
        // Gmail sends matches back as a separate queued inbox message.
        // Don't wait for that message from inside the queue.
        void notify([GMAIL], "rescan").catch(() => {});
      }
      value = fieldSuggestion(entries, target, since);
    } else {
      const tab = await currentTab();
      if (
        !tab ||
        tab.incognito ||
        site(tab.url) !== destination ||
        (type !== "copy" && tab.id !== sender.tab.id)
      )
        return null;
      const since =
        type === "fill" &&
        Number.isSafeInteger(message.since) &&
        message.since > 0
          ? message.since
          : null;
      let confirmed = type === "dismiss";
      if (!confirmed && offer(entries, target)?.id === message.id) {
        confirmed = await refreshBeforeClaim(entries, settings, target);
        const active = await currentTab();
        if (
          active?.id !== tab.id ||
          site(active.url) !== destination ||
          !targetFor(destination)
        )
          return null;
      }
      const current = offer(entries, target);
      if (
        since &&
        (!current ||
          !isFreshForField(current.received, since, Boolean(current.feed)))
      ) {
        confirmed = false;
      }
      // A resend replaces the record id. Never use the superseded click.
      const code = confirmed
        ? consume(entries, target, message.id, Date.now())
        : null;
      value = type === "dismiss" ? Boolean(code) : code;
    }
  } else throw new Error("Request unavailable.");

  if (update) {
    entries = prune(entries, settings, effectiveNow());
    await chrome.storage.local.set({ preferences: settings });
  }
  const nextWatermarks = extractWatermarks(entries, effectiveNow());
  if (
    update ||
    type === "cleanup" ||
    JSON.stringify(stored) !== JSON.stringify(entries) ||
    JSON.stringify(storedWatermarks) !== JSON.stringify(nextWatermarks)
  ) {
    await saveEntries(entries, storedWatermarks, nextWatermarks);
    if (notifyAll) {
      void notifyAllSites("refresh");
    } else {
      const bases = [
        ...new Set(
          [...stored, ...entries]
            .map((entry) => entry?.base ?? baseDomain(entry?.host))
            .filter(Boolean),
        ),
      ];
      const changedBases = bases.filter((base) => {
        const scope = { base };
        const old = fieldSuggestion(stored, scope);
        const next = fieldSuggestion(entries, scope);
        return (
          old?.id !== next?.id ||
          old?.expires !== next?.expires ||
          old?.thread !== next?.thread
        );
      });
      if (changedBases.length) {
        await notifyBases(changedBases, "refresh");
      }
    }
  }
  if (update) void notify([GMAIL], "configure");
  return value;
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (
    sender.id !== chrome.runtime.id ||
    !message ||
    typeof message.type !== "string"
  )
    return;
  enqueue(() => dispatch(message, sender)).then(
    (value) => respond({ ok: true, value }),
    (error) => respond({ ok: false, error: error.message }),
  );
  return true;
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === ALARM)
    void enqueue(() => dispatch({ type: "cleanup" }, { internal: true }));
});

chrome.runtime.onInstalled.addListener(async () => {
  await chrome.storage.local.setAccessLevel({
    accessLevel: "TRUSTED_CONTEXTS",
  });
  const mailTabs = await tabsAt([pattern(GMAIL)]);
  await Promise.allSettled(
    mailTabs
      .filter((tab) => !tab.incognito && !tab.discarded)
      .map((tab) => inject(tab.id, "src/content/gmail-watcher.js")),
  );
  const siteTabs = await tabsAt(["https://*/*"]);
  await Promise.allSettled(
    siteTabs
      .filter((tab) => !tab.incognito && !tab.discarded && site(tab.url))
      .map((tab) => inject(tab.id, CHIP)),
  );
});
