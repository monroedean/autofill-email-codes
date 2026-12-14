import { GMAIL, formatAge, request } from "../lib/messages.js";
const el = (id) => document.getElementById(id);
const states = {
  ready: "Gmail connected",
  closed: "Gmail is closed",
  reload: "Reload Gmail to connect",
  empty: "Open your inbox in Gmail",
};
let status,
  timer,
  noticeTimer,
  refreshSeq = 0,
  busy = false;

function syncActions() {
  el("actions").hidden = el("copy").hidden && el("open").hidden;
}

function showNotice(text, isError = false) {
  clearTimeout(noticeTimer);
  const notice = el("notice");
  notice.textContent = text || "";
  notice.classList.toggle("is-error", Boolean(text && isError));
  if (text && !isError) {
    noticeTimer = setTimeout(() => {
      notice.textContent = "";
      notice.classList.remove("is-error");
    }, 2500);
  }
}

function setHintOffer(host, received, timeStr) {
  const age = formatAge(received);
  const lead = document.createTextNode(
    host + (age ? " · " + age : "") + " · ",
  );
  const span = document.createElement("span");
  span.className = "timer";
  span.textContent = timeStr + " left";
  el("hint").replaceChildren(lead, span);
}

function applySwitchState(enabled) {
  const active = Boolean(enabled);
  const activeBtn = el("activeBtn");
  const pausedBtn = el("pausedBtn");
  activeBtn.classList.toggle("selected", active);
  pausedBtn.classList.toggle("selected", !active);
  activeBtn.setAttribute("aria-pressed", String(active));
  pausedBtn.setAttribute("aria-pressed", String(!active));
  document.body.classList.toggle("is-paused", !active);
  if (status && !busy) {
    activeBtn.disabled = false;
    pausedBtn.disabled = false;
  }
}

function countdown() {
  if (!status?.offer) return;
  const remaining = Math.ceil((status.offer.expires - Date.now()) / 1000);
  if (remaining > 0) {
    const timeStr =
      Math.floor(remaining / 60) +
      ":" +
      String(remaining % 60).padStart(2, "0");
    setHintOffer(status.offer.host, status.offer.received, timeStr);
    el("copyTimer").textContent = timeStr;
    if (!busy) {
      el("copySep").hidden = false;
      el("copyTimer").hidden = false;
    }
  } else {
    clearInterval(timer);
    el("copy").hidden = true;
    syncActions();
    el("hint").textContent = status.ambiguous
      ? "Multiple senders match — check Gmail"
      : status.base
        ? "Auto-matching codes from " + status.base
        : "This site has no matchable domain";
  }
}

async function refresh(probe = true, force = false) {
  const seq = ++refreshSeq;
  const next = await request("status", {
    probe,
    ...(force ? { force: true } : {}),
  });
  if (seq !== refreshSeq) return;
  const {
    settings,
    current,
    gmail,
    feed,
    feedCheck,
    feedUnread,
    feedAccounts,
    needsReconnect: nextReconnect,
    waiting,
    offer,
    base,
    ambiguous,
  } = next;
  const enabled = settings.enabled;
  const hostname = current && new URL(current).hostname;
  const needsReconnect =
    typeof nextReconnect === "boolean"
      ? nextReconnect
      : Boolean(
          enabled &&
            gmail !== "ready" &&
            (feed === "unavailable" ||
              (feed !== "available" &&
                (gmail === "reload" || gmail === "empty"))),
        );
  status = next;
  let statusText = states[gmail];
  let connected = false;
  let showOpen = gmail === "closed";
  if (!enabled) {
    statusText = "Watching paused";
    showOpen = false;
  } else if (gmail === "ready") {
    statusText = "Gmail connected";
    connected = true;
    showOpen = false;
  } else if (feed === "available") {
    statusText =
      "Gmail connected in background" +
      (feedAccounts > 1 ? " (" + feedAccounts + " accounts)" : "");
    connected = true;
    showOpen = Boolean(waiting && gmail === "closed");
  } else if (needsReconnect) {
    statusText = "Action required · Reconnect Gmail";
    showOpen = false;
  } else if (gmail === "closed" && feed === "unknown") {
    statusText = "Connecting to Gmail…";
    showOpen = true;
  } else if (gmail === "closed" && feed === "unavailable") {
    statusText = "Sign in to Gmail or open it";
    showOpen = true;
  }
  el("gmail").textContent = statusText;
  el("lamp").classList.toggle("on", connected);
  el("statusChip").classList.toggle("is-warn", enabled && !connected);
  el("statusChip").classList.toggle("is-action", needsReconnect);
  el("warnIcon").toggleAttribute("hidden", !needsReconnect);
  applySwitchState(enabled);
  el("site").textContent = hostname || "Open a website";
  clearInterval(timer);
  const activeSite = Boolean(enabled && current && base);
  el("reconnectGuide").hidden = !needsReconnect;
  if (needsReconnect) {
    if (gmail === "reload") {
      el("reconnectLead").textContent = "Reload";
      el("reconnectTail").textContent = "to reconnect";
    } else if (gmail === "empty") {
      el("reconnectLead").textContent = "Open your inbox at";
      el("reconnectTail").textContent = "";
    } else {
      el("reconnectLead").textContent = "Open";
      el("reconnectTail").textContent = "and sign in";
    }
    el("hint").hidden = true;
  } else {
    el("hint").hidden = false;
    if (!enabled) {
      el("hint").textContent = "Resume to watch Gmail for new codes";
    } else if (!current) {
      el("hint").textContent = "Open an HTTPS sign-in page to autofill codes";
    } else if (ambiguous) {
      el("hint").textContent = "Multiple senders match — check Gmail";
    } else if (!base) {
      el("hint").textContent = "This site has no matchable domain";
    } else if (!offer) {
      el("hint").textContent = "Auto-matching codes from " + base;
    }
  }
  const checks = {
    thread: "Open the conversation in Gmail and expand the newest message.",
    found: "Matching email detected",
    multiple: "Open the individual message in Gmail",
    none: "No matching sender visible",
    inactive: "Reload the Gmail tab",
    date: "Unrecognized email date",
    missing: "Missing email timestamp",
    old: "No recent matching email",
    preview: "Open the email to show its text",
    unclear: "No clear code in the preview",
  };
  const fields = {
    ready: "Code field ready",
    covered: "Code field covered",
    absent: "No empty code field found",
    shown: "Fill button visible",
    waiting: "Waiting for the newest message",
    stale: "Older code hidden — request a fresh code",
    offline: "Reload this sign-in page",
  };
  const feedNotes = {
    blocked: "Code not in preview — open the email in Gmail",
    thread: "Grouped conversation — open the newest message in Gmail",
    no_hint: "Matching sender found, no code phrase detected",
    old: "Matching unread email is older than 1 minute",
    future: "Matching email timestamp is ahead of your system clock",
    multiple: "Multiple senders in email — open it in Gmail",
    none: "No matching unread email (" + (feedUnread ?? 0) + " unread)",
    empty: "No unread emails in Gmail",
  };
  const mailNote = offer
    ? "Matching email detected"
    : waiting
      ? !next.check && feedCheck === "blocked"
        ? feedNotes.blocked
        : "Open the newest message in Gmail to show its text"
      : next.check
        ? checks[next.check]
        : feed === "available"
          ? (feedNotes[feedCheck] ?? "Checking unread Gmail automatically")
          : feed === "unavailable"
            ? "Background Gmail unavailable"
            : null;
  const diagText =
    activeSite && !needsReconnect
      ? [mailNote, fields[next.field]].filter(Boolean).join(" · ")
      : "";
  el("diagnostics").textContent = diagText;
  el("diagnostics").hidden = !diagText;
  el("copy").hidden = !(activeSite && offer);
  el("open").hidden = !showOpen;
  syncActions();
  if (activeSite && offer) {
    countdown();
    timer = setInterval(countdown, 1000);
  }
}

