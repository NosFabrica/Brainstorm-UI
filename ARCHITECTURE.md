# Brainstorm Shell

## Overview

Brainstorm Shell is a web application built with React, TypeScript, and Vite, providing a user interface for the Brainstorm platform. It integrates Nostr login via NIP-07, offering social graph visualization, GrapeRank reputation scoring, and Web of Trust (WoT) concepts. The application aims to give users insights into their social network and influence within the Nostr ecosystem, including profile metadata fetching, social graph exploration, and NIP-85 service provider activation.

**Anonymous, search-first experience:** Logged-out visitors land on a Google-style search-first home at `/`, and can run searches and view full profile pages using the NosFabrica ("house") trust perspective with no login. Sign-in via NIP-07 stays optional and unlocks the personalized "My WoT" perspective plus account-only pages (Dashboard/Network/Settings/My Panel/Admin/Onboarding), which are hidden from anonymous visitors via a `RequireAuth` wrapper in `client/src/App.tsx` (redirect to `/`, no previews). Routes are code-split: every route except the search-first home, the public profile page (`/p/:id`) and the 404 loads on demand (`client/src/lib/lazyWithReload.ts`, which reloads once if a deploy removed the chunk), behind one `<Suspense>` in `client/src/App.tsx`. Within the eager routes the heavy parts still load on demand: the home's results (`components/search/lazySearchResults`, whose download `main.tsx` starts on `?q=` and every SearchBox starts on focus), tier three's views and list-kind search UI, the profile page's cards (posts, articles, songs, things for sale: `components/share/lazyProfileCards`, which the page starts as it opens) and dialogs (customizer, zap, share), the account menu's body and the tag pickers' command menu. The admin guard lives in `client/src/pages/AdminRoute.tsx` and loads the console as its own chunk. Public routes: `/`, `/search`, `/profile/:npub`, `/faq`, `/what-is-wot`, `/connect` (the MCP consent page, below). The header on public pages shows a subtle "Sign in" button (`client/src/components/SignInButton.tsx` — NIP-07 + KeySignInModal), and locked features (e.g. follow/mute/report on a profile) show inline sign-in prompts. Anon-viewable data calls (`getUserByPubkey/getUserOverview/getUserStats/getUserConnections`) use `optionalAuthFetch` in `client/src/services/api/core.ts`: it routes through `authenticatedFetch` only when a session exists (`brainstorm_session_token` OR `nostr_user`), otherwise a plain fetch with NO redirect/storage-wipe side effects — so anon 401s degrade gracefully (e.g. "Profile not found") instead of bouncing to `/`. **Backend gap:** token-less serving of house-POV profile scores (`/user/{pubkey}/overview|stats|connections`) is coordinated separately; until it lands, anonymous profile data 401s and the page shows the graceful empty state.

## System Architecture

The application uses a React 18 frontend with TypeScript, Vite, Tailwind CSS, and shadcn/ui. Routing is managed by `wouter`. An Express.js backend proxies API requests to mitigate CORS issues, especially for Nostr profile fetching and NIP-05 resolution.

**Key Architectural Decisions:**

