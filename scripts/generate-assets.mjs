import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { chromium } from "playwright-core";

const rootDir = process.cwd();

const GOOGLE_FONTS = `
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=DM+Sans:ital,opsz,wght@0,9..40,400;0,9..40,500;0,9..40,600;0,9..40,700&family=Instrument+Serif:ital@0;1&family=JetBrains+Mono:wght@500;600&display=swap" rel="stylesheet">
`;

const SVG = {
  lock: `<svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true" style="flex-shrink:0;opacity:0.65"><rect x="3" y="7" width="10" height="7" rx="1.8" stroke="currentColor" stroke-width="1.5"/><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>`,
  back: `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M10 3.5L5.5 8L10 12.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  forward: `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M6 3.5L10.5 8L6 12.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  reload: `<svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M13 8a5 5 0 1 1-1.35-3.42M13 3v2.5h-2.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  close: `<svg width="11" height="11" viewBox="0 0 12 12" fill="none" aria-hidden="true"><path d="M2.75 2.75L9.25 9.25M9.25 2.75L2.75 9.25" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>`,
  externalArrow: `<svg width="10" height="10" viewBox="0 0 12 12" fill="none" aria-hidden="true" style="display:inline-block;vertical-align:-1px;margin-left:2px"><path d="M3.2 8.8L8.8 3.2M4.3 3.2H8.8V7.7" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  warnTriangle: `<svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true" style="flex-shrink:0"><path d="M8 2.2L14.3 13.3H1.7L8 2.2Z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><path d="M8 6.4V9.3" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><circle cx="8" cy="11.4" r="0.8" fill="currentColor"/></svg>`,
  pointer: `<svg width="26" height="28" viewBox="0 0 26 28" fill="none" aria-hidden="true" style="filter:drop-shadow(0 3px 5px rgba(0,0,0,0.28))"><path d="M3 2.5L3 22.5L8.4 17.3L12.1 25.2L15.4 23.6L11.7 15.8L18.8 15.8L3 2.5Z" fill="#181615" stroke="#ffffff" stroke-width="2" stroke-linejoin="round"/></svg>`,
};

const PADLOCK_ARTWORK = `
  <rect x="6" y="6" width="116" height="116" rx="28" fill="#181615" stroke="#2d2926" stroke-width="6" />
  <path d="M44 54V45a20 20 0 0 1 40 0v9" fill="none" stroke="#a8a29e" stroke-width="8" />
  <rect x="30" y="54" width="68" height="46" rx="13" fill="#181615" stroke="#f5f5f4" stroke-width="6" />
  <circle cx="49" cy="77" r="5.5" fill="#e7e5e4" />
  <circle cx="64" cy="77" r="5.5" fill="#e7e5e4" />
  <circle cx="79" cy="77" r="5.5" fill="#e7e5e4" />
`;

const ICON_SPECS = [
  {
    output: "src/icons/icon-16.png",
    size: 16,
    artSize: 16,
    viewBox: "0 0 128 128",
  },
  {
    output: "src/icons/icon-32.png",
    size: 32,
    artSize: 32,
    viewBox: "0 0 128 128",
  },
  {
    output: "src/icons/icon-48.png",
    size: 48,
    artSize: 48,
    viewBox: "0 0 128 128",
  },
  {
    output: "src/icons/icon-128.png",
    size: 128,
    artSize: 128,
    viewBox: "0 0 128 128",
  },
  {
    output: "store/assets/chrome-store-icon-128x128.png",
    size: 128,
    artSize: 96,
    viewBox: "3 3 122 122",
  },
  {
    output: "store/assets/edge-store-logo-300x300.png",
    size: 300,
    artSize: 270,
    viewBox: "3 3 122 122",
  },
];