async function setEnabled(nextEnabled) {
  if (busy || !status || status.settings.enabled === nextEnabled) return;
  busy = true;
  refreshSeq++;
  const clickedBtn = nextEnabled ? el("activeBtn") : el("pausedBtn");
  applySwitchState(nextEnabled);
  el("activeBtn").disabled = true;
  el("pausedBtn").disabled = true;
  clickedBtn.setAttribute("aria-busy", "true");
  el("gmail").textContent = nextEnabled ? "Resuming…" : "Pausing…";
  if (!nextEnabled) el("lamp").classList.remove("on");
  el("statusChip").classList.remove("is-warn", "is-action");
  el("warnIcon").toggleAttribute("hidden", true);
  showNotice("");
  try {
    await request("toggleGlobal", { enabled: nextEnabled });
    await refresh(false);
    showNotice(nextEnabled ? "Watching resumed." : "Watching paused.");
  } catch (error) {
    await refresh(false).catch(() => {});
    showNotice(error.message, true);
  } finally {
    busy = false;
    clickedBtn.removeAttribute("aria-busy");
    el("activeBtn").disabled = false;
    el("pausedBtn").disabled = false;
    if (status?.settings?.enabled) {
      void refresh(true).catch(() => {});
    }
  }
}

el("activeBtn").onclick = () => void setEnabled(true);
el("pausedBtn").onclick = () => void setEnabled(false);

el("copy").onclick = async () => {
  if (busy || !status?.offer) return;
  busy = true;
  refreshSeq++;
  const copyBtn = el("copy");
  copyBtn.disabled = true;
  copyBtn.setAttribute("aria-busy", "true");
  el("copyLabel").textContent = "Copying…";
  el("copySep").hidden = true;
  el("copyTimer").hidden = true;
  showNotice("");
  try {
    const code = await request("copy", {
      origin: status.current,
      id: status.offer.id,
    });
    await refresh(false);
    if (!code) {
      showNotice("Check the newest message in Gmail, then try again.", true);
    } else {
      try {
        await navigator.clipboard.writeText(code);
        showNotice("Copied. The code stays on your clipboard until replaced.");
      } catch {
        showNotice(
          "Clipboard blocked. Request a new code and use Fill code.",
          true,
        );
      }
    }
  } catch (error) {
    await refresh(false).catch(() => {});
    showNotice(error.message, true);
  } finally {
    busy = false;
    copyBtn.disabled = false;
    copyBtn.removeAttribute("aria-busy");
    el("copyLabel").textContent = "Copy code";
    el("copySep").hidden = false;
    el("copyTimer").hidden = false;
    if (status?.offer && !el("copy").hidden) countdown();
    if (status?.settings?.enabled) {
      void refresh(true).catch(() => {});
    }
  }
};

el("open").onclick = () => chrome.tabs.create({ url: GMAIL });
el("gmailLink").onclick = (event) => {
  event.preventDefault();
  void chrome.tabs.create({ url: GMAIL });
};

function update(probe = false) {
  if (!busy) {
    void refresh(probe).catch((error) => {
      showNotice(error.message, true);
    });
  }
}

chrome.storage.onChanged.addListener(() => update(false));
void refresh(false)
  .then(() => !busy && refresh(true, true))
  .catch((error) => {
    showNotice(error.message, true);
  });
setInterval(() => update(true), 4000);
