// Accept one unambiguous numeric code close to a sign-in phrase.
const hint =
  /\b(?:verification|security|authentication|confirmation|login|log[ -]?in|sign[ -]?in|access|temporary|single[ -]?use|(?:[4-8]|four|five|six|seven|eight)[ -]?digit)\s+(?:code|pin|passcode)\b|\b(?:otp|2fa|passcode|one[ -]?time (?:password|code|pin))\b|\byour (?:[\w.-]+ ){0,2}code (?:is|to sign in)\b|\b(?:enter|use)\s+(?:this\s+|the\s+)?code\b/i;
const unrelated =
  /\b(?:invoice|tracking|receipt|postal|zip|coupon|discount|promo|cvv|cvc|shipping|gift card|promo code|phone number)\b|(?<!\bin\s)\border\b|[$€£]/i;

export function mentionsCode(text) {
  return hint.test(text);
}

export function extractOtp(email, windowMs = 300000, now = Date.now()) {
  if (!email?.receivedAt) return null;
  const received = new Date(email.receivedAt).getTime();
  if (
    !Number.isFinite(received) ||
    received > now ||
    now - received >= windowMs
  )
    return null;

  const subject = email.subject ?? "";
  const windowBefore = hint.test(subject) ? 180 : 70;
  const text = (subject + "\n" + (email.bodyText ?? "")).slice(0, 1500);
  if (!hint.test(text) || unrelated.test(text)) return null;
  const candidates = new Set();
  for (const match of text.matchAll(/\b(?:\d{3}[ -]\d{3}|\d{4,8})\b/g)) {
    const start = match.index;
    const end = start + match[0].length;
    const before = text.slice(Math.max(0, start - windowBefore), start);
    const after = text.slice(end, end + 55);
    if (!hint.test(before) && !hint.test(after)) continue;
    if (
      /(?:\+|\d[ .-]|https?:\/\/\S*|\/|:)\d*$/.test(
        before.replace(/:\s*$/, " "),
      ) ||
      /^(?:[ .-]\d|:\d|\/\d)/.test(after)
    )
      continue;
    candidates.add(match[0].replace(/\D/g, ""));
  }
  if (candidates.size !== 1) return null;
  const [code] = candidates;
  return {
    code,
    confidence: hint.test(subject) ? 0.95 : 0.8,
    expiresAt: new Date(received + windowMs).toISOString(),
  };
}
