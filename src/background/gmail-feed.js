import { SaxesParser } from "saxes";
import { CODE_WINDOW_MS, GMAIL, domain, shortHash } from "../lib/messages.js";
import { extractOtp, mentionsCode } from "../lib/otp-extractor.js";
import { matchesTarget } from "./matching.js";

// Fixed, read-only inbox endpoints. Neither the current website nor a query
// containing sender information is sent to Gmail.
const feedUrl = (account, label = "") =>
  GMAIL + "/mail/u/" + account + "/feed/atom" + (label ? "/" + label : "");
const limit = 512 * 1024;
const THREAD_MODIFIED_GAP_MS = 5000;

function normalizeSubject(subject) {
  if (typeof subject !== "string") return "";
  return subject
    .replace(/^(?:\s*(?:re|fwd?)\s*:\s*)+/i, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

export function parseFeed(xml, _settings, target, now = Date.now(), meta = null) {
  if (
    typeof xml !== "string" ||
    xml.length > limit ||
    /<!DOCTYPE|<!ENTITY/i.test(xml)
  )
    throw new Error("Invalid feed");
  const parser = new SaxesParser();
  const path = [];
  const newest = new Map();
  const subjectCounts = new Map();
  const report = (stage) => meta?.checks?.add(stage);
  let entry,
    valid = false;

  function recordSubjectEntry(host, subjectHash, key) {
    const groupKey = host + "\0" + (subjectHash ?? "");
    if (!subjectCounts.has(groupKey)) subjectCounts.set(groupKey, new Set());
    subjectCounts.get(groupKey).add(key);
  }

  function accept() {
    const hosts = entry.emails
      .map((addr) => domain(addr.trim().match(/^[^\s@]+@([^\s@]+)$/)?.[1]))
      .filter(Boolean);
    if (entry.authors !== 1 || entry.emails.length !== 1) {
      if (hosts.some((h) => matchesTarget(target, h))) report("multiple");
      return;
    }
    const host = hosts[0];
    if (!host || !matchesTarget(target, host)) return;

    const issued = Date.parse(entry.issued || entry.published);
    const modified = Date.parse(entry.modified || entry.updated);
    let received;
    if (Number.isFinite(issued) && issued <= now) received = issued;
    else if (
      Number.isFinite(issued) &&
      issued > now &&
      Number.isFinite(modified) &&
      modified <= now &&
      issued - modified <= 120000
    )
      received = modified;
    else if (!Number.isFinite(issued) && Number.isFinite(modified))
      received = modified;
    else received = issued;

    if (!Number.isFinite(received)) {
      report("date");
      return;
    }
    if (received > now) {
      report("future");
      return;
    }
    const windowMs = CODE_WINDOW_MS;
    const subject = entry.title ?? "";
    const bodyText = entry.summary ?? "";
    const rawId = (entry.id || entry.linkId || "").trim();
    const entryHash = rawId ? shortHash(rawId) : null;
    const subjectHash = shortHash(normalizeSubject(subject));
    const hasHint = mentionsCode(subject + "\n" + bodyText);

    if (
      Number.isFinite(issued) &&
      Number.isFinite(modified) &&
      issued <= now &&
      modified <= now &&
      modified - issued > THREAD_MODIFIED_GAP_MS
    ) {
      if (now - modified < windowMs && now - issued < 3600000) {
        if (hasHint) {
          const prior = newest.get(host);
          if (!(prior?.received > modified)) {
            newest.set(host, {
              host,
              received: modified,
              feed: true,
              blocked: true,
              ...(entryHash ? { entryHash } : {}),
              ...(subjectHash ? { subjectHash } : {}),
            });
          }
          recordSubjectEntry(
            host,
            subjectHash,
            entryHash ?? modified + "\0" + "blocked",
          );
          report("thread");
        } else {
          report("no_hint");
        }
        return;
      }
      if (now - issued >= windowMs) {
        report("old");
        return;
      }
    }

    if (now - received >= windowMs) {
      report("old");
      return;
    }
    const prior = newest.get(host);
    if (prior?.received > received) {
      if (hasHint) {
        const older = extractOtp(
          { subject, bodyText, receivedAt: received },
          windowMs,
          now,
        );
        recordSubjectEntry(
          host,
          subjectHash,
          entryHash ?? received + "\0" + (older?.code ?? "blocked"),
        );
      }
      return;
    }
    if (!hasHint) {
      report("no_hint");
      return;
    }
    const found = extractOtp(
      { subject, bodyText, receivedAt: received },
      windowMs,
      now,
    );
    // Do not guess between different codes stamped in the same second.
    const ambiguous = prior?.received === received && prior.code !== found?.code;
    recordSubjectEntry(
      host,
      subjectHash,
      entryHash ?? received + "\0" + (found?.code ?? "blocked"),
    );
    if (found && !ambiguous) {
      report("found");
      newest.set(host, {
        host,
        received,
        feed: true,
        code: found.code,
        ...(entryHash ? { entryHash } : {}),
        ...(subjectHash ? { subjectHash } : {}),
      });
    } else {
      report("blocked");
      newest.set(host, {
        host,
        received,
        feed: true,
        blocked: true,
        ...(entryHash ? { entryHash } : {}),
        ...(subjectHash ? { subjectHash } : {}),
      });
    }
  }

  parser.on("opentag", ({ name, attributes }) => {
    path.push(name);
    if (path.length === 1) valid = name === "feed";
    if (path.length > 20) throw new Error("Invalid nesting");
    if (path.length === 2 && name === "entry") {
      if (meta) meta.entries = (meta.entries ?? 0) + 1;
      entry = { authors: 0, emails: [] };
    }
    if (entry && path.length === 3 && name === "author") entry.authors++;
    if (
      entry &&
      path.length === 3 &&
      name === "link" &&
      typeof attributes?.href === "string"
    ) {
      const linkId = attributes.href.match(/[?&]message_id=([^&]+)/)?.[1];
      if (linkId && !entry.linkId) entry.linkId = linkId;
    }
    if (entry && path.length === 4 && path[2] === "author" && name === "email")
      entry.emails.push("");
  });
  function append(text) {
    if (meta && !entry && path.length === 2) {
      const key = path.at(-1);
      if (key === "title") meta.title = (meta.title ?? "") + text;
      else if (key === "modified")
        meta.feedModified = (meta.feedModified ?? "") + text;
      return;
    }
    if (!entry || !target) return;
    const key = path.at(-1);
    if (
      path.length === 3 &&
      [
        "id",
        "title",
        "summary",
        "issued",
        "published",
        "modified",
        "updated",
      ].includes(key)
    )
      entry[key] = (entry[key] ?? "") + text;
    else if (
      path.length === 4 &&
      path[2] === "author" &&
      key === "email" &&
      entry.emails.length
    )
      entry.emails[entry.emails.length - 1] += text;
  }
  parser.on("text", append);
  parser.on("cdata", append);
  parser.on("closetag", () => {
    if (path.length === 2 && entry) {
      if (target) accept();
      entry = null;
    }
    path.pop();
  });
  parser.write(xml).close();
  if (!valid) throw new Error("No Gmail feed");
  return [...newest.values()].map((item) => {
    const count =
      subjectCounts.get(item.host + "\0" + (item.subjectHash ?? ""))?.size ?? 1;
    return count > 1 ? { ...item, feedCount: count } : item;
  });
}

let status = "unknown",
  retryAt = 0,
  accounts = null,
  lastCheck = null,
  lastUnread = 0,
  lastClockNow = 0;

export function feedStatus() {
  return status;
}

export function feedInfo() {
  return {
    status,
    accounts: accounts?.length ?? 0,
    unread: lastUnread,
    check: lastCheck,
    clockNow: lastClockNow,
  };
}

export function resetFeed() {
  status = "unknown";
  retryAt = 0;
  accounts = null;
  lastCheck = null;
  lastUnread = 0;
  lastClockNow = 0;
}

async function fetchFeedOnce(targetUrl, settings, target) {
  const result = await fetch(targetUrl, {
    credentials: "include",
    cache: "no-store",
    redirect: "error",
    referrerPolicy: "no-referrer",
    signal: AbortSignal.timeout(3500),
  });
  if (!result.ok || Number(result.headers.get("content-length")) > limit) {
    if (result.status === 429) retryAt = Date.now() + 60000;
    throw new Error("Gmail unavailable");
  }
  const serverDate = Date.parse(result.headers?.get?.("date"));
  const localNow = Date.now();
  const clockNow =
    Number.isFinite(serverDate) &&
    serverDate > localNow &&
    serverDate - localNow <= 120000
      ? serverDate
      : localNow;
  const meta = { title: "", entries: 0, checks: new Set() };
  const items = parseFeed(await result.text(), settings, target, clockNow, meta);
  return { items, meta, clockNow };
}

function mergeItems(byHost, items) {
  for (const item of items) {
    const prior = byHost.get(item.host);
    if (prior?.received > item.received) continue;
    if (prior?.received === item.received) {
      if (prior.code && item.code && prior.code === item.code) {
        if ((item.feedCount ?? 1) > (prior.feedCount ?? 1)) {
          byHost.set(item.host, { ...prior, feedCount: item.feedCount });
        }
        continue;
      }
      const subjectHash = item.subjectHash ?? prior.subjectHash;
      const feedCount = Math.max(prior.feedCount ?? 1, item.feedCount ?? 1);
      byHost.set(item.host, {
        host: item.host,
        received: item.received,
        feed: true,
        blocked: true,
        ...(item.entryHash && item.entryHash === prior.entryHash
          ? { entryHash: item.entryHash }
          : {}),
        ...(subjectHash ? { subjectHash } : {}),
        ...(feedCount > 1 ? { feedCount } : {}),
      });
      continue;
    }
    byHost.set(item.host, item);
  }
}

export async function checkFeed(settings, target, force = false) {
  if (!settings.enabled || (!force && Date.now() < retryAt)) return [];

  const byHost = new Map();
  const checks = new Set();
  let totalEntries = 0;
  let maxClockNow = Date.now();

  if (!accounts || force) {
    let res0;
    try {
      res0 = await fetchFeedOnce(feedUrl(0), settings, target);
    } catch {
      status = "unavailable";
      accounts = null;
      lastCheck = null;
      lastUnread = 0;
      retryAt = Math.max(retryAt, Date.now() + 15000);
      return [];
    }
    const discovered = [0];
    totalEntries += res0.meta.entries ?? 0;
    maxClockNow = Math.max(maxClockNow, res0.clockNow);
    mergeItems(byHost, res0.items);
    for (const c of res0.meta.checks) checks.add(c);
    const seenTitles = new Set(res0.meta.title ? [res0.meta.title] : []);

    for (let i = 1; i <= 4; i++) {
      try {
        const res = await fetchFeedOnce(feedUrl(i), settings, target);
        if (res.meta.title && seenTitles.has(res.meta.title)) break;
        discovered.push(i);
        if (res.meta.title) seenTitles.add(res.meta.title);
        totalEntries += res.meta.entries ?? 0;
        maxClockNow = Math.max(maxClockNow, res.clockNow);
        mergeItems(byHost, res.items);
        for (const c of res.meta.checks) checks.add(c);
      } catch {
        break;
      }
    }
    accounts = discovered;
  } else {
    let anyOk = false;
    for (const acct of accounts) {
      try {
        const res = await fetchFeedOnce(feedUrl(acct), settings, target);
        anyOk = true;
        totalEntries += res.meta.entries ?? 0;
        maxClockNow = Math.max(maxClockNow, res.clockNow);
        mergeItems(byHost, res.items);
        for (const c of res.meta.checks) checks.add(c);
      } catch {
        if (acct === 0 && !anyOk) {
          status = "unavailable";
          accounts = null;
          lastCheck = null;
          lastUnread = 0;
          retryAt = Math.max(retryAt, Date.now() + 15000);
          return [];
        }
      }
    }
    if (!anyOk) {
      status = "unavailable";
      accounts = null;
      lastCheck = null;
      lastUnread = 0;
      retryAt = Math.max(retryAt, Date.now() + 15000);
      return [];
    }
  }

  if (target && byHost.size === 0) {
    for (const label of ["%5Esmartlabel_notification", "unread"]) {
      for (const acct of accounts) {
        try {
          const res = await fetchFeedOnce(
            feedUrl(acct, label),
            settings,
            target,
          );
          maxClockNow = Math.max(maxClockNow, res.clockNow);
          mergeItems(byHost, res.items);
          for (const c of res.meta.checks) checks.add(c);
        } catch {
          /* Ignore secondary label feed failures. */
        }
      }
      if (byHost.size > 0) break;
    }
  }

  status = "available";
  retryAt = 0;
  lastClockNow = maxClockNow;
  lastUnread = totalEntries;
  lastCheck = target
    ? ([
        "found",
        "blocked",
        "thread",
        "no_hint",
        "old",
        "future",
        "multiple",
        "date",
      ].find((stage) => checks.has(stage)) ??
      (totalEntries > 0 ? "none" : "empty"))
    : null;
  return [...byHost.values()];
}
