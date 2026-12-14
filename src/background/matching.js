import { getDomain } from "tldts";
import { domain, site } from "../lib/messages.js";

// A public suffix can contain several labels. Treat hosted tenants such as
// alice.github.io and bob.github.io as separate sites too.
export function baseDomain(host) {
  return domain(host) && getDomain(host, { allowPrivateDomains: true });
}

export function targetFor(url) {
  const origin = site(url);
  if (!origin) return null;
  const base = baseDomain(new URL(origin).hostname);
  return base ? { origin, base } : null;
}

export function matchesTarget(target, host) {
  return Boolean(
    target?.base &&
      host &&
      domain(host) === host &&
      baseDomain(host) === target.base,
  );
}

export function sitePatterns(base) {
  return base ? ["https://" + base + "/*", "https://*." + base + "/*"] : [];
}
