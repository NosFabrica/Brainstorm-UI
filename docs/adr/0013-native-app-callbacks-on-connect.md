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
  on the host shown, as before. An app's URI must carry a scheme an app may claim: not http(s), `javascript:`,
  `data:`, `file:`, `intent:` or the rest of the server's list, so a server bug can't turn the page into a script
  runner. Whitespace and control characters are refused outright. (`lib/oauthConsent.ts` `followUrl`.)
- **A warning, not a note, for `app`.** Any program on the device can register any unclaimed scheme, so the scheme
  proves nothing about which app receives the code; only the person knows whether they just started connecting
  from it. The page says so in a warning box with the scheme: "This hands access to an app on this device that
  registered `cursor:`. Only allow it if you just started connecting from that app." PKCE still keeps a code that
  reached the wrong app useless without the verifier, but the person shouldn't rely on it.
- **`window.location.assign`, then say what happened.** The browser hands the URL to the OS, which opens the app
  (often after asking). The page can't tell whether it did, so it shows "Opening `<scheme>` on this device…" and,
  after three seconds, "If the app didn't open, return to it and try connecting again". The request is used up by
  then, so starting again is the only way.
- **An older server still works.** Without `redirect_kind` and `redirect_uri` the page behaves as ADR 0012 said:
  http(s) on the host shown, nothing else. An unknown `redirect_kind` is read as not said. So the UI can ship before
  or after the server.

Code: `lib/oauthConsent.ts` (`followUrl`, `appScheme`, `redirectKind`), `pages/ConnectPage.tsx`.