const SCREENSHOT_SPECS = [
  {
    output: "store/assets/screenshot-1-inline-fill-1280x800.png",
    width: 1280,
    height: 800,
    headline: ["Email codes,", "filled in one click."],
    subline:
      "Picks up recent Gmail codes right below the box. Works even when Gmail is closed.",
    footer: "Runs locally in Chrome and Edge",
    toolbarIcon: "normal",
    toolbarActive: false,
    showInlineChip: true,
    dimPage: false,
    popup: null,
  },
  {
    output: "store/assets/screenshot-2-popup-active-1280x800.png",
    width: 1280,
    height: 800,
    headline: ["Pause or copy", "from the toolbar."],
    subline:
      "Check connection status, copy a live code, or pause watching with one switch.",
    footer: "1-minute expiry \u00b7 Never auto-submits",
    toolbarIcon: "normal",
    toolbarActive: true,
    showInlineChip: false,
    dimPage: true,
    popup: {
      kind: "connected",
      statusText: "Gmail connected in background",
    },
  },
  {
    output: "store/assets/screenshot-3-reconnect-guide-1280x800.png",
    width: 1280,
    height: 800,
    headline: ["Know right away", "if Gmail signs out."],
    subline:
      "An amber badge appears on the toolbar with a two-step link back to Gmail.",
    footer: "Resumes automatically after sign-in",
    toolbarIcon: "alert",
    toolbarActive: true,
    showInlineChip: false,
    dimPage: true,
    popup: {
      kind: "reconnect",
      statusText: "Action required \u00b7 Reconnect Gmail",
    },
  },
];

const PROMO_SPECS = [
  {
    output: "store/assets/promo-small-440x280.png",
    width: 440,
    height: 280,
    kind: "small",
    scale: 1,
    supersample: 1,
  },
  {
    output: "release/previews/promo-small-1760x1120.png",
    width: 440,
    height: 280,
    kind: "small",
    scale: 4,
    supersample: 1,
  },
  {
    output: "store/assets/promo-marquee-1400x560.png",
    width: 1400,
    height: 560,
    kind: "marquee",
    scale: 1,
    supersample: 2,
  },
];

const SHARED_COMPONENT_CSS = `
* { box-sizing: border-box; margin: 0; padding: 0; }
body {
  font-family: "DM Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  -webkit-font-smoothing: antialiased;
  color: #1c1917;
}
.ext-chip {
  display: inline-flex;
  align-items: center;
  padding: 5px;
  border-radius: 14px;
  background: #181615;
  border: 1px solid #2d2926;
  box-shadow: inset 0 1px 0 rgba(255,255,255,0.07), 0 12px 32px rgba(20,16,12,0.28), 0 2px 6px rgba(20,16,12,0.16);
}
.ext-chip-fill {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  padding: 8px 11px;
  border-radius: 10px;
  background: rgba(255,255,255,0.08);
}
.ext-chip-fill strong {
  color: #fafaf9;
  font-size: 14px;
  font-weight: 600;
  white-space: nowrap;
}
.ext-chip-fill span {
  color: #d6d3d1;
  font-size: 12.5px;
  font-weight: 500;
  white-space: nowrap;
}
.ext-chip-fill time {
  color: #a8a29e;
  font-size: 12px;
  white-space: nowrap;
}
.ext-chip-close {
  color: #a8a29e;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 8px 10px;
}

.real-popup {
  width: 312px;
  padding: 18px 16px 14px;
  background: #181615;
  color: #f5f5f4;
  border-radius: 14px;
  border: 1px solid #2d2926;
  box-shadow: 0 24px 60px rgba(24,20,16,0.34), 0 4px 14px rgba(24,20,16,0.18);
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  gap: 12px;
}
.rp-chip {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  max-width: 100%;
  padding: 4px 10px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 600;
  letter-spacing: -0.005em;
  background: rgba(245, 245, 244, 0.08);
  border: 1px solid rgba(245, 245, 244, 0.16);
  color: #f5f5f4;
}
.rp-chip.is-warn {
  background: rgba(251, 191, 36, 0.1);
  border-color: rgba(251, 191, 36, 0.26);
  color: #fcd34d;
}
.rp-dot {
  width: 6px;
  height: 6px;
  border-radius: 999px;
  flex-shrink: 0;
  background: #f5f5f4;
  box-shadow: 0 0 0 3px rgba(245, 245, 244, 0.22);
}
.rp-site {
  width: 100%;
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.rp-host {
  font-size: 14px;
  font-weight: 600;
  letter-spacing: -0.015em;
  line-height: 1.3;
  color: #f5f5f4;
}
.rp-sub {
  font-size: 12px;
  color: #a8a29e;
  line-height: 1.4;
}
.rp-timer {
  color: #fafaf9;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
.rp-steps {
  width: 100%;
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 9px 10px;
  border-radius: 10px;
  background: #100e0d;
  border: 1px solid #2d2926;
  text-align: left;
  font-size: 11.5px;
  color: #d6d3d1;
}
.rp-step {
  display: flex;
  align-items: center;
  gap: 7px;
  line-height: 1.35;
}
.rp-step-num {
  width: 16px;
  height: 16px;
  border-radius: 999px;
  background: rgba(251, 191, 36, 0.16);
  color: #fcd34d;
  font-size: 10px;
  font-weight: 700;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}
.rp-link {
  color: #fcd34d;
  font-weight: 600;
  text-decoration: underline;
  text-underline-offset: 2px;
}
.rp-seg {
  width: 100%;
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 3px;
  padding: 3px;
  border-radius: 10px;
  background: #100e0d;
  border: 1px solid #2d2926;
}
.rp-seg-btn {
  padding: 7px 10px;
  border-radius: 7px;
  font-size: 12.5px;
  font-weight: 500;
  color: #a8a29e;
  border: 1px solid transparent;
}
.rp-seg-btn.selected {
  background: #2d2926;
  color: #fafaf9;
  font-weight: 600;
  border-color: rgba(255, 255, 255, 0.1);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.07), 0 1px 3px rgba(0, 0, 0, 0.45);
}
.rp-action {
  width: 100%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 8px 12px;
  border-radius: 9px;
  border: 1px solid #44403c;
  background: #292524;
  color: #fafaf9;
  font-size: 12.5px;
  font-weight: 600;
}
.rp-sep {
  color: #78716c;
}
.rp-mono {
  font-family: "JetBrains Mono", ui-monospace, monospace;
  color: #fafaf9;
  font-variant-numeric: tabular-nums;
  font-weight: 600;
}
.rp-foot {
  font-size: 11px;
  color: #78716c;
  letter-spacing: 0.01em;
}
`;

