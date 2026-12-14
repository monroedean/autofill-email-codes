export const GMAIL = "https://mail.google.com";
export const CODE_WINDOW_MS = 60000;
export const PRE_FIELD_GRACE_MS = 35000;
export const DEFAULT_SETTINGS = {
  enabled: true,
};
export const pattern = (origin) => origin + "/*";

export function isFreshForField(received, since, isFeed = false) {
  if (!Number.isSafeInteger(since) || since <= 0) return true;
  if (!Number.isSafeInteger(received)) return false;
  const cutoff = since - PRE_FIELD_GRACE_MS;
  const effectiveCutoff =
    !isFeed && received % 60000 === 0
      ? Math.floor(cutoff / 60000) * 60000
      : cutoff;
  return received >= effectiveCutoff;
}

export function formatAge(received, now = Date.now()) {
  if (!Number.isFinite(received)) return "";
  const seconds = Math.max(0, Math.floor((now - received) / 1000));
  if (seconds < 5) return "just now";
  if (seconds < 60) return seconds + "s ago";
  return Math.floor(seconds / 60) + "m ago";
}

export function shortHash(text) {
  if (typeof text !== "string" || !text) return null;
  let a = 0x811c9dc5;
  let b = 0x9e3779b1;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    a = Math.imul(a ^ code, 0x01000193) >>> 0;
    b = Math.imul(b ^ (code + i), 0x85ebca6b) >>> 0;
  }
  return a.toString(16).padStart(8, "0") + b.toString(16).padStart(8, "0");
}

export function domain(value) {
  if (typeof value !== "string") return null;
  const host = value.trim().toLowerCase();
  return host.length <= 253 &&
    /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(host)
    ? host
    : null;
}

export function site(url) {
  try {
    const { protocol, port, origin, hostname } = new URL(url);
    if (protocol === "https:" && !port && origin !== GMAIL && domain(hostname))
      return origin;
  } catch {
    /* Browser pages and missing tab URLs aren't eligible. */
  }
  return null;
}

export async function request(type, data = {}) {
  const result = await chrome.runtime.sendMessage({ type, ...data });
  if (!result?.ok)
    throw new Error(
      result?.error || "Extension unavailable. Reload and try again.",
    );
  return result.value;
}
