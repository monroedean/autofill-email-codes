import { CODE_WINDOW_MS } from "../lib/messages.js";
import { baseDomain } from "./matching.js";

const HASH_RE = /^[0-9a-f]{16}$/;
const validHash = (value) =>
  value === null || (typeof value === "string" && HASH_RE.test(value));

function expiryFor(received, feed) {
  return (
    received + CODE_WINDOW_MS + (!feed && received % 60000 === 0 ? 59000 : 0)
  );
}

// One entry per sender. Keep the time and thread position after consumption so
// scrolling Gmail or restarting the worker can't replay the same email.
export function prune(entries, settings, now) {
  return entries
    .filter((entry) => entry.received + 600000 > now)
    .map((entry) => {
      const expires = Math.min(
        entry.expires ?? 0,
        expiryFor(entry.received, Boolean(entry.feed)),
      );
      if (
        !entry.code ||
        !settings.enabled ||
        expires <= now ||
        !entry.base ||
        baseDomain(entry.host) !== entry.base
      ) {
        return watermark(entry);
      }
      return { ...entry, expires };
    });
}

function watermark({
  host,
  received,
  position,
  blocked,
  feed,
  entryHash,
  subjectHash,
  feedCount,
}) {
  return {
    host,
    received,
    ...(position ? { position } : {}),
    ...(blocked ? { blocked: true } : {}),
    ...(feed ? { feed: true } : {}),
    ...(entryHash ? { entryHash } : {}),
    ...(subjectHash ? { subjectHash } : {}),
    ...(feedCount > 1 ? { feedCount } : {}),
  };
}

export function extractWatermarks(entries, now) {
  return entries
    .filter((entry) => entry && !entry.code && entry.received + 600000 > now)
    .map(watermark);
}

export function mergeEntries(sessionEntries, localWatermarks, settings, now) {
  const entries = prune(
    Array.isArray(sessionEntries) ? sessionEntries : [],
    settings,
    now,
  );
  if (!Array.isArray(localWatermarks)) return entries;
  for (const raw of localWatermarks) {
    if (!raw || typeof raw !== "object") continue;
    const {
      host,
      received,
      position = 0,
      blocked = false,
      feed = false,
      entryHash = null,
      subjectHash = null,
      feedCount = 1,
    } = raw;
    if (
      typeof host !== "string" ||
      !host ||
      host.length > 253 ||
      !Number.isSafeInteger(received) ||
      received > now ||
      received + 600000 <= now ||
      !Number.isSafeInteger(position) ||
      position < 0 ||
      position > 10000 ||
      !Number.isSafeInteger(feedCount) ||
      feedCount < 1 ||
      feedCount > 1000 ||
      typeof blocked !== "boolean" ||
      typeof feed !== "boolean" ||
      !validHash(entryHash) ||
      !validHash(subjectHash)
    )
      continue;
    const mark = watermark({
      host,
      received,
      position,
      blocked,
      feed,
      entryHash,
      subjectHash,
      feedCount,
    });
    const index = entries.findIndex((entry) => entry.host === mark.host);
    if (index === -1) {
      entries.push(mark);
      continue;
    }
    const current = entries[index];
    if (
      mark.received > current.received ||
      (mark.received === current.received &&
        ((mark.position ?? 0) > (current.position ?? 0) ||
          (!current.code && mark.blocked && !current.blocked)))
    ) {
      entries[index] = mark;
    }
  }
  return entries;
}

function sameMinute(precise, minute) {
  return (
    minute % 60000 === 0 && Math.floor(precise / 60000) * 60000 === minute
  );
}