- **UI/UX:** Features a dark-theme with glassmorphism, gradient texts, and CSS-only animations. Designs emphasize polished user experiences for login, dashboard, and other core pages, including animated graph backgrounds and custom SVG icons.
- **Nostr Integration:** Utilizes `applesauce-core` for NIP-07 login and profile handling, and `nostr-tools` for `nip19` encoding. Authentication uses a challenge-response mechanism with the Brainstorm backend via kind 22242 events.
- **Data Management:** React Query serves the HTTP API. Per-person reads go through `services/queries/userReads`: one entry per person and resolved perspective (a viewer read with no Account is the house's), and consumers `select` what they draw. `/user/graperankResult` is polled only by `useScoringStatus` (App root) while a run is in flight or was just triggered, and that hook refetches the reader's own reads once when a run finishes. Defaults: staleTime Infinity, gcTime 30 min, no focus refetch. The API's recovery (not the search relay's) refetches only queries that errored or were answered during the outage. The active Account's own slow reads persist to IndexedDB (`lib/queryPersist`: a whitelist, a build-id buster, 24 h at most, dropped on every `queryClient.clear()`, i.e. sign-out and switches).
- **Feature Specifications:**
  - **Authentication:** NIP-07 based challenge-response login with session tokens stored in `localStorage`. Silent re-authentication on 401 (expired token) via `silentReauth()` in `client/src/services/api/core.ts` — automatically re-authenticates using NIP-07 extension without user intervention on hard refresh. Falls back to login redirect if extension unavailable. A 429 on that re-auth (login rate limit) is an ordinary error: nobody is signed out or redirected. All protected pages guard against error flash during auth redirects via `isAuthRedirecting()`.
  - **Dashboard:** The signed-in home: trust status, alerts, and the feed (notes from the people the reader follows, with what the wider network is reading beside it). Supported Clients carousel has 3 slides: Amethyst, Nostria, and a Developer CTA ("Get Your Client Featured") linking to `/faq?tab=developers`. **First screen (2026-10-05):** the greeting is compact (`PageHeader size="compact"`: one line, kicker from `sm` up, no slogan subtitle), the Trust Signals card is one status bar for every cohort (state · updated · Recalculate · View insights; the state reads "Active" once the kind-10040 names Brainstorm, "Scores ready" when published, else progress/failure — never a raw score), and the body carries at most ONE prompt as a line under the title — `lib/dashboardPrompt.ts` picks activate › consent re-ask › invite › publish-assistant; the header's Finish-setup pill lists the rest. The Activate panel, the legacy Select-Brainstorm card, the invite card and the expandable "Your network · Active" badge (with its compatible-clients chips and inline assistant nudge) are gone. Below that the page stays stacked in one column: alerts, then the feed (a two-column desktop and a rail of articles beside the feed were each tried and turned down). `AlertsBanner` is a single row with a text link. **Feed first (2026-12-07):** the page is a feed, in the `reading` width (`lib/pageWidth`), the column a note and its conversation are read in. It has no search box of its own: the `AppHeader`'s is on, as on every other page, and `/` puts the cursor in it (the hero `SearchBox` of 2026-10-12, with its autofocus, is gone). The greeting and the Trust Signals bar stack; on a phone the bar shows the state and its age with Recalculate as an icon button, and its actions drop to their own row only when they don't fit. `components/dashboard/DashboardFeed.tsx` lays the feed out: from `lg`, "Reading from your network" is one row of teasers over "From your network" (`NetworkArticlesStrip`, twelve at most, arrows when it overflows, "See all" to `/reading`); narrower, the two are a Feed tab and a Reading tab (the feed first, both mounted, the tabs stuck under the top bar, the open one kept in the address as `?tab=reading`), and with no articles there are no tabs. The attribution line ("Followed by N accounts you trust") is worded once, in `lib/articleAttribution.ts`. **Network widget (2026-10-12):** the "Your Network" card is gone, and its reach and trust-health tiles moved to the Network page as `NetworkReachStrip` (`lib/networkReach.ts` folds the run's `count_values` by hop range; the card's invented fallback numbers did not move with it).
  - **Network Alerts:** Accounts in the observer's network that verified people report past the backend's threshold (`GET /networkAlerts`, counts only: reporters, muters, followers, hops, influence). The dashboard shows a banner only when a direct follow is flagged — the count, a "new since you last looked" chip, a quieter line for the wider network, and **Manage alerts** (`components/dashboard/AlertsBanner.tsx`). The list and its actions (ignore, unfollow, mute, report) live on `/alerts` (`pages/AlertsPage.tsx`); opening a row shows the reader's history with the account (`lib/interactionSummary`, from their own follows, mutes, DMs on this device and their own notes/reactions/reposts tagging it — never sent anywhere) and who reported it, grouped as people they follow, verified, unverified (`lib/reporterBreakdown`, reporters from `/user/{pubkey}/connections?kind=reported_by`, asked only when a row opens). Ignore/acted state is per account (`hooks/useAlertPrefs`), synced to the account's NIP-78 list; visiting `/alerts` marks the current set seen.
  - **Search Page:** Provides a lookup tool for `npub`, hex pubkeys, and NIP-05 handles, redirecting to the Profile page upon successful lookup. Free-text profile search goes to the search relay (`VITE_SEARCH_RELAY_URL`) over NIP-50, ranked through an `observer:` — see the search relay notes below. People pickers use `suggestProfiles()` (`client/src/services/search`, house Perspective), like the search box. Admin people search uses `searchNostrProfiles()` (`client/src/services/nostr.ts`), which retries with `include:spam` when the house Perspective finds nobody.
  - **Global Trust Perspective (POV):** The selected POV (NosFabrica "house" vs the logged-in user's "My WoT") is a global app-level setting persisted in `localStorage` key `brainstorm_active_pov`. Source of truth: `useActivePov()` hook in `client/src/hooks/useActivePov.ts` (with `getActivePov`/`setActivePov`/`hasStoredPov` helpers, plus same-tab `brainstorm-pov-changed` CustomEvent and cross-tab `storage` event sync). Availability of "My WoT" is gated by `useHasMywot()` in `client/src/hooks/useHasMywot.ts` (true iff `/user/self` returns a `history.ta_pubkey`). **Login default:** if the user has never picked a perspective (`!hasStoredPov()`) AND already has a calculated trust graph (`hasMywot === true`), `HeaderPovChip` auto-initializes the perspective to `"mywot"`; otherwise it falls back to `"nosfabrica"`. The desktop header no longer renders a standalone POV chip. Instead, a small colored badge is overlaid on the bottom-right of the user avatar (indigo with the NosFabrica logo when POV=nosfabrica, emerald with the user's picture/initial when POV=mywot) — see `<PovBadge user={user} />` from `client/src/components/PovBadge.tsx`. The actual switcher lives inside the avatar dropdown menu as the top section via `<PovMenuSection user={user} scope=... />`, mirroring the MobileMenu pattern so there is only ever one dropdown next to the avatar across every authenticated page (Search, Dashboard, Profile, Network, Settings, Admin, UserPanel, FAQ). The auto-default-to-mywot effect (when `!hasStoredPov && hasMywot`) lives in a single `<PovAutoDefault />` mounted once in `client/src/App.tsx` so it runs regardless of which page is active. When `!hasMywot`, the "My WoT" row in the dropdown is dimmed and shows a "Calculate yours →" deep-link to `/settings` (data-testid `link-calculate-yours`). Mobile users still see a "Trust Perspective" section at the top of the MobileMenu drawer. The Search page's previous inline POV switcher inside the search input has been removed in favor of this single global control. **Backend support gap:** search follows the perspective (the search relay ranks through its `observer:`; My WoT only once `useIsSearchObserver` confirms the relay can, see `useSearchPov`), but `/user/{pubkey}/overview`, `/user/{pubkey}/stats`, and `/user/{pubkey}/connections` take no perspective of their own. So Profile/Dashboard scores are always rendered from the logged-in user's personalized graph regardless of the global POV setting (the Network page and the profile connection lists honour it, by requesting the unauthenticated house view when Brainstorm's perspective is selected). The chip on those pages is passed `scope="page-not-supported"`, which surfaces an honest amber warning inside the dropdown ("Scores on this page always reflect your personalized view. House-perspective scores aren't supported by the backend here yet."). Search passes `scope="global"` because the toggle actually drives data there and defensively normalizes `mywot+!hasMywot` to `nosfabrica` before issuing the request.
  - **Profile Page (`/profile/:npub`):** Shows trust score, social reach, risk assessment, shared connections, and raw API data. Allows drill-down into expanded lists and navigation to other profiles. Risk Assessment section shows a "Flagged" indicator (red styling) when the viewed profile exists in the observer's own flagged list (`low_and_reported_by_2_or_more_trusted_pubkeys` from `/user/self`), since flagged status is relative to the observer's trust graph. **Connection pills (Option B):** Each row in the expanded Followers/Following/Mutual/Shared panels renders at most two clustered relationship pills via `deriveConnectionClusters()` in `pages/profile/connectionModel.ts` — a teal **owner ↔ them** pill (Mutual / Follower / Following with ↔/←/→ icons) reflecting the profile owner's relationship, and an indigo **you ↔ them** pill (Mutual with you / Follows you / You follow) reflecting the logged-in user's relationship. Replaces the previous 4-word-pill layout (Following/Mutual/Shared Follower/Shared Following) which was redundant and confusing. Mute/report pills still render as their own separate badges next to the cluster pills. The current section's own group key is still filtered out (e.g. inside the "shared_followers" panel, the "Follows you" you-cluster pill is suppressed). Test IDs: `pill-owner-<link>-<pk8>`, `pill-you-<link>-<pk8>`. Expanded panels for report/mute sections fetch metadata directly from Nostr relays on expand: kind 1984 events for reports (showing report type badge, relative timestamp, reason) and kind 10000 events for mute lists (showing mute list update timestamps). Report type badges use color-coded styles (spam=amber, impersonation=red, nudity=pink, illegal=red, profanity=orange, other=slate). **POV mitigation (frontend-only — `/user/{pubkey}/overview|stats|connections` take no perspective):** Search → Profile navigation appends `?pov=nosfabrica|mywot` reflecting the user's POV at click time; the Profile page reads the URL POV (preferred) or the global POV via `useActivePov()` to derive `effectivePov`, which is compared against the always-personalized `RENDERED_POV = "mywot"`. When `povMismatch === true`, a dismissable amber banner (`banner-pov-mismatch`) renders at the top of the profile header card explaining the gap and linking to a FAQ entry. The Brainstorm score badge in the header is now a **dual-meter widget (Variant B)**: when a NosFabrica-perspective rank is known (`ProfileSeed.wotRankNosfabrica` from the search seed, else `apiClient.getHouseInfluence`), two side-by-side mini meters render — left = NosFabrica (indigo `#6366f1`, `meter-nosfabrica`), right = You (emerald `#10b981`, `meter-you` from personalized API) — with a small agreement chip below ("Both perspectives agree" / "Slight difference · N pts" / "Perspectives diverge · N pts"). When no NosFabrica rank is known, it gracefully degrades to a single "You" meter (no empty cell). Tier color and confidence banner stay anchored to the personalized score — the mismatch banner carries the perspective story instead of letting colors flicker between Search and Profile.
  - **Network Page:** A CRM-style social graph explorer for managing connections by group with filtering and search. Includes a "Flagged" group (red `#ef4444`) sourced from the API field `low_and_reported_by_2_or_more_trusted_pubkeys`. Detail panel shows a "Flagged" badge when the user is in the observer's flagged list (not from per-profile API data). **Perspective (2026-10-05):** the page follows the Brainstorm / My perspective toggle like the profile connection lists do (`lib/networkPerspective.ts`: the reader's own when signed in, calculated and chosen; else Brainstorm's via `house: true` on `/user/{pubkey}/connections|stats|overview` and `/user/{pubkey}`), and says so in a line under the title with the Verification Score explainer — no second switch there or on the connection lists: the perspective is changed in the account menu alone, and pages state the result. **One trust signal per row:** the avatar's tier ring and the shared `VerificationCoin` (`components/network/NetworkProfileCard.tsx` `trustAvatar`), following the display mode and granularity settings and showing Flagged; the hand-drawn hollow ring beside each row is gone. Group pills and chips read as directions ("Follows you", "You follow", "Muted you", …; `networkGroups.tsx`), and the trust filters are the ladder's rungs (`ladderFor`) in its colours.
  - **FAQ Page (`/faq`):** Product-specific FAQ with two-tab layout ("Using Brainstorm" for end users, "For Developers" for NIP-85 client integration). Supports `?tab=developers` query param deep-linking. Uses accordion Q&A pattern matching WhatIsWotPage style. Accessible to both authenticated and unauthenticated users. Linked from user dropdown menu (above Settings) and mobile navigation (above "What is WoT?") on all pages.
  - **What is WoT? Page:** An educational resource with interactive trust scenarios.
  - **NIP-85 Service Provider Activation/Deactivation:** A guided process for activating Brainstorm as a NIP-85 service provider (Kind 10040 event). Users can also deactivate from the Settings page, which publishes a replacement Kind 10040 event with empty tags to relays, clearing the provider declaration. Deactivation clears `brainstorm_nip85_activated` from localStorage and reloads the page. Functions: `signNip85()` and `signNip85Deactivation()` in `client/src/services/nostr.ts`.
  - **Settings Page:** Manages NIP-85 status (activate/deactivate/republish), GrapeRank calculation triggers, and trust perspective settings. NIP-85 and GrapeRank buttons are disabled when `hasNoFollowing` is true (user has no follows). Trust Perspective presets (Relax/Default/Strict) are functional and **server-persisted**: picking one PUTs `/user/graperank/preset` and invalidates the stats / overview / connections queries (`invalidatePresetDrivenReads` in `client/src/hooks/useTrustPresetSync.ts`) so Dashboard, Network and Profile reload under the new preset. The preset carries three per-relationship cutoffs (follower/muter/reporter) that only the backend knows — the frontend sends no threshold and renders the `verified` / `tier` fields the endpoints return. `localStorage["brainstorm_trust_preset"]` is now just a cache of the server's answer. Utility module: `client/src/services/trustThreshold.ts` (preset ↔ backend-name mapping and the fixed tier bands only). Includes a "Contact & Support" section at the bottom with two cards: "List Your Client" (developer outreach for NIP-85 client listings) and "Get in Touch" (general support), both linking to `support@nosfabrica.com`.
  - **Admin Dashboard (`/admin`):** NosFabrica Macro Admin Dashboard accessible only to whitelisted pubkeys (configured in `client/src/config/adminAccess.ts`). Features: KPI cards strip (Total Pubkeys, Followers, Following, Queue Depth, Reports Filed), tab-based navigation (Overview, Activity, Users, Assistants, System Health), sortable/searchable/paginated user directory from graph data, GrapeRank pipeline status, relay and API health monitoring, infrastructure overview, and activity log. The "Assistants" tab surfaces Brainstorm Assistant publish metrics (total assistants, total publishes, last 24h/7d, last publish time) and a per-user publish history table backed by `/admin/assistants/stats`, `/admin/assistants`, and `/admin/assistants/:pubkey/history`. Unsupported admin API endpoints show "Not Connected" status badges. Admin link appears in profile dropdown menus (amber-styled) and MobileMenu only for whitelisted pubkeys. Non-admin users are redirected to `/dashboard`. Expanding any user row in the Users tab renders a **Nostr Health** card (`client/src/components/admin/NostrHealthCard.tsx`) under the Identity strip with two live-from-relays panels: Trust Provider List (kind 10040) with per-tag checks (event present, `30382:rank`/`30382:followers` tags, inner pubkey matches assigned TA, relay hint matches `VITE_NIP85_RELAY_URL`) using existential ("any matching tag wins") semantics matching `isUsingBrainstorm`, and Profile Metadata (kind 0) with avatar/name/nip05/about plus a Brainstorm Assistant detection badge (green when the `website` field references a known Brainstorm host) and an "Assigned Brainstorm Assistant" sub-section that fetches the assistant's own kind 0 (resolved from admin-assigned `taPubkey`, falling back to `30382:rank`/`30382:followers` inner pubkey from kind 10040; "Self-assigned" badge when the assistant pubkey equals the user). Both panels include collapsible raw-JSON viewers with copy buttons. When a user has multiple `30382:rank` or `30382:followers` tags published in their kind 10040, an "All published tags" disclosure surfaces every tag with per-tag pubkey/relay pass-fail badges (winner = green "Active", non-matching = amber "Stale", non-matching but harmless = neutral "Duplicate"); the overall status pill bumps to amber "Issues found" when stale duplicates exist so admins can detect leftover/old tags from prior activations. Backed by `checkNip85Health()` in `client/src/services/nostr.ts` (`Nip85TagDetail` type, `rankTags`/`followersTags` arrays).
  - **My Panel Page (`/panel`):** Web of Trust management center for logged-in users. Features: Account Overview header strip (pubkey, NIP-85 status, network size, last calc timestamp), Brainstorm Assistant Profile publishing (kind 0 event with website field — calls backend endpoint with graceful "Coming soon" fallback if 404), Invite & Add Users section (shareable invite link + add-by-npub lookup), Network Score Monitor (sortable/searchable table of followed accounts with trust scores, tier badges, and trend indicators comparing to locally cached previous scores), Trust Attestation History (chronological log of TA publish events with timestamps, event kind, relays, success/failure status), and DCoSL Lists scaffold (Coming Soon placeholder). API method: `apiClient.publishBrainstormAssistantProfile()` in `client/src/services/api/` (`apiClient` spreads its per-area modules).
  - **Dashboard Empty State:** When users have no follows (`hasNoFollowing`), the dashboard hides the Network Health section and recalculation panel, showing only the welcome header with "Set up your trust network" subtitle and the "No follows yet" banner. Trust Signals badge shows step-specific status during calculations: "Calculating…" → "Publishing…" → "Complete".
- **Performance Optimizations:** Includes 60-second timeouts for server proxy routes, fetches the logged-in user's profile metadata (kind 0) immediately at login (fire-and-forget in `completeLogin` in `client/src/services/nostr.ts`) so the avatar/name appear sooner instead of waiting for the dashboard to mount — `setCurrentUser` dispatches the `brainstorm-user-changed` event on profile-field changes (not just pubkey changes) so the header/menu re-render reactively, and the dashboard's `profileQuery` stays gated on missing name/picture so it skips the duplicate fetch once login populates them. **Profile fetches are relay-only.** `fetchProfile()`/`fetchProfileEvent()` in `client/src/services/nostr.ts` read kind 0 from the store, the device cache, then the author's outbox relays merged with `PROFILE_RELAYS`; no HTTP gateways are asked. Bulk loads (`fetchProfiles`, `fetchProfileMap`) go through the shared author queue (`services/authorProfileQueue`: store, device, then the search relay) and ask the other profile relays only for whoever it can't place. Note: there is no Express backend in this project — `npm run dev` runs Vite only and production is a static file server, so all Nostr fetching happens directly from the browser (CORS matters). Uses branded loading animations. Network page search uses on-demand debounced profile fetching (500ms delay, batches of 50, max 500 uncached profiles) instead of eager bulk loading — keeps initial page load fast while enabling name-based search across the full group.

## Where the code lives

- **Pages and their parts.** A page's file holds its state and wiring; what it draws and the
  hooks only it uses sit in a folder beside it, named for it. `pages/admin/` has a folder per
  console tab (`overview/`, `activity/`, `users/`, `assistants/`, `health/`) and, at its root,
  what the tabs share: the types, `format`, `failures`, `metrics`, the header's KPI cards and
  `useTriggers`, through which every GrapeRank trigger claims its people in the console's
  in-flight set (`components/admin/users/useInFlightTriggers`). `pages/profile/` holds the
  admin-only analytics profile's parts (`connectionModel`, `useSectionRows`, the cards and
  dialogs), `pages/settings/` the Settings cards and their actions, `pages/network/` the
  Network page's header, filters, results and `useRowScores` (each row's score, cached per
  perspective and, for the reader's own, per viewer and preset), and `pages/agentsuite/`
  My Panel's cards, its form hook and its model.
