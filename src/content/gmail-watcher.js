import { request } from "../lib/messages.js";
import { ROW, MESSAGE, collectMessages } from "../lib/gmail.js";

function watchInbox() {
  const selector = ROW + ", " + MESSAGE;
  let config,
    timer,
    generation = 0;
  const observer = new MutationObserver((changes) => {
    const relevant = changes.some((change) => {
      const target =
        change.target.nodeType === 1
          ? change.target
          : change.target.parentElement;
      if (target?.closest(selector)) return true;
      return [...change.addedNodes, ...change.removedNodes].some(
        (node) =>
          node instanceof Element &&
          (node.matches(selector) || node.querySelector(selector)),
      );
    });
    if (!relevant) return;
    // Hidden tabs may throttle timers. The observer already batches mutations.
    if (document.hidden) rescan();
    else if (!timer) timer = setTimeout(rescan, 180);
  });

  function snapshot(rule, report) {
    if (
      !config?.senders.length ||
      (rule && !config.senders.includes("*") && !config.senders.includes(rule))
    )
      return [];
    return collectMessages(
      document,
      rule ? [rule] : config.senders,
      config.minutes,
      Date.now(),
      report,
    );
  }

  function publish(items) {
    if (items.length)
      void request("inbox", { items }).catch(() => {
        if (!chrome.runtime?.id) stop();
      });
  }

  function rescan() {
    clearTimeout(timer);
    timer = null;
    publish(snapshot());
  }

  function stop() {
    config = null;
    observer.disconnect();
    clearTimeout(timer);
    timer = null;
  }

  async function configure() {
    const version = ++generation;
    stop();
    const next = await request("watch");
    if (version !== generation) return;
    config = next;
    if (!config.senders.length) return;
    observer.observe(document, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: [
        "email",
        "title",
        "data-time",
        "datetime",
        "data-thread-id",
        "data-message-count",
        "data-legacy-last-message-id",
        "data-legacy-last-non-draft-message-id",
        "data-legacy-message-id",
        "data-message-id",
        "class",
      ],
    });
    rescan();
  }

  chrome.runtime.onMessage.addListener(({ type, rule }, _, respond) => {
    if (type === "configure") void configure().catch(stop);
    if (type === "rescan") {
      if (config) rescan();
      else void configure().catch(stop);
      respond(true);
    }
    if (type === "latest") {
      // The worker is already processing a click. Reply directly instead
      // of waiting for an inbox message in the same serialized queue.
      respond({ items: snapshot(rule) });
    }
    if (type === "ping") {
      const checks = new Set();
      const items = rule ? snapshot(rule, (stage) => checks.add(stage)) : [];
      publish(items);
      const check = items[0]?.blocked
        ? "thread"
        : ([
            "found",
            "unclear",
            "preview",
            "date",
            "missing",
            "old",
            "multiple",
          ].find((stage) => checks.has(stage)) ?? "none");
      respond({
        ready: !!document.querySelector(selector),
        check:
          config?.senders.includes("*") || config?.senders.includes(rule)
            ? check
            : "inactive",
      });
    }
  });
  document.addEventListener("visibilitychange", rescan);
  window.addEventListener("pageshow", rescan);
  void configure().catch(stop);
}

if (!globalThis.otpInbox) {
  globalThis.otpInbox = true;
  watchInbox();
}
