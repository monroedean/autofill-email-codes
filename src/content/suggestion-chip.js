import {
  formatAge,
  isFreshForField,
  request,
  site,
} from "../lib/messages.js";
import { locateOtpTarget, fillInputs } from "./otp-field-detector.js";

function start() {
  if (!site(location.href)) return;
  let offer,
    dismissedThread,
    host,
    target,
    frame,
    timer,
    ageTimer,
    ageEl,
    fieldReadyAt = null,
    staleOffer = null,
    revision = 0,
    busy = false;
  const observer = new MutationObserver((changes) => {
    if (changes.some((change) => change.target !== host)) schedule();
  });
  const resize = new ResizeObserver(schedule);

  function hide() {
    clearInterval(ageTimer);
    ageTimer = null;
    ageEl = null;
    resize.disconnect();
    host?.remove();
    host = target = null;
  }

  function reset() {
    offer = null;
    clearTimeout(timer);
    cancelAnimationFrame(frame);
    frame = null;
    observer.disconnect();
    hide();
    document.removeEventListener("input", schedule, true);
    document.removeEventListener("focusin", schedule, true);
    document.removeEventListener("keydown", escape, true);
    window.removeEventListener("resize", schedule);
    window.removeEventListener("scroll", schedule, true);
  }

  function escape(event) {
    if (event.isTrusted && event.key === "Escape" && host)
      void act("dismiss", event);
  }

  function schedule() {
    if (offer && !frame) frame = requestAnimationFrame(render);
  }

  function sameInputs(inputs) {
    return (
      inputs &&
      inputs.length === target?.length &&
      inputs.every((input, i) => input === target[i])
    );
  }

  function visible(field) {
    const rect = field.getBoundingClientRect();
    if (
      rect.width < 5 ||
      rect.height < 5 ||
      rect.bottom <= 0 ||
      rect.right <= 0 ||
      rect.top >= innerHeight ||
      rect.left >= innerWidth
    )
      return false;
    const hit = document.elementFromPoint(
      rect.left + rect.width / 2,
      rect.top + rect.height / 2,
    );
    // Some floating labels cover the center until the input is focused.
    return hit === field || hit?.closest("label")?.control === field;
  }

  function trackField(length = offer?.length) {
    const inputs = locateOtpTarget(document, length);
    if (inputs?.every(visible)) {
      if (fieldReadyAt === null) fieldReadyAt = Date.now();
      return inputs;
    }
    if (!inputs && !host?.isConnected) {
      fieldReadyAt = null;
    }
    return null;
  }

  async function act(type, event) {
    if (
      !event.isTrusted ||
      busy ||
      !offer ||
      Date.now() >= offer.expires ||
      !document.hasFocus()
    )
      return;
    if (offer.thread) {
      if (type === "dismiss") {
        dismissedThread = offer.expires;
        reset();
      }
      return;
    }
    if (
      type === "fill" &&
      (!sameInputs(locateOtpTarget(document, offer.length)) ||
        !target.every(visible) ||
        !isFreshForField(offer.received, fieldReadyAt, Boolean(offer.feed)))
    )
      return;
    busy = true;
    const selected = offer;
    const fields = target;
    const since = fieldReadyAt;
    try {
      const code = await request(type, { id: selected.id, since });
      const current = locateOtpTarget(document, selected.length);
      if (
        type === "fill" &&
        code &&
        Date.now() < selected.expires &&
        document.hasFocus() &&
        current?.length === fields.length &&
        fields.every((input, i) => input === current[i] && visible(input))
      ) {
        fillInputs(fields, code);
      }
    } catch {
      /* Fail closed if the extension was reloaded. */
    } finally {
      busy = false;
      void refresh().then(() => void checkField());
    }
  }

  function mount(inputs) {
    hide();
    target = inputs;
    host = document.createElement("div");
    host.style.cssText =
      "all:initial!important;position:fixed!important;z-index:2147483647!important;width:max-content!important;max-width:calc(100vw - 16px)!important";
    const root = host.attachShadow({ mode: "closed" });
    const style = document.createElement("style");
    style.textContent = `
      section{display:flex;align-items:center;padding:4px;border-radius:14px;background:#181615;box-shadow:inset 0 1px 0 rgba(255,255,255,0.06),0 8px 24px rgba(0,0,0,0.45);border:1px solid #2d2926}
      button{border:0;background:none;color:#f5f5f4;font:600 14px/1.3 "Segoe UI",sans-serif;cursor:pointer;border-radius:10px;padding:8px;min-width:0}
      button:hover,button:focus-visible{background:rgba(255,255,255,0.08)}
      button:focus-visible{outline:2px solid #fafaf9}
      .fill{display:flex;align-items:center;gap:10px}
      strong{color:#fafaf9;white-space:nowrap}
      p{color:#f5f5f4;font:600 14px/1.35 "Segoe UI",sans-serif;max-width:220px;margin:4px 8px}
      span{color:#d6d3d1;font-size:12px;text-overflow:ellipsis;overflow:hidden;white-space:nowrap;max-width:190px}
      time{font-size:12px;color:#a8a29e;white-space:nowrap}
    `;
    const section = document.createElement("section");
    const fill = document.createElement("button");
    fill.className = "fill";
    const label = document.createElement("strong");
    label.textContent = "Fill code";
    const sender = document.createElement("span");
    sender.textContent = offer.host;
    ageEl = document.createElement("time");
    const updateAge = () => {
      if (!offer || !ageEl) return;
      const age = formatAge(offer.received);
      ageEl.textContent = age;
      fill.title =
        "Fill on " +
        location.hostname +
        " from " +
        offer.host +
        (age ? " (" + age + ")" : "");
    };
    updateAge();
    fill.append(label, sender, ageEl);
    fill.addEventListener("mousedown", (event) => event.preventDefault());
    fill.addEventListener("click", (event) => void act("fill", event));
    const dismiss = document.createElement("button");
    dismiss.textContent = "×";
    dismiss.setAttribute("aria-label", "Dismiss code");
    dismiss.addEventListener("click", (event) => void act("dismiss", event));
    if (offer.thread) {
      const hint = document.createElement("p");
      hint.setAttribute("role", "status");
      hint.textContent =
        "Multiple codes or hidden text — open the newest message in Gmail to enable Fill.";
      dismiss.setAttribute("aria-label", "Dismiss reminder");
      section.append(hint, dismiss);
    } else {
      section.append(fill, dismiss);
      ageTimer = setInterval(updateAge, 1000);
    }
    root.append(style, section);
    document.documentElement.append(host);
    resize.observe(inputs[0]);
  }

  function render() {
    frame = null;
    if (!offer || offer.expires <= Date.now()) return reset();
    const inputs = trackField(offer.length);
    if (!inputs) return hide();
    if (!isFreshForField(offer.received, fieldReadyAt, Boolean(offer.feed))) {
      staleOffer = {
        stale: true,
        received: offer.received,
        expires: offer.expires,
      };
      reset();
      void checkField();
      return;
    }
    if (!host?.isConnected || !sameInputs(inputs)) mount(inputs);
    let minLeft = Infinity;
    let minTop = Infinity;
    let maxBottom = -Infinity;
    for (const input of inputs) {
      const rect = input.getBoundingClientRect();
      if (rect.left < minLeft) minLeft = rect.left;
      if (rect.top < minTop) minTop = rect.top;
      if (rect.bottom > maxBottom) maxBottom = rect.bottom;
    }
    const gap = 8;
    const margin = 8;
    const left = Math.max(
      margin,
      Math.min(minLeft, innerWidth - host.offsetWidth - margin),
    );
    const below = maxBottom + gap;
    const above = minTop - host.offsetHeight - gap;
    const top =
      below + host.offsetHeight <= innerHeight - margin
        ? Math.max(margin, below)
        : above >= margin
          ? above
          : Math.max(
              margin,
              Math.min(below, innerHeight - host.offsetHeight - margin),
            );
    host.style.setProperty("left", left + "px", "important");
    host.style.setProperty("top", top + "px", "important");
  }

  async function refresh(rescan = false) {
    const isRescan = rescan === true;
    const version = ++revision;
    if (!isRescan) reset();
    if (document.hidden) {
      reset();
      return;
    }
    trackField();
    try {
      const next = await request("offer", {
        rescan: isRescan,
        since: fieldReadyAt,
      });
      if (version !== revision) return;
      if (next?.stale) {
        staleOffer = next;
        reset();
        return;
      }
      staleOffer = null;
      if (
        next &&
        offer &&
        next.id === offer.id &&
        next.received === offer.received &&
        next.thread === offer.thread &&
        next.expires === offer.expires
      )
        return;
      reset();
      if (!next || next.expires <= Date.now()) return;
      if (next.thread && dismissedThread === next.expires) return;
      offer = next;
      timer = setTimeout(reset, next.expires - Date.now());
      observer.observe(document.documentElement, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: [
          "autocomplete",
          "disabled",
          "hidden",
          "readonly",
          "aria-hidden",
          "class",
          "style",
          "type",
          "name",
          "id",
          "inert",
          "maxlength",
          "inputmode",
          "aria-label",
        ],
      });
      document.addEventListener("input", schedule, true);
      document.addEventListener("focusin", schedule, true);
      document.addEventListener("keydown", escape, true);
      window.addEventListener("resize", schedule);
      window.addEventListener("scroll", schedule, true);
      schedule();
    } catch {
      reset();
    }
  }

  // Recover when the inbox recycled a row, or a tab missed the worker's
  // notification. Only a foreground page with an empty code field polls.
  let checking = false;
  async function checkField() {
    if (
      checking ||
      busy ||
      (offer && !offer.thread) ||
      document.hidden ||
      !document.hasFocus()
    )
      return;
    if (!chrome.runtime?.id) {
      clearInterval(retry);
      return;
    }
    if (!document.querySelector("input")) return;
    const inputs = trackField();
    if (!inputs) return;
    checking = true;
    try {
      await refresh(true);
    } finally {
      checking = false;
    }
  }
  const retry = setInterval(checkField, 4000);
  window.addEventListener("focus", checkField);
  document.addEventListener("focusin", checkField);

  chrome.runtime.onMessage.addListener(({ type }, _, respond) => {
    if (type === "fieldStatus") {
      const inputs = locateOtpTarget(document, offer?.length);
      respond(
        host?.isConnected
          ? offer?.thread
            ? "waiting"
            : "shown"
          : !inputs
            ? "absent"
            : !inputs.every(visible)
              ? "covered"
              : staleOffer && staleOffer.expires > Date.now()
                ? "stale"
                : "ready",
      );
    }
    if (type === "refresh") void refresh();
  });
  const reload = () => {
    if (offer || (document.querySelector("input") && trackField())) {
      void refresh().then(() => void checkField());
    }
  };
  window.addEventListener("pageshow", reload);
  document.addEventListener("visibilitychange", reload);
  reload();
}

if (!globalThis.otpSuggestion) {
  globalThis.otpSuggestion = true;
  start();
}
