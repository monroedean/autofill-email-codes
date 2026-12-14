# Autofill Email Codes

Fill an email verification code with one click on any HTTPS sign-in page—no per-site setup or Settings page required. When you are signed into Gmail in the same browser profile, the extension checks recent unread emails in the background—no open Gmail tab or conversation clicking required—and seamlessly falls back to an open Gmail tab for already-read or grouped emails. It runs locally in Chromium-based browsers (Chrome, Edge, Brave, Arc, Vivaldi, Opera) and needs no Gmail API key, Google Cloud setup, or backend.

## Install

1. If this is a fresh checkout, run `npm ci` and `npm run build` with Node.js 20 or later. If you already have a built `dist` folder, skip this step.
2. Open `chrome://extensions` or `edge://extensions`, enable **Developer mode**, choose **Load unpacked**, and select **dist**. Pin Autofill Email Codes to the toolbar if you want to check status.
3. Reload any existing sign-in or Gmail tabs. Sign in to Gmail in the same browser profile (or keep your Gmail inbox open).

## How it works

1. Open any HTTPS sign-in page and request a verification code. There is no per-site approval or sender address to configure.
2. The extension only polls Gmail when your active, focused tab shows a visible empty OTP field. It automatically matches verification emails sharing the site's domain (for `login.example.com`, messages from `example.com` or `notify.example.com` match; hosted tenants like `alice.github.io` and `bob.github.io` stay isolated).
3. Check the sender and email age on **Fill code** below the input, then click it. Codes expire after **1 minute** (with minute-truncation slack when reading rounded timestamps from an open Gmail tab). Codes that arrived more than **35 seconds** before the OTP field became visible stay hidden from the inline chip so stale unread emails do not auto-pop; open the toolbar popup if you intentionally need one within the 1-minute window. The extension never presses Submit.
4. Press **Escape** or **×** to discard a suggestion. Click the toolbar icon anytime to see Gmail connection status, copy an active code, or pause watching (**Active / Paused**).

## If no suggestion appears

- Focus the empty code field. While a focused HTTPS sign-in tab has an empty visible OTP field, the extension checks again every four seconds. Opening the toolbar popup also checks immediately and shows privacy-safe Gmail and field status diagnostics.
- If Gmail needs to be reconnected, the toolbar icon shows an amber **!** badge and the popup switches to **Action required · Reconnect Gmail** with a 2-step guide and **gmail.com** link. Open [gmail.com](https://mail.google.com) and sign in, or leave Gmail open in a tab. Background checking auto-detects signed-in Google accounts (`/u/0/`–`/u/4/`) and checks Inbox, Updates (`^smartlabel_notification`), and general unread feeds, compensating for small system-clock skew via Gmail's HTTP `Date` header. If your organization disables Atom feeds, keep a Gmail tab open.
- Unread feed previews only include unread messages whose code fits in the snippet and arrived within the last minute. If you already read the email or the preview omits the code, open the email in a Gmail tab. The parser needs a recognizable timestamp, one sender, an English verification phrase, and an unambiguous 4–8 digit code.
- If Gmail groups several resends into one conversation (for example, `<modified>` advances more than 5 seconds past `<issued>`, or a single unread feed entry updates under the same message ID or subject without a separate unread entry), background Atom checking refuses to guess from the thread snippet and asks you to open the newest message in Gmail. Open the conversation and expand the newest message, leaving it open when you return to the sign-in tab. Fill and Copy recheck Gmail when clicked.
- A suggestion requires a visible, empty field or a matching group of single-digit inputs. The extension skips frames, closed components, private windows, nonstandard ports, and HTTP pages.

## Development

| Command                | Purpose                                                                 |
| ---------------------- | ----------------------------------------------------------------------- |
| `npm run build`        | Rebuild the unpacked extension in `dist/`                               |
| `npm run dev`          | Watch bundled JavaScript. Restart for static asset changes.             |
| `npm test`             | Run the Vitest and jsdom suites                                         |
| `npm run lint`         | Check JavaScript with ESLint                                            |
| `npm run test:browser` | Build and exercise a temporary Chromium profile with local fixtures     |
| `npm run test:live`    | Build and run the opt-in live-Gmail Edge harness (`.live-test-profile`) |
| `npm run check`        | Run lint, unit tests, build and browser checks                          |
| `npm run pack`         | Validate manifest, build `dist/`, and package release zip in `release/` |

For the browser test, install Chromium using `npx playwright-core install chromium` or set `CHROMIUM_PATH` to a compatible browser executable. In PowerShell, to use an installed Edge browser, run the following.

```powershell
$env:CHROMIUM_PATH = "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe"
npm run test:browser
```

The browser test intercepts page requests with synthetic HTML using the unmodified production manifest. Native UI prompts, live Gmail layouts, and compatibility with specific sign-in providers require live verification; you can run `npm run test:live` to exercise live Gmail inside a dedicated non-default `.live-test-profile` Edge window (kept separate from your daily Edge profile).

See [SECURITY.md](SECURITY.md) for permissions and limitations, and [PRIVACY.md](PRIVACY.md) for the privacy policy.