- **The chat in the drawer** is capabilities and instructions (ADR 0015). `lib/assistant/turn.ts` is the
  one loop; each capability (lists, posts, actions, feed, pages, settings, search, screens, relays, screen) is a module in
  `lib/assistant/<capability>/`, listed in `lib/assistant/capabilities.ts`, with its port in
  `services/assistant/` and its entries and cards in `components/items/assistant/<capability>/`. What
  the model is told is markdown under `brainstorm-assistant-skills/<area>/` at the repo's root, checked and indexed at
  build time by a vite plugin (`virtual:assistant-instructions`), and mostly read on demand.
  `lib/assistant/prompt.snapshot.md` records what a model call carries. Guides:
  `docs/agents/assistant-capabilities.md`, `docs/agents/assistant-instructions.md`.
- **Screens** (ADR 0016, `FEATURES.chatScreens`, staging first) are programs the chat writes to rank and lay out Nostr
  posts its own way. `services/assistant/screenFrame.ts` runs one in a worker inside a hidden sandboxed iframe
  (`client/public/screen-frame.html`) with no origin and no network; `services/assistant/screens.ts` answers the few
  reads it may ask for; `lib/assistant/screens/view.ts` checks what it lays out, and `components/screens/` draws it, in
  the chat and at `/screens`.
