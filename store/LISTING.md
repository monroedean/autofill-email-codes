# Store Listing & Submission Guide (Chrome Web Store + Microsoft Edge Add-ons)

> [!NOTE]
> **Public Privacy Policy URL:**
> `https://github.com/monroedean/autofill-email-codes/blob/main/PRIVACY.md`
>
> Paste this URL into both the Chrome Web Store Privacy Practices tab and Microsoft Partner Center Properties tab.

---

## 1. Upload Package

Generate the release zip anytime with:

```bash
npm run pack
```

Upload artifact: `release/autofill-email-codes-v0.6.0.zip` (`manifest.json` is at the zip root, zero sourcemaps).

---

## 2. Store Listing Copy (Chrome Web Store & Microsoft Edge Add-ons)

### Name (max 75 chars)

```text
Autofill Email Codes
```

### Short Description / Summary (122 / 132 chars max — matches `manifest.json`)

```text
Suggests recent Gmail verification codes on any HTTPS sign-in page, even with Gmail closed. One click to fill, local only.
```

### Full Description

```text
Autofill Email Codes detects recent Gmail one-time verification codes and offers a one-click Fill chip directly below the code input on any HTTPS sign-in page—even when your Gmail tab is closed.

Zero configuration required. No Gmail API keys, no OAuth setup, no backend servers, and no per-site allowlists.

HOW IT WORKS
1. Open any standard HTTPS sign-in page and request an email verification code.
2. When an empty verification code field is focused, Autofill Email Codes locally checks your signed-in Gmail session (supporting multiple signed-in accounts /u/0/ through /u/4/) and matches senders sharing the site's domain.
3. Review the sender host and email age on the inline "Fill code" button below the input, then click to fill—or open the toolbar popup to copy the code with a live 1-minute countdown.

BUILT FOR PRIVACY & PRECISION
- 100% local processing: All parsing and domain matching run inside your browser. Zero external servers, zero analytics, zero telemetry, and strict CSP (connect-src https://mail.google.com).
- Domain isolation: Matches registrable domains with private suffixes isolated (for example, alice.github.io and bob.github.io never share codes).
- Dual Gmail sources: Primary on-demand unread Atom feed checking when Gmail is closed, plus automatic fallback to an open Gmail tab for already-read or grouped conversation emails.
- 1-minute expiry & anti-replay: Codes expire after 1 minute, older unread codes (>35 seconds before the field appears) stay hidden from the inline chip, and digit-free 10-minute watermarks prevent replays after reloads.
- Never auto-submits: You stay in control—clicking Fill populates the input without submitting forms, and raw code digits are never stored in persistent local storage.
- Instant global control: Pause or resume watching anytime from the toolbar popup, with a clear amber badge and 2-step guide whenever Gmail needs to be reconnected.
- Restricted scope: Runs only on standard-port HTTPS top-level pages; automatically disabled in Incognito / InPrivate windows, HTTP pages, nonstandard ports, and frames.

COMPATIBILITY
- Browsers: Chromium 120+ (Google Chrome, Microsoft Edge, Brave, Arc, Vivaldi, Opera)
- Email provider: Gmail (https://mail.google.com)
```

### Categories & Tags

- **Chrome Web Store Category:** `Productivity`
- **Microsoft Edge Add-ons Category:** `Productivity`
- **Microsoft Edge Search Terms (7 max):**
  ```text
  otp, verification code, gmail, autofill, 2fa, email code, login
  ```
- **Language:** `English`

---

## 3. Chrome Web Store — Privacy Practices Tab (Copy-Paste)

### Single Purpose Description

```text
Automatically detect recent Gmail one-time verification codes locally and suggest a one-click autofill button on matching HTTPS sign-in forms.
```

### Permission Justifications