function renderIconHtml({ size, artSize, viewBox }) {
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
* { box-sizing: border-box; margin: 0; padding: 0; }
html, body {
  width: ${size}px;
  height: ${size}px;
  background: transparent;
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: center;
}
svg { display: block; }
</style>
</head>
<body>
<svg width="${artSize}" height="${artSize}" viewBox="${viewBox}" xmlns="http://www.w3.org/2000/svg">
  ${PADLOCK_ARTWORK}
</svg>
</body>
</html>`;
}

function renderFillChip({ withCursor = true } = {}) {
  return `
    <div class="chip-anchor">
      <div class="ext-chip">
        <div class="ext-chip-fill">
          <strong>Fill code</strong>
          <span>mail.harbor.co</span>
          <time>4s ago</time>
        </div>
        <div class="ext-chip-close">${SVG.close}</div>
      </div>
      ${withCursor ? `<div class="cursor">${SVG.pointer}</div>` : ""}
    </div>
  `;
}

function renderPopupHtml(popup) {
  if (popup.kind === "reconnect") {
    return `
      <div class="real-popup">
        <div class="rp-chip is-warn">
          ${SVG.warnTriangle}
          <span>${popup.statusText}</span>
        </div>
        <div class="rp-site">
          <div class="rp-host">app.harbor.co</div>
        </div>
        <div class="rp-steps">
          <div class="rp-step">
            <span class="rp-step-num">1</span>
            <span>Open <span class="rp-link">gmail.com${SVG.externalArrow}</span> and sign in</span>
          </div>
          <div class="rp-step">
            <span class="rp-step-num">2</span>
            <span>Return here &mdash; codes resume automatically</span>
          </div>
        </div>
        <div class="rp-seg">
          <div class="rp-seg-btn selected">Active</div>
          <div class="rp-seg-btn">Paused</div>
        </div>
        <div class="rp-foot">Local only &middot; 1m expiry &middot; Click to fill</div>
      </div>
    `;
  }

  return `
    <div class="real-popup">
      <div class="rp-chip">
        <span class="rp-dot"></span>
        <span>${popup.statusText}</span>
      </div>
      <div class="rp-site">
        <div class="rp-host">app.harbor.co</div>
        <div class="rp-sub">mail.harbor.co &middot; 4s ago &middot; <span class="rp-timer">0:56 left</span></div>
      </div>
      <div class="rp-seg">
        <div class="rp-seg-btn selected">Active</div>
        <div class="rp-seg-btn">Paused</div>
      </div>
      <div class="rp-action">
        <span>Copy code</span>
        <span class="rp-sep">&middot;</span>
        <span class="rp-mono">0:56</span>
      </div>
      <div class="rp-foot">Local only &middot; 1m expiry &middot; Click to fill</div>
    </div>
  `;
}

function renderSignInCard({ showInlineChip }) {
  return `
    <div class="signin-card">
      <div class="app-mark">H</div>
      <h2>Check your email</h2>
      <p>We sent a 6-digit sign-in code to <b>you@gmail.com</b>.</p>
      <span class="field-label">Verification code</span>
      <div class="otp-input-wrap">
        <div class="otp-boxes">
          <div class="otp-box focused"><span class="caret"></span></div>
          <div class="otp-box"></div>
          <div class="otp-box"></div>
          <div class="otp-box"></div>
          <div class="otp-box"></div>
          <div class="otp-box"></div>
        </div>
        ${showInlineChip ? renderFillChip({ withCursor: true }) : ""}
      </div>
      <div class="continue-btn">Continue</div>
    </div>
  `;
}

function renderScreenshotHtml(spec, icons) {
  const toolbarSrc = spec.toolbarIcon === "alert" ? icons.alert : icons.normal;
  const pageClass = spec.dimPage ? "page is-dimmed" : "page";
  const toolbarBtnClass = spec.toolbarActive
    ? "toolbar-ext-btn is-active"
    : "toolbar-ext-btn";

  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
${GOOGLE_FONTS}
<style>
${SHARED_COMPONENT_CSS}
html, body {
  width: ${spec.width}px;
  height: ${spec.height}px;
  overflow: hidden;
  background: linear-gradient(135deg, #f6f2ea 0%, #ede6da 100%);
}
.canvas {
  width: ${spec.width}px;
  height: ${spec.height}px;
  display: flex;
  padding: 68px 0 0 72px;
}
.left {
  width: 438px;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  padding-bottom: 64px;
  padding-right: 22px;
}
.brand {
  display: flex;
  align-items: center;
  gap: 12px;
}
.brand img {
  width: 38px;
  height: 38px;
  border-radius: 9px;
  box-shadow: 0 4px 12px rgba(24,20,16,0.14);
}
.brand span {
  font-size: 15px;
  font-weight: 600;
  letter-spacing: -0.01em;
  color: #44403c;
}
.hero-copy {
  margin-top: -14px;
}
h1 {
  font-family: "Instrument Serif", Georgia, serif;
  font-size: 64px;
  line-height: 0.99;
  font-weight: 400;
  letter-spacing: -0.02em;
  color: #181615;
  margin-bottom: 22px;
}
.lead {
  font-size: 19.5px;
  line-height: 1.5;
  color: #57534e;
  max-width: 356px;
}
.footnote {
  font-size: 14px;
  color: #78716c;
  letter-spacing: 0.005em;
}
.browser-wrap {
  flex: 1;
  position: relative;
  margin-top: 8px;
}
.browser {
  width: 786px;
  height: 732px;
  background: #ffffff;
  border-radius: 18px 0 0 0;
  border: 1px solid rgba(28, 25, 23, 0.12);
  border-right: none;
  border-bottom: none;
  box-shadow: -18px 24px 64px rgba(45, 37, 28, 0.14), -2px 4px 14px rgba(45, 37, 28, 0.06);
  overflow: hidden;
  display: flex;
  flex-direction: column;
  position: relative;
}
.tabbar {
  height: 44px;
  background: #eceae5;
  display: flex;
  align-items: flex-end;
  padding: 0 16px;
  gap: 12px;
  border-bottom: 1px solid #dedad2;
}
.lights {
  display: flex;
  gap: 7px;
  align-self: center;
  margin-right: 6px;
}
.lights i {
  width: 11px;
  height: 11px;
  border-radius: 999px;
  background: #d5d0c7;
  display: block;
}
.tab {
  height: 34px;
  padding: 0 16px;
  border-radius: 10px 10px 0 0;
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  color: #57534e;
}
.tab.active {
  background: #ffffff;
  color: #1c1917;
  font-weight: 500;
  box-shadow: 0 -1px 0 rgba(0,0,0,0.06);
}
.tab-ico {
  width: 14px;
  height: 14px;
  border-radius: 4px;
  background: #274c77;
  color: #ffffff;
  font-size: 9px;
  font-weight: 700;
  display: flex;
  align-items: center;
  justify-content: center;
}
.urlbar-row {
  height: 52px;
  background: #ffffff;
  border-bottom: 1px solid #eeebe5;
  display: flex;
  align-items: center;
  padding: 0 40px 0 18px;
  gap: 12px;
}
.nav-arrows {
  display: flex;
  align-items: center;
  gap: 9px;
  color: #a8a29e;
}
.url-pill {
  flex: 1;
  height: 32px;
  background: #f5f3ef;
  border-radius: 999px;
  display: flex;
  align-items: center;
  padding: 0 14px;
  gap: 8px;
  font-size: 13px;
  color: #57534e;
}
.url-pill strong {
  color: #1c1917;
  font-weight: 500;
}
.toolbar-ext-btn {
  width: 34px;
  height: 34px;
  border-radius: 8px;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}
.toolbar-ext-btn.is-active {
  background: #ece8e0;
  box-shadow: inset 0 0 0 1px rgba(24, 22, 21, 0.1);
}
.toolbar-ext-btn img {
  width: 24px;
  height: 24px;
  display: block;
}
.page {
  flex: 1;
  background: #fbfaf8;
  display: flex;
  align-items: flex-start;
  justify-content: center;
  padding-top: 84px;
  padding-right: 16px;
  position: relative;
}
.page.is-dimmed {
  justify-content: flex-start;
  padding-left: 52px;
  padding-top: 84px;
  padding-right: 0;
}
.page.is-dimmed .signin-card {
  opacity: 0.62;
}
.signin-card {
  width: 432px;
  background: #ffffff;
  border: 1px solid #e7e3dc;
  border-radius: 18px;
  padding: 36px 34px 34px;
  box-shadow: 0 12px 32px rgba(28, 25, 23, 0.05);
}
.app-mark {
  width: 36px;
  height: 36px;
  border-radius: 10px;
  background: #1d3557;
  color: #ffffff;
  font-weight: 700;
  font-size: 18px;
  display: flex;
  align-items: center;
  justify-content: center;
  margin-bottom: 20px;
}
.signin-card h2 {
  font-size: 24px;
  font-weight: 600;
  letter-spacing: -0.02em;
  color: #181615;
  margin-bottom: 8px;
}
.signin-card p {
  font-size: 14.5px;
  line-height: 1.5;
  color: #78716c;
  margin-bottom: 24px;
}
.signin-card p b {
  color: #44403c;
  font-weight: 500;
}
.field-label {
  display: block;
  font-size: 13px;
  font-weight: 500;
  color: #44403c;
  margin-bottom: 8px;
}
.otp-input-wrap {
  position: relative;
}
.otp-boxes {
  display: grid;
  grid-template-columns: repeat(6, 1fr);
  gap: 9px;
}
.otp-box {
  height: 54px;
  border-radius: 11px;
  border: 1.5px solid #d6d3cd;
  background: #ffffff;
  display: flex;
  align-items: center;
  justify-content: center;
}
.otp-box.focused {
  border-color: #181615;
  box-shadow: 0 0 0 3px rgba(24, 22, 21, 0.08);
}
.caret {
  width: 2px;
  height: 24px;
  background: #181615;
  border-radius: 1px;
}
.chip-anchor {
  position: relative;
  margin-top: 10px;
}
.cursor {
  position: absolute;
  left: 54px;
  top: 30px;
}
.continue-btn {
  margin-top: 26px;
  width: 100%;
  height: 46px;
  border-radius: 11px;
  background: #181615;
  color: #ffffff;
  font-size: 15px;
  font-weight: 500;
  display: flex;
  align-items: center;
  justify-content: center;
  opacity: 0.22;
}
.popup-anchor {
  position: absolute;
  top: 98px;
  right: 40px;
  z-index: 10;
}
</style>
</head>
<body>
<div class="canvas">
  <div class="left">
    <div class="brand">
      <img src="${icons.normal}" alt="" />
      <span>Autofill Email Codes</span>
    </div>
    <div class="hero-copy">
      <h1>${spec.headline.join("<br/>")}</h1>
      <p class="lead">${spec.subline}</p>
    </div>
    <div class="footnote">${spec.footer}</div>
  </div>
  <div class="browser-wrap">
    <div class="browser">
      <div class="tabbar">
        <div class="lights"><i></i><i></i><i></i></div>
        <div class="tab active"><span class="tab-ico">H</span>Sign in &mdash; Harbor</div>
        <div class="tab">Quarterly notes</div>
      </div>
      <div class="urlbar-row">
        <div class="nav-arrows">${SVG.back}${SVG.forward}${SVG.reload}</div>
        <div class="url-pill">
          ${SVG.lock}
          <span>https://<strong>app.harbor.co</strong>/verify</span>
        </div>
        <div class="${toolbarBtnClass}">
          <img src="${toolbarSrc}" alt="" />
        </div>
      </div>
      <div class="${pageClass}">
        ${renderSignInCard({ showInlineChip: spec.showInlineChip })}
      </div>
      ${spec.popup ? `<div class="popup-anchor">${renderPopupHtml(spec.popup)}</div>` : ""}
    </div>
  </div>
</div>
</body>
</html>`;
}