- **Acts** (ADR 0017, `FEATURES.chatActions`, staging first) are follows, mutes, reports, reposts and reactions the chat
  proposes or a screen offers. `lib/assistant/actions/act.ts` is the model, `components/acts/ActCard.tsx` the card, and
  `services/assistant/actions.ts` signs one only when its card is pressed.
- **Search and tags behind their barrels.** `services/search.ts` and `services/tags.ts` are
  the only entry points; the work is in `services/search/` (`tabs`, `query`, `stream`,
  `counts`, `lists`, `suggest`, `sideAsks` for the per-row side-socket questions) and
  `services/tags/` (the catalogue, a tag's detail, a profile's tags, pins, comments,
  assertions, writing and publishing). Import from the barrel, not a module inside, so a
  module can move without its callers.
- **Which surface draws a kind** is decided in one place, `lib/kindSurfaces.ts`: an ordered
  table whose first matching row gives the event page (`EventScreen`) its hero and the
  gates around it, and whose `embed.kinds` say how a quote of the kind is drawn
  (`EmbeddedNoteCard`, `ThingAddressRef`, a search row's own card). `lib/embedKinds.ts` is the
  leaf it and `lib/embedShape` both read: the quoted kinds, and what each shape needs the
  event to hold. A new kind gets a row there, not a branch in a surface;
  `kindSurfaces.characterisation.test` records every surface's decision for every fixture.

## What the store trusts

The pool and the `eventStore` check what relays send on the way in, so no caller has to.
Screens render Nostr data from the store (ADR 0005); the reads that still keep a relay
answer in component state are listed in `eslint.config.js` (`DEFERRED_STORE_READS`), and lint
refuses any other relay read in `components/` or `hooks/` outside a store ask.

- **An answer must match its question.** The pool drops any EVENT a relay sent that the
  REQ's filters (as sent on the wire) don't match (`onlyWhatWasAsked` in
  `lib/relayPool.ts`, `answersFilters` in `lib/relayAnswers.ts`); a NIP-50 `search` term is
  the relay's to judge. Without it, a relay asked for one key's contact list could hand over
  another's, and every "newest wins" read would take it for the user's own.
- **Accounts we don't show never get in** (`lib/blockedAccounts.ts`, brainstorm_server's `/blocked`).
  The pool drops their events, whichever relay sent them; `eventStore.add` refuses them (device
  cache, search head start); `readEmbeddedEvent` won't read one out of a repost. The list is private:
  the app gets only the first characters of each key, and asks about the few accounts that match.
  Those wait for the answer, everyone else doesn't. A new way of reading events that skips both the
  pool and the store must call `showableNow`. Pages under `/p/:id` go through `ShownAccount`.
  The reader's own lists are never left out: an edit is built on them, and one that went missing
  would be published over as empty. When someone already on the screen turns out to be blocked, the
  query cache goes and the page starts over (`hooks/useBlockedLate`).
  Blocking doesn't remove anything from a relay, and the link previews nginx fetches for `/p` and
  `/e` (`/__og/`) don't check it.
- **Signatures first, deletions included.** The store verifies every signature
  (`lib/verifier`), skipping only a second copy of an event it holds: the same id, over a
  body that hashes to it (a held id over another body is a forgery and is checked). A kind 5
  is always verified, by `verifySignature` itself, before the delete manager acts on it, so a
  forged deletion can't remove someone's events; and `add`
  answers null for an event its author deleted, so nothing passes a deleted event on as
  kept (`lib/eventStore.ts`, `isDeleted`, `deletions$`).