export function addMessages(entries, items, settings, now) {
  if (!settings.enabled) return;
  for (const item of items) {
    const {
      host,
      received,
      code,
      position = 0,
      blocked = false,
      feed = false,
      entryHash = null,
      subjectHash = null,
      feedCount = 1,
    } = item ?? {};
    const base = baseDomain(host);
    if (
      !base ||
      typeof feed !== "boolean" ||
      !Number.isSafeInteger(position) ||
      position < 0 ||
      position > 10000 ||
      !Number.isSafeInteger(feedCount) ||
      feedCount < 1 ||
      feedCount > 1000 ||
      !validHash(entryHash) ||
      !validHash(subjectHash) ||
      typeof blocked !== "boolean" ||
      (blocked !== true &&
        (typeof code !== "string" || !/^\d{4,8}$/.test(code))) ||
      !Number.isSafeInteger(received) ||
      received > now
    )
      continue;
    const index = entries.findIndex((entry) => entry.host === host);
    const prior = entries[index];
    if (prior && !prior.feed && feed && sameMinute(received, prior.received)) {
      continue;
    }
    const resolvedSameMinuteBlock = Boolean(
      prior?.blocked &&
        !feed &&
        !blocked &&
        sameMinute(prior.received, received) &&
        position >= Math.max(1, prior.position ?? 1),
    );
    const domBlocksFeed = Boolean(
      prior?.feed &&
        !feed &&
        blocked &&
        sameMinute(prior.received, received) &&
        (prior.code || prior.blocked || position >= 2),
    );
    const sameMinuteNewerThreadDom = Boolean(
      prior &&
        !feed &&
        !blocked &&
        sameMinute(prior.received, received) &&
        position >= 2 &&
        position > (prior.position ?? 1),
    );
    if (
      prior?.received > received &&
      !resolvedSameMinuteBlock &&
      !domBlocksFeed &&
      !sameMinuteNewerThreadDom
    )
      continue;
    const effectiveReceived =
      (resolvedSameMinuteBlock || domBlocksFeed || sameMinuteNewerThreadDom) &&
      prior.received > received
        ? prior.received
        : received;
    const expires = expiryFor(effectiveReceived, feed);
    if (expires <= now) continue;
    if (
      prior?.received === effectiveReceived &&
      !resolvedSameMinuteBlock &&
      !domBlocksFeed &&
      !sameMinuteNewerThreadDom
    ) {
      if (prior.blocked && !prior.feed && feed) {
        continue;
      }
      if (feed && prior.blocked) {
        continue;
      }
      if (
        prior.feed &&
        !feed &&
        blocked &&
        (prior.code || prior.blocked || position >= 2)
      ) {
        if (prior.blocked && position <= (prior.position ?? 0)) continue;
      } else {
        const previousPosition = prior.position ?? 0;
        if (position < previousPosition) continue;
        if (position === previousPosition) {
          if (blocked || !prior.blocked || position === 0) continue;
        } else if (!prior.code && !prior.blocked && position === 1) {
          // Opening a consumed single-message preview isn't a new delivery.
          continue;
        }
      }
    }
    const collapsedFeedThread = Boolean(
      feed &&
        !blocked &&
        prior?.feed &&
        effectiveReceived > prior.received &&
        ((entryHash && prior.entryHash && entryHash === prior.entryHash) ||
          (subjectHash &&
            prior.subjectHash &&
            subjectHash === prior.subjectHash &&
            feedCount <= (prior.feedCount ?? 1))),
    );
    const effectiveBlocked = blocked || collapsedFeedThread;
    const isDomOverrideOnFeed = Boolean(
      prior?.feed &&
        !feed &&
        blocked &&
        (domBlocksFeed ||
          (prior.received === effectiveReceived &&
            (prior.code || prior.blocked || position >= 2))),
    );
    const effectiveEntryHash =
      entryHash ?? (isDomOverrideOnFeed ? prior.entryHash : null);
    const effectiveSubjectHash =
      subjectHash ?? (isDomOverrideOnFeed ? prior.subjectHash : null);
    const effectiveFeedCount =
      feedCount > 1
        ? feedCount
        : isDomOverrideOnFeed
          ? (prior.feedCount ?? 1)
          : 1;
    const preserveId = Boolean(
      !effectiveBlocked &&
        prior?.received === effectiveReceived &&
        prior.feed &&
        !feed &&
        position === 1 &&
        prior.code === code,
    );
    const record = effectiveBlocked
      ? {
          host,
          received: effectiveReceived,
          ...(position ? { position } : {}),
          blocked: true,
          ...(feed ? { feed: true } : {}),
          ...(effectiveEntryHash ? { entryHash: effectiveEntryHash } : {}),
          ...(effectiveSubjectHash
            ? { subjectHash: effectiveSubjectHash }
            : {}),
          ...(effectiveFeedCount > 1 ? { feedCount: effectiveFeedCount } : {}),
        }
      : {
          id: preserveId ? prior.id : crypto.randomUUID(),
          code,
          received: effectiveReceived,
          expires,
          host,
          base,
          ...(position ? { position } : {}),
          ...(feed ? { feed: true } : {}),
          ...(effectiveEntryHash ? { entryHash: effectiveEntryHash } : {}),
          ...(effectiveSubjectHash
            ? { subjectHash: effectiveSubjectHash }
            : {}),
          ...(effectiveFeedCount > 1 ? { feedCount: effectiveFeedCount } : {}),
        };
    if (index === -1) entries.push(record);
    else entries[index] = record;
  }
}

export function candidates(entries, target) {
  if (!target?.base) return [];
  return entries.filter((entry) => entry.base === target.base && entry.code);
}

export function offer(entries, target) {
  const matches = candidates(entries, target);
  if (matches.length !== 1) return null;
  const [record] = matches;
  const { id, received, expires, host, code, feed } = record;
  return {
    id,
    received,
    expires,
    host,
    length: code.length,
    ...(feed ? { feed: true } : {}),
  };
}

export function consume(entries, target, id, now) {
  if (!id || offer(entries, target)?.id !== id) return null;
  const index = entries.findIndex(
    (entry) =>
      entry.id &&
      entry.id === id &&
      entry.base === target.base &&
      entry.expires > now,
  );
  if (index < 0) return null;
  const record = entries[index];
  entries[index] = watermark(record);
  return record.code;
}
