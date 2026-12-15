# Privacy policy for Autofill Email Codes

Updated December 15, 2026

Autofill Email Codes helps you fill verification codes from Gmail into matching sign-in forms. It checks messages and matches domains in your browser. It has no developer-operated backend, analytics or advertising service.

## What the extension reads

- **Gmail.** When active, the extension can use your signed-in session to request read-only unread mail feeds from [Gmail](https://mail.google.com). It can check several signed-in accounts in the same browser profile. Gmail receives the authenticated HTTPS requests. The extension does not include the sign-in site's address or a search for the sender in those requests.
- **Open Gmail tabs.** While active, the extension can also watch inbox rows and expanded messages as they change, including in background tabs. It examines sender addresses, timestamps, subjects, message snippets and visible message content to identify recent codes and distinguish repeated messages.
- **Sign-in pages.** On eligible top-level HTTPS pages, the extension checks page content for verification fields. It uses the active site's domain and the sender's domain to decide which codes to offer. It can check Gmail when a field is ready, when you open the popup or when you use a code. It does not operate in private browsing windows.

## Where data goes

The extension parses messages and matches codes locally. It does not send your messages, codes or browsing activity to the developer or to an analytics or advertising service. It does not sell user data or use it for advertising, profiling or credit decisions.

Choosing **Fill code** places the code into the matching website's form. The site can read the code once filled and controls what happens next. The extension does not click Submit. Choosing **Copy code** places the code on your system clipboard, where other applications or clipboard history may retain it. The extension does not clear your clipboard.

## What is stored

- **Browser session.** The extension temporarily holds pending codes and matching information in browser session storage. Codes normally expire one minute after receipt. When Gmail displays a time rounded to the minute, up to 59 seconds of extra time may apply. Using or dismissing an offer, pausing the extension or ending the browser session also clears pending codes.
- **Local browser storage.** The extension saves your Active or Paused choice. To keep old codes from reappearing, it retains records for up to ten minutes. These may include the sender domain, time, thread position, status and hashes of message identifiers and subjects. It does not save raw verification codes, email subjects or bodies in persistent local storage.

## Permissions and controls

Gmail access lets the extension check for codes. HTTPS site access lets it find code fields and show suggestions. Active tab access lets the popup check the current page. Scripting enables the extension on eligible tabs already open at installation or update. Storage and alarms support preferences, pending offers and cleanup.

Open the toolbar popup to check status or choose **Paused** to stop watching and discard pending codes. You can restrict site access or remove the extension in your browser's extension settings. In Microsoft Edge, open `edge://extensions`. Removing the extension clears its browser storage. It does not erase your email, entries already filled on websites or clipboard history.

## Limited use and contact

Autofill Email Codes uses information received from Google services solely to provide its user-facing verification-code feature. Its use of this information follows the Chrome Web Store User Data Policy, including the [Limited Use requirements](https://developer.chrome.com/docs/webstore/program-policies/limited-use).

Updates to this policy will appear here. For questions, use the [project support page](https://github.com/monroedean/autofill-email-codes/issues). Never post private emails, account credentials or verification codes in a public issue.
