# Security and privacy

## Trust boundaries

The extension can read recent Gmail codes from two local sources:

1. **Background unread feed (always on while watching is enabled):** The service worker fetches fixed, read-only Atom feed endpoints (`https://mail.google.com/mail/u/0/feed/atom` through `/u/4/`, stopping when an unused slot fails or repeats the same feed title, plus `%5Esmartlabel_notification` and `unread` label fallbacks when the primary inbox feed has no match) using `credentials: "include"`, `cache: "no-store"`, `redirect: "error"`, and `referrerPolicy: "no-referrer"` with a 3.5-second timeout and 512 KB size limit. No website name, search query, or sender address is sent to Gmail. The extension parses the XML locally with `saxes` while rejecting `<!DOCTYPE>`, `<!ENTITY>`, deep nesting (>20 elements), and entries without exactly one author/email. Gmail's HTTP `Date` header may bound clock skew up to 2 minutes ahead of the system clock. If an Atom entry shows grouped-thread activity (`<modified>` > 5 seconds after `<issued>`), reuses the same `<id>`/`message_id` or normalized subject hash at a newer timestamp without increasing the unread entry count, or collides with an open Gmail tab's multi-message thread block, it is marked blocked so an older code cannot be offered from a grouped preview. Background feed checks run on demand only when an active, focused HTTPS tab has a visible empty OTP field, when the user clicks **Fill code** or **Copy code**, or when the user opens the toolbar popup (with 15-second error backoff and 60-second rate-limit backoff). Popup diagnostics expose only generic stage names and unread counts—never account names, subjects, snippets, or digits.
2. **Gmail content script:** Runs on `https://mail.google.com/*` and reads rendered inbox rows and opened messages. For each sender domain it forwards the newest timestamp, optional conversation position, and either a numeric code or a flag indicating that the message needs to be opened. Same-minute DOM thread blocks and expanded newer thread positions override background feed previews, and feed polls never overwrite or unblock a same-minute DOM record.

Fill and Copy require a fresh matching result from either the background unread feed or an open Gmail tab. The extension's Content Security Policy restricts connections to `connect-src https://mail.google.com;`, makes no external API requests, and collects no analytics.

For automatic matching, the worker compares the registrable domains of the current HTTPS website and the email sender using a locally bundled Public Suffix List with private suffixes enabled (`alice.github.io` and `bob.github.io` remain isolated). Users can pause autofill globally in the toolbar popup. The worker does not infer matches from branding, message links, or display names. If multiple sender domains under the same base domain have eligible codes at once, filling and copying are blocked until the ambiguity resolves.

Domain matching is a routing rule. It cannot prove authorship or establish that a message belongs to a particular login. Anyone who can send mail under a shared domain could cause an incorrect suggestion. Check the destination and sender, and avoid using this extension on sites sharing a domain with untrusted senders (or pause watching in the popup). Different Gmail accounts in the same profile are not isolated from each other.

The destination is an exact HTTPS origin using the standard port (never HTTP, nonstandard ports, frames, or incognito windows). The worker accepts inbox data from the top Gmail frame, management requests from the bundled extension popup, and fill requests from top HTTPS frames. It checks the active tab, record ID, base-domain match, and 1-minute expiration before releasing digits. An unrelated page receives no code broadcast and the content script makes no background requests on pages without a visible OTP input.

The prompt uses a closed shadow root for styling and displays the email age beside the sender host. Codes that arrived more than 35 seconds before the OTP field became visible on the page are withheld from the inline fill prompt as stale. This does not protect against a compromised website. The site can manipulate the surrounding page and read any value filled into its form. The script checks for a trusted user action and rechecks the visible, empty target before filling. It never initiates submission. The site may submit automatically. A failed fill or copy can consume a code.

## Retention

- Local extension storage holds global pause state and digit-free replay watermarks (sender host, timestamp, optional thread position, blocked/feed flags, and non-reversible 64-bit hashes of entry ID and normalized subject) retained for up to 10 minutes so reloading the extension or restarting the browser cannot replay consumed, dismissed, paused, expired, or blocked codes. No code digits, offer IDs, or email text are written to local storage.
- Session storage holds at most one pending code per sender (for 1 minute from arrival, with up to 59 seconds slack only when an open Gmail tab shows minute-truncated `:00` timestamps). A worker queue serializes updates across tabs. Session storage survives service worker suspension and is cleared by the browser at session end or extension reload.
- A claim, dismissal, pause, or expiration discards the corresponding digits immediately while keeping the watermark for up to ten minutes from receipt to prevent replay.
- Copying puts the code on the system clipboard. The extension cannot clear clipboard history, synced copies, or values already delivered to a website.

## Permissions

| Permission | Use |
| --- | --- |
| Gmail host (`https://mail.google.com/*`) | Fetch the fixed unread Atom feed and read rendered messages in open Gmail tabs |
| HTTPS hosts (`https://*/*`) | Inject the lightweight prompt script on HTTPS pages so codes appear automatically without per-site setup |
| `activeTab` | Identify the active tab for popup status |
| `scripting` | Inject content scripts into already-open tabs upon installation/update |
| `storage` | Store global pause state and temporary code/watermark state |
| `alarms` | Clean up expired records |

The extension has no external messaging interface or remote code. Treat Gmail DOM changes as a compatibility risk. Test changes with synthetic data. Never include a real code, email body, or account identifier in diagnostics or issue reports.
