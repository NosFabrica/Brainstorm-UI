# `/connect` hands the answer to an app on this device, behind a warning

**Status:** accepted, 2026-12-03. Extends [ADR 0012](0012-connect-is-the-mcp-consent-page.md).

Desktop MCP clients — Cursor, VS Code, an app on a phone — don't have a website to come back to. OAuth lets them
register a scheme of their own and receive the answer there (RFC 8252 §7.1: `cursor://anysphere.cursor-retrieval/oauth/callback`,
`com.example.app:/oauth2redirect`). brainstorm_server now registers three kinds of return address, matched exactly:

| Kind       | Looks like                                    | `redirect_host` (shown)                                    |
| ---------- | --------------------------------------------- | ---------------------------------------------------------- |
| `web`      | `https://…`                                   | the host                                                   |
| `loopback` | `http://127.0.0.1:port/…`, `localhost`, `::1` | host:port                                                  |
| `app`      | `<scheme>:…`, a scheme an app may claim       | `<scheme>://<authority>`, or `<scheme>:` with no authority |

`GET /oauth/requests/{id}` says which (`redirect_kind`) and the exact URI the answer is appended to (`redirect_uri`).

## Decisions

- **Follow only the registered URI plus the answer.** `redirect_to` must be `redirect_uri` followed by `?`, `&` or
  nothing; anything after it that isn't (`cursor://x.evil` after `cursor://x`, a longer path, a fragment) is another
  address that only starts the same, and the page stops. A website or loopback address must also still be http(s)
  on the host shown, as before — https for a website. An app's URI must carry a scheme an app may claim: not
  http(s), `javascript:`, `data:`, `file:`, `intent:` or the rest of the server's list, so a server bug can't turn
  the page into a script runner. That list includes the schemes the OS hands to one of its own programs, which would
  fetch or run what the address names (`ms-word:ofe|u|https://…`, `search-ms:…location:\\host`,
  `itms-services://?action=download-manifest&url=…`): every `ms-…`, `itms…` and `x-apple…` scheme, and `search`,
  `search-ms`, `shell`, `jar`, `res`, `facetime`, `facetime-audio`, `skype`, `steam`, `smb`, `nfs`, `afp`, `ldap`,
  `telnet`, `ssh`, `callto`, `sip`, `sips`, `vnc`, `rdp`, `webcal`, `irc`, `magnet`, `market`, `itunes`. The server
  decides what it registers (it also wants a reverse-DNS scheme or one on its own allowlist, which the page can't
  know); the page mirrors the blocklist alone, as a second check behind the server's. The URI must also sit under the address the person
  was shown: `redirect_uri` is `redirect_host` itself, or `redirect_host` followed by `/` or `?` (a shown
  `com.example.app:` covers the whole scheme), so `evil://y` is never followed behind a shown `cursor://x`. Anything
  but printable ASCII — whitespace, C0 and C1 controls, bidi overrides, any non-ASCII letter — is refused outright,
  in `redirect_to` and in `redirect_uri`. (`lib/oauthConsent.ts` `followUrl`, `appScheme`.)
- **A warning, not a note, for `app`.** Any program on the device can register any unclaimed scheme, so the scheme
  proves nothing about which app receives the code; only the person knows whether they just started connecting
  from it. The page says so in a warning box with the scheme: "This hands access to an app on this device that
  registered `cursor:`. Only allow it if you just started connecting from that app." PKCE still keeps a code that
  reached the wrong app useless without the verifier, but the person shouldn't rely on it.
- **Deny opens nothing.** A website or a loopback app needs the refusal to stop waiting, so for those the page follows
  `error=access_denied` back. For an app with a scheme of its own the page doesn't: handing a refusal to whatever
  holds the scheme only opens a program for nothing — or for one that isn't the app at all. The server still uses
  the request up (and may still answer with a `redirect_to`, which the page ignores); the page says "You said no.
  You can close this page." The app's own wait times out, as it would if the person closed the tab.
- **`window.location.assign` on Allow, then say what happened.** The browser hands the URL to the OS, which opens the
  app (often after asking). The page can't tell whether it did, so it shows "Opening `<scheme>` on this device…" and,
  after three seconds, "If the app didn't open, open it again. If it still doesn't, return to it and start connecting
  again", with **Open the app again**. That hands the same URL to the OS once more: the request is used up, but if
  the browser's "Open Cursor?" prompt was dismissed the code in it was never redeemed, so this is the way back
  without starting over. If the app did open, it has redeemed the code already, and the second copy is worth
  nothing: a code is redeemed once.
- **An older server still works.** Without `redirect_kind` and `redirect_uri` the page behaves as ADR 0012 said:
  http(s) on the host shown, nothing else. An unknown `redirect_kind` is read as not said. So the UI can ship before
  or after the server.

Code: `lib/oauthConsent.ts` (`followUrl`, `appScheme`, `redirectKind`), `pages/ConnectPage.tsx`.