- **One-shot asks of the search relay** go through `lib/searchOnce.ts`: an event counts only
  if it answers the filters and the store keeps it, the store's copy is what comes back (a
  newer held version of a replaceable included), and `answered` tells EOSE ("the relay has
  none") from a refusal, a broken socket or the deadline ("it didn't say").
- **Links from other people's events** go into `href` and an iframe's `src` through
  `lib/safeHref.ts` (`safeHref`, `httpsHref`, `sameOriginPath`), which reads the scheme as the
  browser will and allows http(s) only (mailto when asked), so a `javascript:` url in a tag
  never runs on our origin. A lint rule in `eslint.config.js` (`RAW_TAG_LINKS`) refuses a
  tag reader (`tagVal`, `tagOf`, …) put straight into either attribute.

## Relay routing (NIP-65 / outbox model)

`client/src/lib/relayRouting.ts` is the single answer to "which relays". Read an
author from the relays they **write** to; send an event that names someone to
the relays they **read** from; stamp `e`/`a`/`p` tags with a relay hint.
`PROFILE_RELAYS` in `lib/relays.ts` is a floor under both, never the whole
answer. `publishRelaysFor()` composes a publish's destination set, and
`publishToRelays(event, extraRelays)` unions anything a call site adds.

Our search relay (`VITE_SEARCH_RELAY_URL`, `wss://search.brainstorm.world/`) is
in both read floors (`PROFILE_RELAYS`, `CONTENT_RELAYS`): it indexes far more
than the public relays. It refuses a plain read without sign-in, so the pool's
relay adds the NIP-50 `include:spam` token to any filter sent there that has no
`search` of its own (`withSearchToken`, `lib/relayPool.ts`). It is an index, not
a publish target: publishes leave it out. One exception fills its gaps: an event
page (`/e/…`) asks search and the pointer's relays (its first few hints beside
the floor) at once, shows whichever answers first, and hands search a copy it
lacks or holds an older version of; an event the device already holds is checked
against search alone. Only once search has answered, never a NIP-70 protected,
ephemeral or expired event, and once per device (`services/eventPageLoad.ts`,
`services/searchSeed.ts`). Search takes any signed event, anonymously. A bare
`brainstorm.world/<bech32>` is 301'd by nginx (relative Location; lowercase ids
only, the SPA lowercases the rest) to `/p/` (npub, nprofile) or `/e/` (note,
nevent, naddr), the njump shape; `RootEntityRedirect` in `App.tsx` does the same
in dev.

