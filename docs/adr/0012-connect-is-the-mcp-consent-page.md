# `/connect` is where a person lets an AI app use Brainstorm as them

**Status:** accepted, 2026-12-03.

The Brainstorm MCP (`mcp.brainstorm.world`) lets anyone's AI app — Claude, ChatGPT, an agent on their own
computer — reach their trust graph and Brainstorm account. Every tool needs sign-in, as the person, with any nostr
key. brainstorm_server is the OAuth 2.1 authorization server for it (the plan:
[NosFabrica/brainstorm_server `engineering-team/epics/public-mcp.md`](https://github.com/NosFabrica/brainstorm_server/blob/main/engineering-team/epics/public-mcp.md),
on branch `claude/determined-curie-sb0hpb` until it merges).
OAuth needs a page where the person says yes or no, and the server has no UI and no way to sign anyone in; this app
has both. So the consent page is ours: `/connect`.

## The flow

1. The app sends the browser to the server's `/oauth/authorize`. The server checks the app and the return address
   it registered, parks the request for ten minutes under a random id, and redirects to
   `brainstorm.world/connect?request=<id>`.
2. The page reads `GET /oauth/requests/{id}` anonymously — the id is the secret — for the app's name, its website if
   it gave one, and the host the answer goes back to.
3. Signed in, the person picks Allow or Deny. The page posts `POST /oauth/decide {request, approve}` with the Active
   Account's Session, the same token every other call carries.
4. The server answers `{redirect_to}`: a one-time code on allow, `error=access_denied` on deny. The request is used up
   either way, and the page sends the browser there — except a Deny for an app on this device with a scheme of its
   own, which opens nothing ([ADR 0013](0013-native-app-callbacks-on-connect.md)).

Code: `pages/ConnectPage.tsx`, `services/api/oauth.ts`, `lib/oauthConsent.ts`.

## Decisions

- **A public route, not `RequireAuth`.** Someone arriving signed out sees which app is asking before being asked to
  sign in; the sign-in link carries `next` back to the same request. An Account whose Session lapsed is offered
  Reconnect, as `/billing/return` does, and a Session lost mid-answer doesn't bounce them home and lose the request
  (`handleUnauthorized` redirects only on routes that require a Session).
- **The return address is what the person checks.** The app's name, website and logo are what it says about itself;
  with dynamic registration anyone can call their app "Claude". The host the answer goes to is the server's checked
  fact, so it is printed large, and an app on this device (`localhost`, `127.0.0.1`) is said to be one. Under it,
  for every kind of address, the page says the name is what the app calls itself. The logo is never drawn: a
  picture can be anyone's logo.
- **The app's website is linked only when the return address vouches for it.** A link reading "The app's website:
  claude.ai" lends an impersonator claude.ai's weight. So `client_uri` is a link only for a website whose return
  host is the website's host or below it (`claude.ai` for `claude.ai`, `example.com` for `auth.example.com`; a bare
  top-level domain never counts). Otherwise — another site, an app on this device — the page says, as plain text,
  "Says its website is `<host>`". (`lib/oauthConsent.ts` `appWebsite`.)
- **What the app says is printed as text that can't rearrange the page.** Its name and the hosts are printed inside
  `<bdi>`, with Unicode's format characters (category Cf: bidi overrides and isolates, zero-width spaces) removed,
  so a right-to-left override in "Claude" can't reverse the heading around it. Here and in Connected apps
  (`components/Claimed.tsx`, `shownText`).
- **The page follows only what it showed.** It leaves for `redirect_to` only when that is an https URL on the host
  the person saw (http only for an app listening on this device) — and, from a server that names the exact
  `redirect_uri`, only that URI with the answer appended, a website's URI itself https on that host. Anything but
  printable ASCII is refused. Anything else stops the page with an error, and the app receives nothing. An app on
  this device with a scheme of its own (`cursor://…`) is [ADR 0013](0013-native-app-callbacks-on-connect.md).
- **The page can't be framed.** A site that framed `/connect` could lay its own page over Allow and steer a click
  onto it. nginx answers `/connect` (any case, one trailing slash, as the SPA routes it) with
  `Content-Security-Policy: frame-ancestors 'none'` and `X-Frame-Options: DENY`. Only that page: nothing else is
  known to be safe to forbid, and an nginx `add_header` at server level is dropped by every location that sets its
  own. The service worker leaves that page load to nginx, since the shell it keeps is another path's answer without
  the headers. And the page checks for itself: inside a frame (`window.top !== window.self`) it doesn't load the
  request or show Allow, and offers to open itself in a new tab.
- **A screen reader hears the outcome.** After Allow or Deny the clicked button is gone, so the new heading takes
  focus, and the outcome (and, for an app, the note when it may not have opened) is said in a status region that
  was on the page from the start. A problem is announced whole, its title included.
- **No autofocus on Allow.** Saying yes is a click the person makes on purpose.
- **What it gets, in plain words.** It reads their trust graph and Brainstorm account as them, can change their trust
  preset, and publishes or signs nothing with their keys — the MCP's tools have no key.
- **Revoking is per app, in Settings › Connected apps.** The Account card lists the person's grants
  (`GET /oauth/grants`: app name, where its access goes, when it was connected and last used) with Disconnect per
  app behind a confirm (`DELETE /oauth/grants/{id}`; a 404 is already gone, and the list refreshes). The consent
  page's hint links there (`/settings?focus=connected-apps`). Signing out everywhere still ends every grant at once.
  A deployment without the MCP answers 404 for the list, and the section isn't drawn
  (`components/settings/ConnectedApps.tsx`).

## Since

- **Private-use redirect schemes** (`cursor://…`): [ADR 0013](0013-native-app-callbacks-on-connect.md).
- **Review fixes** (2026-12-03): no framing, the website linked only when the return address vouches for it, untrusted
  text in `<bdi>` without format characters, https for websites, printable ASCII only, focus and announcements
  after an answer.
- **Connected apps in Settings**: above, under revoking.
