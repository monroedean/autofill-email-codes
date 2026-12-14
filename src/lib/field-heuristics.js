const hint =
  /(?:\botp\b|otp(?:input|code)|one[-_ ]?time|(?:verification|verify|auth(?:entication)?|security|confirmation|login|access|email|sign[- ]?in)[-_ ]?(?:code|pin)|passcode|2fa|mfa)/i;
const exclude =
  /(?:postal|zip|promo|discount|coupon|gift.card|credit.card|card.security|cvv|cvc|cc-csc|password|phone.number)/i;

const digitWords = ["four", "five", "six", "seven", "eight"];
function statedLength(text) {
  const number = text.match(
    /\b([4-8]|four|five|six|seven|eight)[\s\u2010-\u2013-]+digit\s+(?:code|passcode)\b/i,
  )?.[1];
  if (!number) return null;
  return Number(number) || digitWords.indexOf(number.toLowerCase()) + 4;
}

function available(input) {
  if (
    !["text", "number", "tel"].includes(input.type) ||
    input.readOnly ||
    input.matches(":disabled") ||
    input.closest('[hidden], [inert], [aria-hidden="true"]')
  )
    return false;
  if (
    input.checkVisibility &&
    !input.checkVisibility({ opacityProperty: true, visibilityProperty: true })
  )
    return false;
  for (let node = input; node; node = node.parentElement) {
    const style = getComputedStyle(node);
    if (
      style.display === "none" ||
      style.visibility !== "visible" ||
      style.opacity === "0"
    )
      return false;
  }
  return true;
}

function description(input) {
  return [
    input.name,
    input.id,
    input.placeholder,
    input.autocomplete,
    input.getAttribute("aria-label"),
    ...Array.from(input.labels || [], (label) => label.textContent),
    ...(input.getAttribute("aria-labelledby") || "")
      .split(/\s+/)
      .map((id) => input.ownerDocument.getElementById(id)?.textContent),
  ]
    .filter(Boolean)
    .join(" ");
}

export function findTarget(doc, length) {
  const candidates = [];
  const groups = new Map();
  for (const input of doc.querySelectorAll("input")) {
    if (!["text", "number", "tel"].includes(input.type)) continue;
    const text = description(input);
    if (exclude.test(text)) continue;
    const digits = statedLength(text);
    if (digits && length && digits !== length) continue;
    const numericCode =
      /\bcode\b/i.test(text) &&
      input.inputMode === "numeric" &&
      input.maxLength >= 4 &&
      input.maxLength <= 8;
    const otp = input.autocomplete.split(" ").includes("one-time-code");
    if (
      input.maxLength === 1 &&
      (otp ||
        input.inputMode === "numeric" ||
        ["tel", "number"].includes(input.type) ||
        hint.test(text))
    ) {
      const parent =
        input.closest('[role="group"], fieldset') || input.parentElement;
      if (!groups.has(parent)) groups.set(parent, []);
      groups.get(parent).push(input);
    } else if (
      (otp || digits || numericCode || hint.test(text)) &&
      input.maxLength !== 1 &&
      (!length ||
        ((input.maxLength < 0 || length <= input.maxLength) &&
          length >= input.minLength)) &&
      available(input)
    ) {
      candidates.push({ field: input, group: null, score: otp ? 10 : 5 });
    }
  }
  for (const [parent, group] of groups) {
    if (
      group.length < 4 ||
      group.length > 8 ||
      (length && length !== group.length)
    )
      continue;
    const label = [
      parent.getAttribute("aria-label"),
      parent.closest("form")?.querySelector("label,legend,h1,h2")?.textContent,
      ...group.map(description),
    ].join(" ");
    const digits = statedLength(label);
    if (
      (digits ? digits !== group.length : !hint.test(label)) ||
      exclude.test(label) ||
      !group.every(available)
    )
      continue;
    candidates.push({ field: group[0], group, score: 8 });
  }
  for (const target of candidates) {
    if (
      target.field === doc.activeElement ||
      target.group?.includes(doc.activeElement)
    )
      target.score += 20;
  }
  return candidates.sort((a, b) => b.score - a.score)[0] ?? null;
}

export function findOtpField(doc) {
  return findTarget(doc)?.field ?? null;
}
