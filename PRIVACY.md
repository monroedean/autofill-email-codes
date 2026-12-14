# Privacy Policy for Autofill Email Codes

_Last updated: December 14, 2026_

Autofill Email Codes is a local-only Chromium browser extension (compatible with Google Chrome, Microsoft Edge, Brave, Arc, Vivaldi, and Opera) that detects recent one-time verification codes from your signed-in Gmail account and helps you fill them into matching HTTPS sign-in forms on demand.

**Short version:** All processing happens locally inside your browser. Autofill Email Codes has no backend servers, collects no analytics or telemetry, and never transmits your emails, verification codes, browsing history, or personal data to the developer or any third party.

---

## 1. Data Accessed and Why

Autofill Email Codes accesses data strictly inside your browser session and only to perform its single purpose: finding a matching recent verification code for the sign-in page you are actively using.

### A. Gmail Messages (On-Demand, Local Only)

When watching is **Active**, the extension can inspect recent Gmail verification messages from two local sources:

1. **Read-only Gmail Atom feeds (`https://mail.google.com/mail/u/0/feed/atom` through `/u/4/`, plus `%5Esmartlabel_notification` and `unread` fallbacks):** Fetched directly from `https://mail.google.com` using your browser's existing Gmail session cookies (`credentials: "include"`, `cache: "no-store"`, `redirect: "error"`, `referrerPolicy: "no-referrer"`). The extension does not send any website URL, search query, or third-party data to Gmail, nor does it use OAuth tokens or external servers.
2. **Open Gmail tabs (`https://mail.google.com/*`):** Reads visible inbox rows and expanded messages in your open Gmail tab as a fallback when a code is already read, omitted from the unread feed snippet, or part of a grouped email thread.

Background Gmail checks run **only** when:

- An active, focused standard-port HTTPS tab displays a visible, empty one-time verification code input field;
- You explicitly open the toolbar popup; or
- You explicitly click **Fill code** or **Copy code**.

### B. Active Website Domain and OTP Input Fields (`https://*/*`)

- On standard-port `https://*/*` top-level pages (never `http://`, nonstandard ports, frames/iframes, or Incognito/InPrivate windows), the content script checks locally whether a visible, empty one-time code field is present.
- If a visible empty code field is detected, the extension compares the registrable domain of the active website against email sender domains using a bundled Public Suffix List (`tldts`, with private suffixes isolated so tenants such as `alice.github.io` and `bob.github.io` never share codes).
- Pages without a visible code field trigger no background Gmail polling and receive no code data.
- Before you click **Fill code** or **Copy code**, no verification code digits are ever written to the webpage DOM, popup DOM, or persistent local storage.

---

## 2. How Data Is Stored and Retained

Autofill Email Codes separates transient sensitive state from minimal local state:

- **Session memory (`chrome.storage.session`):** Temporarily holds at most one pending matching verification code per sender for **1 minute** from email receipt (with up to 59 seconds of minute-truncation slack only when an open Gmail tab reports `:00` rounded timestamps). Pending digits are deleted immediately when you click **Fill code**, **Copy code**, dismiss the suggestion, pause watching, or when the 1-minute window expires, and are cleared by the browser when your session ends or the extension reloads.
- **Local storage (`chrome.storage.local`, restricted to `TRUSTED_CONTEXTS`):** Stores only:
  - Your global **Active / Paused** watching preference; and
  - **Digit-free replay watermarks** (sender host, timestamp, optional thread position, status flags, and non-reversible 64-bit hashes of entry ID and normalized subject) retained for up to **10 minutes** so browser restarts or extension reloads cannot replay previously consumed, dismissed, paused, expired, or blocked messages. Raw code digits, email subjects, and email bodies are never written to `chrome.storage.local`.
- **System clipboard:** A code is copied to your system clipboard **only** when you explicitly click **Copy code** inside the toolbar popup.

---

## 3. No External Transfers, Selling, or Advertising Use

- **Zero external network requests:** The extension's Content Security Policy enforces `connect-src https://mail.google.com;`. No data is sent to the developer, analytics providers, ad networks, data brokers, or AI/ML services.
- **No sale or sharing:** Autofill Email Codes never sells, rents, transfers, or discloses user data to third parties.
- **Google Chrome Web Store Limited Use compliance:** The use of information received from Google services (Gmail Atom feeds and Gmail web content in the user's browser) adheres strictly to the Chrome Web Store User Data Policy, including the Limited Use requirements—it is used solely to provide and improve the user-facing verification-code autofill feature inside the user's own browser, never for advertising, profiling, or transfer.

---

## 4. Permissions Summary

| Permission                  | Purpose                                                                                                                                                 |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `https://mail.google.com/*` | Read recent unread Gmail Atom feeds and rendered messages in open Gmail tabs locally to extract matching verification codes.                            |
| `https://*/*`               | Detect visible empty verification code fields on standard HTTPS sign-in pages and render the local **Fill code** chip without requiring per-site setup. |
| `storage`                   | Store your global Active/Paused setting and short-lived (1-minute session / 10-minute digit-free watermark) local state.                                |
| `alarms`                    | Expire and purge short-lived pending entries automatically.                                                                                             |
| `activeTab`                 | Inspect the active tab's domain and field status when you open the toolbar popup.                                                                       |
| `scripting`                 | Inject content scripts into already-open eligible tabs immediately upon installation or update.                                                         |

For technical security boundaries and architecture details, see [SECURITY.md](SECURITY.md).

---

## 5. User Controls and Data Deletion

- **Pause anytime:** Click the toolbar icon and select **Paused** to immediately stop all Gmail checks and discard any pending codes.
- **Site access control:** You can restrict or revoke site permissions at any time in your browser's extension settings (`chrome://extensions` or `edge://extensions`).
- **Incognito / InPrivate:** Disabled by manifest (`"incognito": "not_allowed"`).
- **Delete all data:** Removing/uninstalling the extension immediately deletes all extension-managed `chrome.storage.local` and `chrome.storage.session` data.

---

## 6. Changes and Contact

Material updates to this privacy policy will be reflected in this document with an updated revision date.

For privacy questions, security reports, or support inquiries, please open an issue at [https://github.com/monroedean/autofill-email-codes/issues](https://github.com/monroedean/autofill-email-codes/issues).
