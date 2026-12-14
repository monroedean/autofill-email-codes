import { domain } from "./messages.js";
import { extractOtp, mentionsCode } from "./otp-extractor.js";

export const ROW = 'tr.zA, tr[role="row"]';
export const BODY = ".a3s";
export const MESSAGE = ".adn, .kv, [data-legacy-message-id]";

// Gmail can put the first message's preview next to the thread's last date.
// A conversation count is evidence of a resend, never evidence of its digits.
function conversationSize(row) {
  const badge =
    row.querySelector(".bx0, [data-message-count]") ??
    Array.from(row.querySelectorAll(".yW span")).find((node) =>
      /^\s*\(?\d+\)?\s*$/.test(node.textContent),
    );
  const label =
    badge?.getAttribute("data-message-count") ??
    row.getAttribute("data-message-count") ??
    badge?.textContent ??
    row.querySelector(".yW")?.textContent ??
    "";
  const count = Number(
    label.trim().match(/(?:^|\s|\()([1-9]\d{0,3})\)?$/)?.[1],
  );
  if (count > 1) return count;
  const first = row
    .querySelector("[data-legacy-thread-id]")
    ?.getAttribute("data-legacy-thread-id");
  const last =
    row.querySelector("[data-legacy-last-message-id]")?.dataset
      .legacyLastMessageId ??
    row.querySelector("[data-legacy-last-non-draft-message-id]")?.dataset
      .legacyLastNonDraftMessageId;
  return first && last && first !== last ? 2 : 1;
}

function messageText(body) {
  if (!body) return "";
  if (!body.querySelector("blockquote,.gmail_quote,.gmail_extra"))
    return body.textContent;
  const copy = body.cloneNode(true);
  for (const quoted of copy.querySelectorAll(
    "blockquote,.gmail_quote,.gmail_extra",
  ))
    quoted.remove();
  return copy.textContent;
}

export function gmailTime(element) {
  if (!element) return null;
  const raw =
    element.getAttribute("data-time") ||
    element.getAttribute("datetime") ||
    element.title;
  if (!raw) return null;
  if (/^\d{13}$/.test(raw)) return Number(raw);
  const text = raw
    .replace(/[\u00a0\u202f]/g, " ")
    .replace(/\s*\([^)]*\)\s*$/, "")
    .replace(/,?\s+at\s+/i, " ");
  if (!/\b20\d\d\b/.test(text) || !/\d{1,2}:\d{2}/.test(text)) return null;
  const time = Date.parse(text);
  return Number.isFinite(time) ? time : null;
}

export function readMessage(
  element,
  senders,
  minutes,
  now = Date.now(),
  report = () => {},
  position = 0,
) {
  const row = element.matches(ROW);
  const wrapper = row
    ? element
    : (element.closest(".adn") ?? element.closest(MESSAGE));
  if (!wrapper || wrapper.closest('[contenteditable="true"], .a3s'))
    return null;
  const sendersInRow = wrapper.querySelectorAll(row ? "[email]" : ".gD[email]");
  // Gmail can render the same sender more than once in a conversation.
  const addresses = new Set(
    Array.from(sendersInRow, (sender) =>
      sender.getAttribute("email").trim().toLowerCase(),
    ),
  );
  // Narrow the inbox scan before parsing message text. The worker checks
  // public suffixes and the destination again before accepting any result.
  const host = Array.from(addresses, (address) =>
    domain(address.match(/^[^\s@]+@([^\s@]+)$/)?.[1]),
  ).find(
    (host) =>
      host &&
      senders.some(
        (rule) =>
          rule === "*" ||
          rule === host ||
          (rule.startsWith("*.") &&
            (host === rule.slice(2) || host.endsWith(rule.slice(1)))),
      ),
  );
  if (!host) return null;
  if (addresses.size !== 1) {
    report("multiple");
    return null;
  }
  const received = gmailTime(
    wrapper.querySelector(
      row
        ? "td.xW [title], td.xW [data-time], time[datetime]"
        : ".g3[title], .g3[data-time], time[datetime]",
    ),
  );
  if (!received) {
    report(
      wrapper.querySelector(".xW [title],.g3[title]") ? "date" : "missing",
    );
    return null;
  }
  const windowMs = minutes * 60000;
  const effectiveWindowMs =
    received % 60000 === 0 ? windowMs + 59000 : windowMs;
  if (received > now || now - received >= effectiveWindowMs) {
    report("old");
    return null;
  }
  const subject = row
    ? wrapper.querySelector(".bog, [data-thread-id]")
    : wrapper.closest('[role="main"]')?.querySelector("h2.hP");
  const snippet = row
    ? wrapper.querySelector(".y2")
    : wrapper.querySelector(BODY);
  const bodyText = messageText(snippet);
  const subjectText = subject?.textContent ?? "";
  const thread = row ? conversationSize(wrapper) : 1;
  const verification = mentionsCode(subjectText + "\n" + bodyText);
  if (thread > 1 && verification) {
    report("thread");
    return { host, received, position: thread, blocked: true };
  }
  // A thread subject is shared. Don't let digits in it override the actual
  // message body, even if a quoted copy of an earlier message is expanded.
  const result = extractOtp(
    {
      subject: row ? subjectText : subjectText.replace(/\d/g, " "),
      bodyText,
      receivedAt: received,
    },
    effectiveWindowMs,
    now,
  );
  if (!result) {
    report(snippet?.textContent ? "unclear" : "preview");
    if (verification && position)
      return { host, received, position, blocked: true };
    return null;
  }
  report("found");
  return {
    host,
    received,
    code: result.code,
    ...(position ? { position } : {}),
  };
}

// Scan the complete conversation together. DOM position breaks timestamp
// ties within a Gmail thread, independently of mutation notification order.
export function collectMessages(
  doc,
  senders,
  minutes,
  now = Date.now(),
  report = () => {},
) {
  const threads = new Map();
  const items = [];
  for (const element of doc.querySelectorAll(ROW + ", " + MESSAGE)) {
    if (element.closest(BODY + ', [contenteditable="true"]')) continue;
    if (element.matches(ROW)) {
      const item = readMessage(element, senders, minutes, now, report);
      if (item) items.push(item);
    } else {
      // Collapsed headers count towards the thread size. Gmail sometimes
      // puts the message ID on an outer wrapper around the actual message.
      if (element.closest(ROW) || element.parentElement?.closest(MESSAGE))
        continue;
      const thread = element.closest('[role="main"]') ?? doc;
      if (!threads.has(thread)) threads.set(thread, []);
      threads.get(thread).push(element.querySelector(".adn") ?? element);
    }
  }
  for (const messages of threads.values()) {
    const visible = messages.map((element, index) =>
      readMessage(element, senders, minutes, now, report, index + 1),
    );
    // A header may arrive before Gmail renders its sender, date or body.
    // Never expose an earlier code while the last message is incomplete.
    if (!visible.at(-1)) {
      for (const item of visible) {
        if (item)
          items.push({
            host: item.host,
            received: item.received,
            position: messages.length,
            blocked: true,
          });
      }
    } else items.push(...visible.filter(Boolean));
  }
  const seen = new Set();
  return items
    .sort(
      (a, b) =>
        b.received - a.received ||
        (b.position ?? 0) - (a.position ?? 0) ||
        Number(!!a.blocked) - Number(!!b.blocked),
    )
    .filter(({ host }) => {
      if (seen.has(host)) return false;
      seen.add(host);
      return true;
    })
    .slice(0, 50);
}