My-WoT search is offered (once the Account has an assistant, `useHasMywot`'s `taPubkey`) only
when the search relay already ranks through the Active Account: one REQ on the search socket,
`{kinds:[0], limit:1, search:"observer:<Active Account>"}`. The observer gate fails closed, so any
profile back means a projected rank (`isSearchObserverOnRelay`, `services/searchObserver.ts`).
Nothing back, an error or a timeout is "not yet". While the relay is still projecting a new
assistant's cards, ranking can be partial for a few minutes. A "yes" is kept for the session
(re-asked if the Account's 10040 changes); a "no" is re-asked every minute.

A read with many authors goes through `planOutboxReads()` + `requestAllByRelay()`
instead, so each relay is asked only about the authors it serves, under a
connection budget chosen by set cover. `planInboxReads()` is the same plan over
people's read relays, for what was sent TO them: an OpenFumes claim's zap
receipts are asked of the inboxes of the reporter it pays and the scorer that
signed it, over the floor (`services/search/zapReceipts.ts`).

The routing table has to be **loaded** — a kind-10002 the event store never saw
is not a routing decision, it is the fallback wearing one. `loadRelayList()`
does that, bounded to 2.5s with a five-minute miss cache. Rationale, caps, and
what stays default-routed: [docs/adr/0003-nip65-outbox-routing.md](docs/adr/0003-nip65-outbox-routing.md).

## Warming the routing table

Routing is needed when an event is SIGNED, which is the worst moment to look it
up: a lookup then is dead air before the signer prompt, and one that loses its
race publishes to the default relays and misses the recipient's inbox silently.

So: **anything that puts a person or a note on screen warms the relay lists of
the people it names** — `warmRelayLists(pubkeys)` in `lib/relayRouting.ts`,
fire-and-forget and bounded. It is already wired into `fetchProfileMap`,
`fetchProfiles` and `fetchProfileEvent`, which is how every surface showing a
person or a note resolves its authors; a surface that renders people some other
way needs the call adding.

## Durable event cache

The `eventStore` is in-memory, so every reload used to rebuild the routing
table from relays: NIP-65 list, then contact list, then profile — two dependent
round trips before the app knew who you followed.
`client/src/lib/eventCache.ts` keeps the small replaceable kinds (0, 3, 10002,
10040, 10050) in IndexedDB, plus the active account's own mute list (10000), and
hydrates the ACTIVE account's own back into the store at boot, from `main.tsx`,
before the first render.

It is also the address loader's `cacheRequest` — step one of the loading
sequence, ahead of any relay — so other people's profiles and relay lists come
off disk too. Entries are kept until evicted. A hit ends the sequence, so to
keep a relay list seen once from pinning its author forever, an entry older
than its freshness window (30 minutes for routing, an hour for profiles) still
answers but is refreshed from the relays behind the answer.

Three rules it lives by: hydrated events are **signature-verified** (IndexedDB
is writable by anything with script on the origin, and a forged kind-10002
steers where we publish); everything hydrated is **revalidated** against the
relays straight after (the address loader stops at its first hit, so a cache
without a refresh would pin a user to a stale relay list forever); and the
cache is **dropped on sign-out**. Rationale:
[docs/adr/0003-nip65-outbox-routing.md](docs/adr/0003-nip65-outbox-routing.md).

Every signature goes through `lib/verifier`: noble until the wasm libsecp256k1
build (`nostr-wasm`, a lazy chunk) has loaded, then wasm, about 4× faster. The
store skips verifying an id it already holds, and a signature verified this
session is not checked again. The boot revalidation runs when idle, on the first
four relays of the cached list, and asks kinds 3/10000 under the hooks' own
`askOnce` key so the two never ask twice. Device reads use exact
`kind:pubkey:` keys. Above 20,000 events the store is pruned when idle
(`lib/storePruning`); replaceable kinds and the signed-in accounts' own events
are never dropped. Sockets stay open for minutes only for the search, profile
and inbox relays; the rest close after the library's 30 s.
After the first render the search relay's and the first two profile relays'
sockets are opened ahead of any read (`services/warmConnections`), except on a
slow connection or with data-saver on.

## Where tags are read from

Two sources, by what the surface needs:

- **Search** (the popup's tag rows, the People tab and the Everything strip) reads the
  **search relay**. Each tag is a kind-30392 list of the people who carry it, per
  perspective: `title`, `description`, `observer`, `source-tag` (`[id, tag author, slug]`)
  and, in the content, `members: [{pubkey, endorsements, disputes, score}]`, best first. One
  ask by the words answers in well under a second (`services/searchTags.ts`,
  `hooks/useSearchTags.ts`). A lists-only ask (`kinds:[30392]`) returns every observer's copy,
  so the client keeps the one whose `observer` is the perspective it asked through; asking for
  `kinds:[0,30392]` also returns each list's people right behind it. The relay matches words
  and prefixes, not typos.
- **Browsing and tagging** (the tags page, a tag's page, a profile's tags, the tag picker) read
  the **tag hub** (`services/tags`), because they need every tag and who applied it. That
  is a walk of the whole catalogue and is slow; search must not depend on it.

## Private messages (NIP-17)

`services/dm/` runs one `DmEngine` per Active Account from sign-in: a live
subscription for wraps since the last visit (minus NIP-59's two-day back-dating,
at most a week) and a per-relay history pager below it, driven by on-screen
relay markers (`lib/dm/pager.ts`, ported from Amethyst). Wraps are opened by the
account's signer — in the background only for a local key; extensions and
bunkers wait for Messages to open — and kept sealed with the device key in
IndexedDB (`lib/dm/cache.ts`), dropped on sign-out. The store groups messages
into Chats by participant set; `lib/dm/inbox.ts` shelves them into Chats and
trust-sorted Requests. UI: `pages/MessagesPage.tsx` and `components/messages/`;
inbox relays (kind 10050) and preferences: Settings › Trust & search.
Rationale: [docs/adr/0004-nip17-private-messages.md](docs/adr/0004-nip17-private-messages.md).

The engine (`services/dm/engine.ts`) composes parts that share one `DmCore`
(`core.ts`: the account, the message store, the wraps already accounted for and
the one `stopped` flag that only `DmEngine.stop` sets) and one `Clock`
(`clock.ts`: seconds, the signer's stopwatch and every timer, so tests drive
them all). `InboxLink` (`inboxLink.ts`) is the live subscription and the history
paged below it, over `transport.ts`, which waits for NIP-42 sign-in on inbox
relays. `WrapOpener` (`wrapOpener.ts`) queues arrived wraps newest first and
opens them a few at a time at the signer's pace, only once permitted for an
extension or a bunker. `DeviceCache` (`deviceCache.ts`) keeps what this device
holds (the wraps seen, the opened messages sealed at rest, the paging state, the
outbox) and stops writing once the cache is cleared. `Outbox` (`outbox.ts`) seals
and wraps a message or reaction once per recipient, publishes to each one's inbox
relays and keeps it until everyone has it.

`services/dm` loads only once an Account is active (`services/dm/boot`); the
badge, title count and notifications read the running engine from
`services/dm/current`. At start the engine fills `seen` from the cache's keys and
connects at once; the newest 300 kept messages open immediately, the rest when
idle, or all at once when Messages opens.

## Search performance

- **Snapshots.** `searchStream` coalesces arrivals to one `onSnapshot` per
  animation frame (50 ms timeout in hidden tabs); the first hit, EOSE, errors,
  CLOSED and page turns go out synchronously. Result cards are `memo`'d and
  SearchResults keeps their props' identities stable, so a frame redraws only
  the rows that changed.
- **Side sockets.** Beside the pooled search socket there are two kinds of side
  socket to the search relay, both outside the pool and never signed in, so
  their filters must carry a search token. `openSideSearchRelay()` gives one-shot
  sockets for tab and category COUNTs. `leaseSideSearchRelay()` gives one shared
  socket for per-row questions (note engagement, repo counts, app endorsement
  counts, typeahead person content) that closes 15 s after its last lease.
- **Rows** use `content-visibility:auto` with `contain-intrinsic-size:auto`;
  SearchResults turns it off for the frame in which it restores a remembered
  scroll position.
- **Shared, read-only parses.** `parseNoteContent` (LRU of 500 texts) and
  `decodeEntity`/`decodeNostrEntity` (LRU of 2,000) hand every caller the same
  objects, frozen in development. Device settings read by every coin and ring
  (`useScoreDisplayMode`, `useTierGranularity`) go through `hooks/deviceSetting`:
  one store per setting, one pair of listeners.
- **On-demand parts without React.lazy.** The account menu's body and the tag
  pickers' command menu (`components/share/lazyCommandUi`) are warmed on idle,
  hover or focus and drawn synchronously once loaded, so the trigger keeps its
  focus and Radix focuses the real content. Tier three's views sit behind
  `ItemPage`'s Suspense; a list kind's search parts are stand-ins that load
  `ListKindSearch`'s chunk the first time one is drawn. A new view or kind keeps
  its UI out of `itemViews`/`listKinds`, which are in the entry.
- **Pages are fetched ahead.** Code: the likely next pages while the browser is
  idle, one at a time, by who is visiting (`WARM_PAGES` in `App.tsx`,
  `lib/warmRoutes`). Code and data: a link the reader reaches for (150 ms under a
  mouse, 60 ms under a finger that isn't scrolling, keyboard focus), by one
  listener at the root (`lib/linkIntent`) with `PAGE_CODE`, App.tsx's one map from
  path to page; `services/linkData` asks for a person's profile or the first page of
  their followers under the pages' own keys, and for nothing else (never a
  conversation). A button that navigates says where with `data-to`, and brings its
  page's code at once. Nothing on Data Saver or a slow connection, and never because a
  link came into view. A new page goes in `PAGE_CODE`.

## Browser history

`lib/historyState` owns `window.history` ([ADR 0019](docs/adr/0019-one-owner-of-browser-history.md)):
installed in `main.tsx` before the first render, it stamps every entry the app makes. Built on it:

- `lib/scrollMemory` puts an entry's scroll position back, on Back, Forward and reload.
- `hooks/useUrlParam` (a tab, in the address), `hooks/useEntryState` (a sort or filter, on the entry),
  `hooks/useBackToClose` (anything over the page; the shared dialogs, sheets and drawers have it built in).
- `hooks/useGoBack` and `components/UpLink`, for the buttons in the page.

Which to use when: [docs/agents/back-navigation.md](docs/agents/back-navigation.md).

## Installed app (PWA)

The app installs to a home screen, dock or Start menu from `client/public/site.webmanifest`
(icons, maskable icons, shortcuts, screenshots, a share target and a `web+nostr:` handler,
both landing on `/open` → `lib/openTarget`). iOS reads its own tags from `index.html`:
`apple-mobile-web-app-*`, the full-bleed `apple-touch-icon.png`, and a launch image per
screen size. `scripts/pwa-assets.mjs` draws all the raster art from `favicon.svg`;
`lib/pwaAssets.test.ts` holds the manifest, the files and `index.html` to each other.

- **Service worker** (`client/src/sw/sw.ts`, served as `/sw.js`): page loads
  network-first with the cached shell as the offline/slow fallback, hashed assets
  cache-first, everything else untouched. Updates wait for the page:
  `lib/serviceWorker` swaps a same-build worker in quietly and shows
  `AppUpdatePrompt` to an older page. Rationale: [docs/adr/0006](docs/adr/0006-service-worker-network-first-shell.md).
- **Notifications** go through the worker (`showAppNotification`); a tapped one
  focuses the open app and navigates (`onOpenUrl`). The unread count is also on the
  app icon (`lib/appBadge`).
- **Creating** (`/create`; staging only, `FEATURES.articles`): one page for whatever is made to be
  published. It opens on an empty post (`components/write/WritePost`), which can go on into a thread and is
  published in one press; asked to, it turns into an article with its words kept (`lib/turnInto`). What the
  other kind can't hold (a title, formatting, photos, the people named) is never let go of: the first stays
  among the drafts, listed at `/create/drafts`. That list is every draft the person has: the posts
  (`lib/postDrafts`) and articles begun here, the answers begun under posts, and what waits in the chat.
  The chat hands those over (`useAssistant().watchDrafts`), since a page can't read its store; a post
  drafted there moves here with "Open in Create". Beside it, `/create/published` lists their own posts and
  articles from the EventStore. **Events and polls** are under More (staging only, `FEATURES.chatEvents` and
  `chatPolls`; `components/write/WriteMade`): each is a draft among the posts (`PostDraft.makes`), filled in
  with the fields the chat's cards have (`components/share/MadeParts`) and looked over before it goes out. `/write`, where articles were written before, redirects.
- **Articles** (on the same page): long-form content (kind 30023)
  written in place, set as the reader sets it. The editor is ProseMirror and loads with the page
  (`components/write`); what it holds, keeps and publishes is Markdown (`lib/articles`), and what it
  can't write (a table, HTML) it gives back letter for letter. Drafts are kept in the browser, per
  account, and outlast signing out. Each, and each post begun here, also goes to the writer's own relays, encrypted to their key
  (kind 31234, NIP-37; `services/draftSync`), for their other devices: by itself with a key held
  here, and with an outside signer only once they press for it. Written further on two devices, both
  versions are kept (`lib/draftMeet`). A thread that stopped partway stays on the device publishing it, so
  it can't go out twice. A suggested change is kept beside the draft and drawn over the
  story: it becomes the words only when the writer keeps it. The chat plans and drafts one
  (`lib/assistant/articles`) and sits beside it on its page (`useAssistantPage` `beside`); the two
  meet only in the kept draft, so what is typed meanwhile is never written over.
  **Photos** are there only where a deployment names a server that checks each one before anyone sees it
  (`VITE_PHOTO_SERVER` → `FEATURES.photos`), and are sent nowhere else. `services/photos` redraws each
  first, which turns it upright, sizes it and drops what the camera wrote in it. In the story one is a
  Markdown image, its title the caption; sizes travel as `imeta` tags (NIP-92), so a page holds each
  one's place before it loads. A photo is sent as it is added: its address works before the article is published.
  The same switch adds photos, a video or audio to a post, and photo sets and videos as things of their own
  (`lib/postFiles` holds the rules; `lib/postTemplate` makes kinds 1, 20, 21 and 22). They stay one post draft, its
  `as` saying what it is made as, so switching loses nothing. `services/postUploads` cleans and sends each file apart
  from the page, so leaving it doesn't stop them: photos are redrawn, and `lib/onlyMedia` keeps only the picture and
  sound of a video or recording, turning down one it can't clean. A file taken out or discarded is asked to be
  deleted, never one another draft holds or that was published from this device.
- **Replies and mentions** (`/notifications`, the bell in the header; staging only,
  `FEATURES.notices`): replies, comments, quotes, mentions and reposts that `p`-tag the
  reader, read from their inbox relays (`services/notices`) and sorted by `lib/notices`:
  people they follow, or whom their own web of trust puts at the verified line
  (`services/readerScores`; the house's scores until they have their own), count under
  "Your network"; everyone else waits under "Others". The work is
  in a chunk fetched after the page (`components/notices/NoticesHost`), which looks each
  minute while the app is open; a closed app hears nothing. When they last looked and the
  device switch are kept on the device (`lib/noticePrefs`).
- **Coming back** (`lib/appResume` → `services/appResume`): relays skip their
  reconnect backoff (`wakeRelays`; the DM live subscription's retry is woken too),
  a newer build is looked for, and after 10 minutes away the API queries are
  refetched (the app has no pull-to-refresh); the relay-backed tag reads keep their
  own staleTime. The DM outbox retries on return.
- **In the installed app only**: Back in the header on screens reached in-app
  (`HeaderBar`; there is no browser toolbar), persistent storage asked for at
  sign-in (`lib/persistentStorage`), the main screens precached, and on iOS a note
  on `/login` that the app's sign-in is separate from Safari's.
- **Install offer**: "Install the app" in the account menu, under "Help & more", opening Chrome's
  prompt (`lib/installPrompt`) or the Share-sheet steps on iOS (`InstallApp`).
- **Status bar**: `theme-color` follows the page's background (`lib/themeColor`).
- **Fonts** are bundled (`@fontsource`), not fetched from Google, so an offline
  launch has them. Figtree's Latin face is preloaded from `index.html` (a build
  hook in `vite.config.ts` writes the hashed name).
- **Carried across deploys**: `/brand/` and `/icons/` entries move into the new
  build's cache on activation. In the installed app, `/img/` thumbnails are kept
  cache-first (500 entries, 7 days, oldest out first). Hashed images over 1.5 MB
  are served but not cached.

Real-device checks before shipping a change here: `docs/agents/pwa-checklist.md`.

## Delivery (nginx)

- Hashed `/assets/` are immutable for a year and served from build-time `.gz`
  (`gzip_static`); everything else is gzipped on the fly at level 6, proxied
  clients included. HTML is `no-cache`.
- `public/` art (`/brand/`, `/icons/`, `/splash/`, `/screenshots/`, root images)
  is fresh for a day and stale-while-revalidate for a week. The Dockerfile sets
  each file's mtime from its content hash, so ETags change only when the file does.
- **Runtime config**: `docker-entrypoint.sh` inlines the substituted `config.js`
  into index, 200 and 404 between `<!--CONFIG-START-->` and `<!--CONFIG-END-->`,
  so no page load waits on `/config.js`. Dev and the APK load `/config.js` from
  the tag between the markers.
- **Security headers**: every response carries a Content-Security-Policy,
  `X-Frame-Options: DENY` (and `frame-ancestors 'none'`), nosniff,
  `Referrer-Policy`, `Permissions-Policy` and HSTS. `docker-entrypoint.sh` writes
  them to `/etc/nginx/security-headers.conf` after inlining the config, because
  `script-src` names each inline script by its SHA-256 and the config's is only
  known then; a new inline script in `index.html` is hashed with no change here.
  The policy allows our own scripts, those inline hashes and wasm (the signature
  verifier), and any `https:`/`wss:` connection (relays, NIP-05, LNURL and Blossom
  live wherever their owners put them), media from anywhere, and `https:` frames
  (the video and map players); `frame-ancestors 'none'`, no objects. `CSP_MODE` is
  `report-only` by default (the browser reports a violation in the console and
  blocks nothing), until a deploy's console shows the policy refuses nothing it
  needs; `enforce` turns it on and `off` drops it, without a rebuild. HSTS lasts
  `HSTS_MAX_AGE` seconds, a day by default, because a browser keeps it that long
  even after a revert; raise it (a year is 31536000) once every host serving the
  image is https only. A location with its own
  `add_header` inherits none of the server's, so each one includes the file again
  (`client/src/test/securityHeaders.test.ts`). `/screen-frame.html` alone has a
  policy of its own instead, stricter, and enforced whatever `CSP_MODE` is: it is
  where a screen's program runs. Dev and the APK send no CSP.
- **Third-party JSON**: `/github/*` and `/openlibrary/*` are proxied and cached by
  nginx (1 day, stale on error or rate limit), and in dev by Vite. `/osm/search` and
  `/osm/lookup` go to OpenStreetMap's search the same way, for the assistant's Food and
  Drink Places: the query is rewritten to the one question asked, and the whole app is
  held to one request a second, which is that service's limit for an application.
  `/openlibrary/search.json` is Open Library's search, for the assistant's Books, held
  the same way. `/applepodcasts/search` and `/applepodcasts/lookup` are Apple's podcast
  directory, for the assistant's Podcasts, held to about 20 requests a minute.
  `/wikidata/*` is four questions of Wikidata, for the assistant's News Outlets, held under
  Wikimedia's 200 requests a minute. The APK has no such proxy.

## Accounts at rest

v2 keeps a local key at rest in one of two forms, never as raw hex: an Unlock
cache envelope (sealed under the device key in IndexedDB, `lib/skVault`) or an
ncryptsec, on the Account in the v2 blob (`accounts/persist.ts`). The one-time v1
migration (`accounts/migrate.ts`) takes every plaintext key v1 left (the session key,
and the persistent plaintext key v1 kept beside its encrypted one): as the Account, as
the same key the Account holds, or as its own remembered account. Each plaintext row is
deleted only once the blob, read back, holds that key at rest. Raw hex stays on the
device only where there is no at-rest storage to move it into (no Unlock cache:
private browsing, plain HTTP), since that row is then the key's only copy.

## Passkeys

A passkey unlocks a key the app holds (a `LocalAccount`); it is not a Signer and
never the Backup ([ADR 0009](docs/adr/0009-passkey-unlocks-a-held-key.md)). The key
is sealed under the passkey's PRF output (`accounts/passkey.ts`) and kept on the
Account as `LocalSignerData.passkeys`. The same seal goes to the backend
(`/passkeyVault`, Session-gated writes) so a synced passkey can sign in on a new
device: `loginWithPasskey` asks for a server challenge, the system sheet offers
every passkey for this host, and the one picked is handed its seal only for an
assertion over that challenge. The backend cannot open a seal.

Surfaces: the login page's "Sign in with Face ID" (`PasskeySignInButton`, which
prefetches the challenge so Safari's gesture survives), "Create with Face ID" in
`CreateAccountModal`, the passkey pane of `UnlockModal`, the one-time offer after a
password unlock (`PasskeyOffer`), and Settings › Account › Passkeys
(`PasskeySettings`). Everything hides where `passkeySupport()` says the browser
can't do PRF. `rp.id` is `location.hostname`: staging and production passkeys are
separate, and a local UI needs its origin in the backend's `PASSKEY_ORIGINS`.

## Connecting an AI app (`/connect`)

The Brainstorm MCP (`https://brainstorm.world/mcp`, served by brainstorm_server: the site's ingress routes `/mcp`,
`/oauth/` and `/.well-known/oauth-*` on its primary host to the server, never through this app's nginx, and the
service worker leaves those paths to the network, `sw/sw.ts` `SERVER_ROUTES`) signs
people in with OAuth 2.1, and its consent page is ours: the server's
`/oauth/authorize` parks the app's request and redirects to
`/connect?request=<id>` (`pages/ConnectPage.tsx`). The page reads
`GET /oauth/requests/{id}` anonymously, shows the app's name and, large, the host
its access goes to, and posts Allow or Deny to `POST /oauth/decide` with the
Active Account's Session (`services/api/oauth.ts`); it then follows the server's
`redirect_to`, but only to the registered `redirect_uri` with the answer appended,
printable ASCII only, and for a website only https on the host it showed (a loopback
address may be http) (`lib/oauthConsent.ts` `followUrl`; an older server without
`redirect_kind` gets the on-the-host check alone). A native app's own scheme
(`redirect_kind: "app"`, `cursor://…`) gets a warning naming the scheme, must sit
under the address shown and off the blocklist (OS handlers like `ms-word:` and
`itms-services:` included), is handed to the OS with `location.assign` on Allow,
and after 3 s the page says what to do if the app didn't open and offers to open it
again with the same answer; on Deny no app is opened. Once answered, the page draws
from the request it answered, not the query (another tab's account switch clears
the cache), and a return from the back/forward cache says the request is used up. The page can't be framed: its nginx location keeps the site-wide security headers
(`X-Frame-Options: DENY` among them) and adds an enforced `frame-ancestors 'none'`,
whatever `CSP_MODE` is (the service worker answers that load with nginx's own answer, by the decoded path), and logs
no access, since the request id is in the URL; the page shows no request when `window.top !== window.self`. What the
app says about itself is printed in `<bdi>`, without Unicode format characters,
and its website is linked only when it is the return address's own site.
It is a public route, like `/billing/return`: signed out → sign in with `next` back
to the request; an Account without a Session → Reconnect. Settings › Account ›
Connected apps (`components/settings/ConnectedApps.tsx`, `?focus=connected-apps`)
lists the grants (`GET /oauth/grants`) and disconnects one (`DELETE
/oauth/grants/{id}`); it isn't drawn where the server answers 404 (no MCP there), before that first answer, or
while the account is locked. `services/api/oauth.ts` and `lib/oauthConsent.ts` are imported directly, never
through the `services/api` barrel, so they stay out of the entry chunk (`buildChecks/bundleBudget.ts` `LAZY_ONLY`
fails the build otherwise). With none connected it
says where to connect one: `VITE_MCP_URL`, the deployment's own Brainstorm MCP
(brainstorm-k8s sets it to the primary UI host's `/mcp`, so staging names staging's), else
production's `https://brainstorm.world/mcp`.
Signing out everywhere ends every grant. Rationale:
[docs/adr/0012](docs/adr/0012-connect-is-the-mcp-consent-page.md),
[0013](docs/adr/0013-native-app-callbacks-on-connect.md).

### How agents and people find the two MCPs

`/developers/mcp` (`pages/DeveloperMcpPage.tsx`) is the page for people: both
servers (the Brainstorm MCP and the search relay's read-only Relay MCP), how to
add them to a client, every tool. For agents, `docker-entrypoint.sh` writes
`/llms.txt` and `/.well-known/ai-catalog.json` (the AI Catalog, linking each
server's card at `<MCP URL>/server-card`) at container start, from the same
config the app reads: `VITE_MCP_URL`, and the Relay MCP at `https://<host of
VITE_SEARCH_RELAY_URL>/mcp` (`lib/mcpAddresses.ts` derives both the same way).
nginx serves both files from exact locations ahead of its dotfile and
extension deny rules; the catalog carries CORS. The servers' own registry
entries and cards are theirs (brainstorm_server and vespa-relay).

## External Dependencies

- **Nostr Protocol:** Interacts with various Nostr relays (e.g., damus, nostr.band, nos.lol) for metadata fetching and event publishing.
- **Brainstorm Backend API:** Each deployment talks to one API, named by `VITE_API_URL`: staging's UI to `brainstormserver-staging.nosfabrica.com`, production's to `api.brainstorm.world`. `docker-entrypoint.sh` writes it into `config.js` (`window.__ENV__`) when the container starts. `client/src/lib/runtimeEnv.ts` reads it from there, or from the build while `config.js` still holds the placeholder: that's how `npm run dev` gets it (`docs/agents/run-ui.md`) and how the Android build carries production's. The API calls get it from `getBrainstormApi()` in `client/src/services/api/core.ts`. There is no in-app switch: the staging/production toggle was dropped on 2026-04-21 (`c66e8e2a`), and `core.ts` only clears its old `brainstorm_api_env` key.
- **NIP-07 Browser Extension:** Required for Nostr key management and event signing.

## Shared Components

- **MobileMenu (`client/src/components/MobileMenu.tsx`):** Unified mobile navigation drawer used by all authenticated pages (Dashboard, Settings, Network, Search, Profile, FAQ, Admin, My Panel). Organized into grouped sections: Navigation (Dashboard/Search/Network/My Panel), Help & Info (FAQ/What is WoT?), Account (Settings + Admin for whitelisted pubkeys). Navigation and Account sections are auth-gated (hidden when user is null). Network button disabled when `calcDone` is false. Admin nav only visible when `isAdmin` prop is true. User avatar + Sign Out in footer.