1. **`host_permissions`: `https://mail.google.com/*`**

   ```text
   Used strictly locally to fetch read-only Gmail unread Atom feeds (/mail/u/0..4/feed/atom) and read rendered verification messages in open Gmail tabs when watching is active and an active HTTPS tab has a visible empty verification code input (or when the user opens the popup). No search queries, visited websites, or user data are ever sent externally.
   ```

2. **`host_permissions`: `https://*/*`**

   ```text
   Used to automatically detect visible, empty one-time verification code inputs across arbitrary HTTPS sign-in pages and mount the isolated inline "Fill code" chip without requiring manual per-site setup. Pages without a visible code field perform no background Gmail polling and receive no code data, and the script skips HTTP pages, nonstandard ports, iframes, and Incognito windows.
   ```

3. **`storage`**

   ```text
   Stores the user's global Active/Paused watching toggle and short-lived, digit-free replay watermarks in chrome.storage.local (up to 10 minutes), plus transient pending offers in chrome.storage.session (up to 1 minute). Raw verification code digits are never persisted to local storage.
   ```

4. **`alarms`**

   ```text
   Schedules cleanup alarms to purge short-lived pending session entries and expired replay watermarks on time.
   ```

5. **`activeTab`**

   ```text
   Allows the toolbar popup to inspect the active tab's hostname and OTP field readiness when the user explicitly clicks the extension icon—even if the user configures site access to "On click".
   ```

6. **`scripting`**
   ```text
   Injects the Gmail watcher and sign-in field detector into already-open eligible tabs immediately upon installation or update so users do not have to manually reload open tabs.
   ```

### Remote Code Certification

- **Are you using remote code?** Select **`No, I am not using Remote code`**
- **Justification (if prompted):**
  ```text
  All JavaScript, HTML, CSS, Public Suffix List data (tldts), and XML parsing (saxes) are bundled into dist/ at build time. The manifest Content Security Policy enforces "script-src 'self'; object-src 'none'; connect-src https://mail.google.com;".
  ```

### Data Usage Disclosures (Chrome Web Store)