function renderPromoSmallHtml() {
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
${GOOGLE_FONTS}
<style>
${SHARED_COMPONENT_CSS}
html, body {
  width: 440px;
  height: 280px;
  overflow: hidden;
  background: linear-gradient(135deg, #f6f2ea 0%, #ede6da 100%);
}
.canvas {
  width: 440px;
  height: 280px;
  padding: 20px 24px 0 24px;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
}
.top {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.brand {
  display: flex;
  align-items: center;
  gap: 10px;
}
.brand-icon {
  width: 30px;
  height: 30px;
  flex-shrink: 0;
  filter: drop-shadow(0 3px 6px rgba(24,20,16,0.16));
}
.brand span {
  font-size: 14px;
  font-weight: 600;
  letter-spacing: -0.01em;
  color: #44403c;
}
h1 {
  font-family: "Instrument Serif", Georgia, serif;
  font-size: 42px;
  line-height: 1.02;
  font-weight: 400;
  letter-spacing: -0.015em;
  color: #181615;
}
.card-crop {
  background: #ffffff;
  border: 1px solid #e2ddd4;
  border-bottom: none;
  border-radius: 16px 16px 0 0;
  padding: 18px 20px 22px;
  box-shadow: 0 10px 28px rgba(45, 37, 28, 0.1);
}
.single-input {
  height: 44px;
  border-radius: 10px;
  border: 1.5px solid #181615;
  box-shadow: 0 0 0 3px rgba(24, 22, 21, 0.08);
  background: #ffffff;
  padding: 0 14px;
  display: flex;
  align-items: center;
  gap: 3px;
  font-size: 14px;
  color: #a8a29e;
}
.caret {
  width: 2px;
  height: 19px;
  background: #181615;
  border-radius: 1px;
}
.chip-anchor {
  position: relative;
  margin-top: 10px;
}
.ext-chip {
  padding: 4px;
  border-radius: 12px;
  box-shadow: inset 0 1px 0 rgba(255,255,255,0.07), 0 8px 22px rgba(20,16,12,0.24), 0 2px 5px rgba(20,16,12,0.14);
}
.ext-chip-fill {
  gap: 9px;
  padding: 7px 11px;
  border-radius: 9px;
}
.ext-chip-fill strong {
  font-size: 13.5px;
}
.ext-chip-fill span {
  font-size: 12.5px;
}
.ext-chip-fill time {
  font-size: 12px;
}
.ext-chip-close {
  padding: 7px 10px;
}
</style>
</head>
<body>
<div class="canvas">
  <div class="top">
    <div class="brand">
      <svg class="brand-icon" viewBox="0 0 128 128" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        ${PADLOCK_ARTWORK}
      </svg>
      <span>Autofill Email Codes</span>
    </div>
    <h1>Gmail codes, one click.</h1>
  </div>
  <div class="card-crop">
    <div class="single-input">
      <span class="caret"></span>
      <span>Enter 6-digit code</span>
    </div>
    ${renderFillChip({ withCursor: false })}
  </div>
</div>
</body>
</html>`;
}

function renderPromoMarqueeHtml(icons) {
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
${GOOGLE_FONTS}
<style>
${SHARED_COMPONENT_CSS}
html, body {
  width: 1400px;
  height: 560px;
  overflow: hidden;
  background: linear-gradient(135deg, #f6f2ea 0%, #ede6da 100%);
}
.canvas {
  width: 1400px;
  height: 560px;
  padding: 52px 56px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 44px;
}
.left {
  width: 470px;
  height: 100%;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
}
.brand {
  display: flex;
  align-items: center;
  gap: 12px;
}
.brand img {
  width: 40px;
  height: 40px;
  border-radius: 10px;
  box-shadow: 0 4px 12px rgba(24,20,16,0.14);
}
.brand span {
  font-size: 15.5px;
  font-weight: 600;
  letter-spacing: -0.01em;
  color: #44403c;
}
h1 {
  font-family: "Instrument Serif", Georgia, serif;
  font-size: 70px;
  line-height: 0.98;
  font-weight: 400;
  letter-spacing: -0.02em;
  color: #181615;
  margin-bottom: 18px;
}
.lead {
  font-size: 20px;
  line-height: 1.48;
  color: #57534e;
  max-width: 400px;
}
.footnote {
  font-size: 14px;
  color: #78716c;
}
.right {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 26px;
}
.signin-card {
  width: 428px;
  background: #ffffff;
  border: 1px solid #e4dfd7;
  border-radius: 18px;
  padding: 32px 30px 30px;
  box-shadow: 0 22px 54px rgba(45, 37, 28, 0.12), 0 3px 12px rgba(45, 37, 28, 0.05);
}
.app-mark {
  width: 34px;
  height: 34px;
  border-radius: 9px;
  background: #1d3557;
  color: #ffffff;
  font-weight: 700;
  font-size: 17px;
  display: flex;
  align-items: center;
  justify-content: center;
  margin-bottom: 16px;
}
.signin-card h2 {
  font-size: 22px;
  font-weight: 600;
  letter-spacing: -0.02em;
  color: #181615;
  margin-bottom: 6px;
}
.signin-card p {
  font-size: 14px;
  line-height: 1.45;
  color: #78716c;
  margin-bottom: 22px;
}
.signin-card p b {
  color: #44403c;
  font-weight: 500;
}
.field-label {
  display: block;
  font-size: 12.5px;
  font-weight: 500;
  color: #44403c;
  margin-bottom: 8px;
}
.otp-input-wrap {
  position: relative;
}
.otp-boxes {
  display: grid;
  grid-template-columns: repeat(6, 1fr);
  gap: 8px;
}
.otp-box {
  height: 50px;
  border-radius: 10px;
  border: 1.5px solid #d6d3cd;
  background: #ffffff;
  display: flex;
  align-items: center;
  justify-content: center;
}
.otp-box.focused {
  border-color: #181615;
  box-shadow: 0 0 0 3px rgba(24, 22, 21, 0.08);
}
.caret {
  width: 2px;
  height: 22px;
  background: #181615;
  border-radius: 1px;
}
.chip-anchor {
  position: relative;
  margin-top: 10px;
}
.cursor {
  position: absolute;
  left: 52px;
  top: 29px;
}
.continue-btn {
  margin-top: 24px;
  width: 100%;
  height: 44px;
  border-radius: 10px;
  background: #181615;
  color: #ffffff;
  font-size: 14.5px;
  font-weight: 500;
  display: flex;
  align-items: center;
  justify-content: center;
  opacity: 0.22;
}
</style>
</head>
<body>
<div class="canvas">
  <div class="left">
    <div class="brand">
      <img src="${icons.normal}" alt="" />
      <span>Autofill Email Codes</span>
    </div>
    <div>
      <h1>Email codes,<br/>filled in one click.</h1>
      <p class="lead">Works even with Gmail closed. Local only.</p>
    </div>
    <div class="footnote">Runs locally in Chrome and Edge</div>
  </div>
  <div class="right">
    ${renderSignInCard({ showInlineChip: true })}
    ${renderPopupHtml({ kind: "connected", statusText: "Gmail connected" })}
  </div>
</div>
</body>
</html>`;
}

function assertPngSpec(buffer, expected) {
  const pngSig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  if (!buffer.subarray(0, 8).equals(pngSig)) {
    throw new Error(`${expected.output}: invalid PNG signature`);
  }
  const width = buffer.readUInt32BE(16);
  const height = buffer.readUInt32BE(20);
  const bitDepth = buffer.readUInt8(24);
  const colorType = buffer.readUInt8(25);
  const expectedColorType = expected.alpha ? 6 : 2;
  if (
    width !== expected.width ||
    height !== expected.height ||
    bitDepth !== 8 ||
    colorType !== expectedColorType
  ) {
    throw new Error(
      `${expected.output}: expected ${expected.width}x${expected.height} 8-bit colorType=${expectedColorType}, got ${width}x${height} ${bitDepth}-bit colorType=${colorType}`,
    );
  }
}

async function renderAsset(
  browser,
  { output, width, height, alpha, html, waitFonts, scale = 1, supersample = 1 },
) {
  const outPath = path.join(rootDir, output);
  const outputWidth = width * scale;
  const outputHeight = height * scale;
  await mkdir(path.dirname(outPath), { recursive: true });
  const page = await browser.newPage({
    viewport: { width, height },
    deviceScaleFactor: scale * supersample,
  });
  let buffer;
  try {
    await page.setContent(html, {
      waitUntil: waitFonts ? "networkidle" : "load",
    });
    if (waitFonts) {
      await page.evaluate(() => document.fonts.ready);
    }
    if (supersample === 1) {
      buffer = await page.screenshot({
        path: outPath,
        type: "png",
        omitBackground: alpha,
      });
    } else {
      const hiRes = await page.screenshot({
        type: "png",
        omitBackground: alpha,
      });
      const downPage = await browser.newPage({
        viewport: { width: outputWidth, height: outputHeight },
        deviceScaleFactor: 1,
      });
      try {
        await downPage.setContent(
          `<!doctype html><html><body style="margin:0;overflow:hidden"><canvas id="c" width="${outputWidth}" height="${outputHeight}" style="display:block"></canvas></body></html>`,
        );
        await downPage.evaluate(
          async ({ dataUrl, width: w, height: h }) => {
            const img = new Image();
            img.src = dataUrl;
            await img.decode();
            const ctx = document.getElementById("c").getContext("2d");
            ctx.imageSmoothingEnabled = true;
            ctx.imageSmoothingQuality = "high";
            ctx.drawImage(img, 0, 0, w, h);
          },
          {
            dataUrl: `data:image/png;base64,${hiRes.toString("base64")}`,
            width: outputWidth,
            height: outputHeight,
          },
        );
        buffer = await downPage.screenshot({
          path: outPath,
          type: "png",
          omitBackground: alpha,
        });
      } finally {
        await downPage.close();
      }
    }
  } finally {
    await page.close();
  }
  assertPngSpec(buffer, {
    output,
    width: outputWidth,
    height: outputHeight,
    alpha,
  });
  const mode = [
    scale > 1 ? `${scale}x` : null,
    supersample > 1 ? `${supersample}x supersampled` : null,
  ]
    .filter(Boolean)
    .join(", ");
  process.stdout.write(
    `Rendered ${output} (${outputWidth}x${outputHeight} ${alpha ? "RGBA" : "RGB"}${mode ? `, ${mode}` : ""})\n`,
  );
}

async function pngDataUrl(relPath) {
  const raw = await readFile(path.join(rootDir, relPath));
  return `data:image/png;base64,${raw.toString("base64")}`;
}

const browser = await chromium.launch({
  args: ["--disable-lcd-text", "--font-render-hinting=none"],
});
try {
  for (const spec of ICON_SPECS) {
    await renderAsset(browser, {
      output: spec.output,
      width: spec.size,
      height: spec.size,
      alpha: true,
      waitFonts: false,
      supersample: 2,
      html: renderIconHtml(spec),
    });
  }

  const icons = {
    normal: await pngDataUrl("src/icons/icon-128.png"),
    alert: await pngDataUrl("src/icons/icon-alert-128.png"),
  };

  for (const spec of SCREENSHOT_SPECS) {
    await renderAsset(browser, {
      output: spec.output,
      width: spec.width,
      height: spec.height,
      alpha: false,
      waitFonts: true,
      supersample: 2,
      html: renderScreenshotHtml(spec, icons),
    });
  }

  for (const spec of PROMO_SPECS) {
    await renderAsset(browser, {
      output: spec.output,
      width: spec.width,
      height: spec.height,
      alpha: false,
      waitFonts: true,
      scale: spec.scale,
      supersample: spec.supersample,
      html:
        spec.kind === "small"
          ? renderPromoSmallHtml()
          : renderPromoMarqueeHtml(icons),
    });
  }
} finally {
  await browser.close();
}