- **What user data do you plan to collect from users now or in the future?**
  - Check **Website content** / **Personal communications** _only_ if CWS requires disclosing locally processed page/Gmail text—or carefully review the CWS questionnaire wording ("collect" means transmitted off the user's machine; if CWS defines local-only reading as non-collection, select **No** or disclose strictly as local-only). **Verify CWS's current "collect" definition tooltip in the dashboard before saving:**
    - If **Website content** / **Personal communications** are checked solely because the extension parses Gmail Atom snippets and HTTPS OTP inputs locally in-browser:
      - Check all **3 Limited Use certifications**:
        1. Not sold to third parties, outside of approved use cases.
        2. Not used or transferred for purposes unrelated to the item's single purpose.
        3. Not used or transferred to determine creditworthiness or for lending purposes.
    - Ensure **every** disclosure in the dashboard matches `PRIVACY.md` (`100% local processing, zero external transmission`).

---

## 4. Reviewer Testing Instructions

Paste into **Chrome Web Store -> Testing instructions** and **Microsoft Partner Center -> Notes for certification**:

```text
Autofill Email Codes operates 100% locally in the browser with no external backend or account required from the developer.

How to test:
1. Sign into a Gmail account (https://mail.google.com) in the browser profile. (You may close the Gmail tab afterward, or leave it open.)
2. Open any standard HTTPS sign-in page that requests a 4-8 digit email verification code (or a test page with an <input autocomplete="one-time-code"> or labeled "Verification code" input).
3. Send a test verification email to that Gmail account from a matching domain (or observe an unread verification email in the inbox snippet within 60 seconds).
4. Keep the sign-in tab focused with the code input visible and empty: a warm-charcoal "Fill code" chip appears directly below the input showing the sender host and email age.
5. Click "Fill code" to populate the input (note: the extension never auto-submits forms), or click the extension toolbar icon to view live status, pause/resume watching ("Active / Paused"), or use "Copy code".
6. If Gmail is signed out in the browser profile, the toolbar icon displays an amber "!" badge and the popup shows "Action required · Reconnect Gmail" with a 2-step guide.
```

---

## 5. Graphic Assets Upload Map (`store/assets/`)

All PNGs are verified to exact pixel dimensions and store color-type requirements:

| Asset File                                               | Dimensions   | Color Format                            | Chrome Web Store               | Microsoft Edge Add-ons                                  |
| -------------------------------------------------------- | ------------ | --------------------------------------- | ------------------------------ | ------------------------------------------------------- |
| `store/assets/chrome-store-icon-128x128.png`             | `128 × 128`  | RGBA PNG (`96×96` art + `16px` padding) | Store Icon (Required)          | — _(ZIP `manifest.json` uses `src/icons/icon-128.png`)_ |
| `store/assets/edge-store-logo-300x300.png`               | `300 × 300`  | RGBA PNG                                | —                              | Store Logo (Required)                                   |
| `store/assets/promo-small-440x280.png`                   | `440 × 280`  | 24-bit RGB PNG (no alpha)               | Small Promo Tile (Recommended) | Small Promotional Tile (Optional)                       |
| `store/assets/promo-marquee-1400x560.png`                | `1400 × 560` | 24-bit RGB PNG (no alpha)               | Marquee Promo Tile (Optional)  | Large Promotional Tile (Optional)                       |
| `store/assets/screenshot-1-inline-fill-1280x800.png`     | `1280 × 800` | 24-bit RGB PNG (no alpha)               | Screenshot 1 (Required)        | Screenshot 1 (Recommended)                              |
| `store/assets/screenshot-2-popup-active-1280x800.png`    | `1280 × 800` | 24-bit RGB PNG (no alpha)               | Screenshot 2                   | Screenshot 2                                            |
| `store/assets/screenshot-3-privacy-local-1280x800.png`   | `1280 × 800` | 24-bit RGB PNG (no alpha)               | Screenshot 3                   | Screenshot 3                                            |
| `store/assets/screenshot-4-reconnect-guide-1280x800.png` | `1280 × 800` | 24-bit RGB PNG (no alpha)               | Screenshot 4                   | Screenshot 4                                            |

---

## 6. Submission Checklists

### Chrome Web Store (`chrome.google.com/webstore/devconsole`)

1. Run `npm run pack` and verify `release/autofill-email-codes-v0.6.0.zip`.
2. Confirm `https://github.com/monroedean/autofill-email-codes/blob/main/PRIVACY.md` opens without sign-in.
3. Upload `release/autofill-email-codes-v0.6.0.zip` under **Package**.
4. Fill **Store listing**: copy full description, select `Productivity`, upload `chrome-store-icon-128x128.png`, `promo-small-440x280.png`, `promo-marquee-1400x560.png`, and the 4 `screenshot-*-1280x800.png` images.
5. Fill **Privacy practices**: paste Single Purpose, all 6 permission justifications, Remote Code = No, data disclosures, and the Privacy Policy URL (`https://github.com/monroedean/autofill-email-codes/blob/main/PRIVACY.md`).
6. Paste **Reviewer Testing Instructions** and submit for review.

### Microsoft Edge Add-ons (`partner.microsoft.com/dashboard/microsoftedge`)

1. Create a new extension submission in **Microsoft Partner Center**.
2. Upload `release/autofill-email-codes-v0.6.0.zip` under **Packages**.
3. Under **Properties**, select category `Productivity` and paste the Privacy Policy URL (`https://github.com/monroedean/autofill-email-codes/blob/main/PRIVACY.md`).
4. Under **Store listings** (`English`), paste the Short Description / Full Description, add the 7 search tags, and upload `edge-store-logo-300x300.png`, `promo-small-440x280.png`, `promo-marquee-1400x560.png`, and the 4 `screenshot-*-1280x800.png` images.
5. Paste the **Notes for certification** (Reviewer Testing Instructions) and submit.
