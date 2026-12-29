# UI

The Brainstorm frontend. Holds the User's Nostr identities, signs and publishes
on their behalf, and renders the web-of-trust the backend computes.

## Language

### Identity

**Account**:
One Nostr identity as this app holds it — a pubkey together with the means to
sign for it. Every Account can sign; the app holds no identity it cannot act as.
_Avoid_: profile, login, identity, user

**User**:
The person at the browser. May hold several Accounts.
_Avoid_: account, member

**Active Account**:
The one Account the app currently acts as. Changing it changes whose data is
shown and who publishes.
_Avoid_: current user, logged-in user, session

**Account display**:
The Active Account as the UI shows it — npub, name, picture, nip05, and whether
its Session claims admin. Cached on the Account, so a screen renders it rather
than deriving it.
_Avoid_: current user, identity, profile

**Signer**:
The thing that produces signatures for an Account's pubkey. Most live outside the
app — a browser extension, a remote signer reached over NIP-46. One lives inside
it, holding the secret key.
_Avoid_: key, wallet, provider

**Remembered Account**:
An Account the User chose to keep on this device, so it survives closing the tab
and is listed when signing in again. A non-remembered Account lives only for the
current tab and is never listed. Decided per Account when it is added, not
globally.
_Avoid_: saved account, persistent login, remember me

**Anonymous browsing**:
Using Brainstorm with no Account at all. The only way to use it without an
identity.
_Avoid_: guest, readonly, logged out

### Keys and unlocking

**Backup**:
The portable, password-encrypted form of an Account's secret key. The same
artefact the app keeps at rest and the one the User exports, so an Account that
can be signed with is an Account that can be backed up.
_Avoid_: export, ncryptsec, recovery file

**Recovery password**:
The password that encrypts the Backup. Chosen by the User, never transmitted,
never stored.
_Avoid_: passphrase, PIN, master password

**Locked / Unlocked**:
States of an Account whose Signer holds the secret key. Locked means the app
knows the pubkey but cannot sign. Unlocking is a deliberate act by the User and
lasts for the current page load only. Accounts backed by an external Signer are
never Locked — their prompting is the Signer's business.
_Avoid_: authenticated, signed in, sealed

**Unlock cache**:
A device-bound copy of an already-unlocked key, kept so later page loads need no
Recovery password. Holds no authority the Backup does not already hold, and its
absence costs convenience only.
_Avoid_: vault, keystore, device key

**Passkey**:
A way to unlock an Account's key with Face ID, Touch ID or another device check
instead of the Recovery password. It seals the key; it is not a copy of it, so it
is never the Backup. Synced passkeys also sign the User in on a new device, from a
sealed copy the backend keeps and cannot open.
_Avoid_: biometric login, Face ID login, passwordless

### Sessions

**Session**:
The backend's acceptance of an Account, obtained by signing a challenge and held
as a bearer token. Per-Account and short-lived; refreshed by signing again, not
by a refresh token. Not the same as being signed in — the app can know its Active
Account while holding no valid Session.
_Avoid_: token, login, auth

**Connected app**:
An AI app — Claude, ChatGPT, Cursor, an agent on the User's own computer — that the
User allowed, on `/connect`, to use the Brainstorm MCP as one of their Accounts. It
holds the server's grant for that Account, not its Session and never its key: it
reads as the Account and signs nothing. Its access goes back to a website, to an
app listening on this device, or to an app on this device that registered a scheme
of its own (`cursor:`). Settings › Connected apps lists them and disconnects one;
signing out everywhere ends every one.
_Avoid_: integration, connector, OAuth client, authorized app

### Trust signals

**Endorsement**:
Something the network said about an app or a person, attached to it where it
appears — a review, a zap, a follow, membership in a curated set. Nostr has no
star rating; who is speaking is the rating, so Endorsements are ordered by the
User's own follows first, then verified accounts, then everyone else, and the
UI says which ("people you follow", "verified accounts").
_Avoid_: rating, stars, likes, social proof

**Unverified**:
An account whose house score is under the verified line, or that has no score at all.
_Avoid_: untrusted, low trust, unknown

**Flagged**:
An account enough verified people have reported, past the backend's threshold
(`verifiedReporterCount >= reporterThreshold`; docs/trust-tiers Decision 2).
The UI says who reported it — people the User follows, verified accounts,
unverified ones — never what the account is.
_Avoid_: scammer, bad actor, dangerous

**Compromised**:
An account whose key is in someone else's hands. A fact about the key, recorded
by the server with the event that proves it (the owner saying so) and, once
known, the owner's new account — not a verdict the network reached, which is
**Flagged**. The UI says so wherever the account is shown and tells the reader
what not to do; it describes the key, never the person. What the owner posted
before the key changed hands is still theirs: the UI tells that apart from what
came after, and never hides either.
_Avoid_: hacked user, lost key, scammer, bad actor

**New account** (of a Compromised account):
The account the owner of a Compromised account moved to, recorded beside it.
Shown wherever the old one is, with a Follow, and marked "New account" where it
appears itself — it has few followers and no score yet, so without the mark the
real account reads as the copy.
_Avoid_: successor (code only), replacement, backup account

**Blocked**:
An account Brainstorm doesn't show at all: nothing it published, and a page that says only that it isn't
available. Decided by our admins and private: the UI never says an account is blocked, or why, and never
holds the list.
_Avoid_: banned (a relay bans), muted (the User's own choice), **Compromised** and **Flagged** (both public)

**Label**:
What an account was found to do: run a scam, or pretend to be someone else; or that it is a bot, which is no
accusation. Found by a service, confirmed by our admins, shown as a warning, and open to appeal by the account.
_Avoid_: **Flagged** (what other people reported), **Blocked** (not shown at all)

**Retired**:
An account its owner no longer uses, by the owner's own word. Not **Compromised**:
the owner still holds the key, and nothing it posted is in doubt. The UI says so
quietly wherever the account is shown, in the page's neutral tone and never as a
warning, and sends the reader on to the owner's **Current account**.
_Avoid_: abandoned, dead, inactive (an account can be quiet without being retired), deprecated

**Current account** (of a Retired account):
The account the owner of a Retired account uses now, recorded beside it. Shown
wherever the retired one is, with a Follow, and placed above it in a list of
people. It carries no mark of its own: it is simply them.
_Avoid_: new account (that is a Compromised account's), main account, real account

### Assistants and the Treasure Map

**Deployment**:
One running Brainstorm — staging, production — with its own backend and its
own Assistant for each User. Named to people by the host its Assistant's NIP-05
verifies on (`brainstorm.nosfabrica.com`), never by "staging"/"production".
_Avoid_: environment, instance, server

**This deployment's Assistant**:
The Assistant this Deployment runs for the User: `ta_pubkey`, its one source.
Another Deployment's Assistant for the same User is a different key — "another
Assistant", exactly like an external service's.
_Avoid_: the Assistant, your bot, service provider

**Duty**:
One row of the User's Treasure Map (kind 10040): a key such as `30382:rank`,
the Assistant given it, and the relay it publishes to. A Duty is held by the
Assistant the Map resolves it to — its own row, or the most specific broader
key that reaches it (`3038x`, `*`). Fill empty, never take: a path adding this
Deployment's Assistant fills a Duty nobody holds, and moves one another
Assistant holds only in a Duty group the User chose to move.
_Avoid_: tag, row, designation, assertion

**Duty group**:
Scores, Lists or Concepts — how the Treasure Map groups Duties (kinds
30380–30389, 30390–30399, 39998/39999), and the unit a User moves from one
Assistant to another. `DutyGroup` in `lib/treasureMap`, which adds Everything
(a bare `*`). Not the Treasure Maps drafts' "category", which is the content a
key reaches (the Profiles category).
_Avoid_: Duty category, type, kind, role

### Concepts and the Dictionary

**Concept**:
A kind of thing the network can list (GitHub accounts, URLs), defined by a
kind-39998 header: its names, description and the fields its items carry
(`lib/dlistFields.ts`). The items are kind-39999 events filed under it by `z`.
_Avoid_: schema, type, category

**Community concept**:
A concept other people's headers point at: the shared definition.
_Avoid_: global concept, canonical concept

**Self-pointer**:
A header's `["b", <its own coordinate>, "pointer"]`: its author putting it
forward as a candidate community concept. A deliberate signal, never
boilerplate: List Management ticks it for a list authored there (submitted as a
community concept) and keeps a published list's as it was — no edit adds or
drops it on its own.
_Avoid_: self-reference, self-b (in prose)

**Local copy**:
Someone's own header for a community concept, pointing at it with
`["b", <community coordinate>, "pointer"]`. A User's are authored by their
Brainstorm Assistant or by the User themselves: a Dictionary entry's "Add to my
Dictionary" offers both. An added copy repeats the community's definition; the
User's own can be edited to change it.
_Avoid_: fork, clone, override

**Tier-three view**:
A page made by hand for one community concept (GitHub Accounts, Food and
Drink Places, Books), keyed by its
coordinate, drawn from the same resolved view as the dynamic page and reading
fields only through the governing definition (ADR 0007). Tier one is the raw
tags; tier two is the page every concept gets from its definition.
_Avoid_: custom renderer, hardcoded concept, override

**Dictionary**:
The concepts a User holds local copies of, shown in Settings › Dictionary.
Which concepts the app offers are its **curators'** headers that carry a
Self-pointer (`hooks/useDictionaryConcepts`). Adding a concept is a publish,
not a deploy; dropping the self-pointer takes it out.
_Avoid_: glossary, vocabulary

**Curator**:
Someone whose self-pointing headers are the Dictionary's concepts: a person the
house tagged "Dictionary Concept Curator" (the tag's coordinate is in
`config/dictionary.config.json`). The house curates only if it tagged itself.
_Avoid_: editor, admin (an admin is a server role; a curator is a tag)

**Governing definition**:
The definition an item is shown by, chosen by `resolveConcept`: the reader's own
copy, else their Assistant's, else Brainstorm's, else the community's. Renderers
read only this (ADR 0004).
_Avoid_: effective schema, resolved header

### The AI chat

**AI chat**:
The chat in the drawer, where a model works for the User in their own tab and
on their own key: it drafts, and they sign. Named "Brainstorm" to people
(`chatName.ts`). Not a Chat (NIP-17), and not their Assistant, which signs for
itself. The code's `lib/assistant/` is the name's history.
_Avoid_: the Assistant, the agent (in prose)

**Capability**:
One thing the AI chat can do — lists, posts, actions, feed, pages, settings,
search, relays, screens — as its tools and the code that runs a call (`lib/assistant/<capability>/`,
ADR 0015). What must never happen is held in that code.
_Avoid_: skill, plugin, tool (a Capability has tools)

**Instruction**:
What the AI chat's model is told about using its tools: Brainstorm's own facts,
or this chat's ways where a model's defaults differ. A markdown file, mostly read
on demand; only what a model can't already know or would do otherwise
(`docs/agents/assistant-instructions.md`).
_Avoid_: prompt, rule (for one file), system prompt (that is all of them, joined)

**Proposal**:
What a turn of the AI chat leaves waiting on the User: an item's draft, a post's
draft, a setting change or an Act to confirm. Nothing is published or applied until they
act on its card.
_Avoid_: suggestion, pending action

**Act**:
Something to be done to people or posts, waiting on the User's press: follow,
unfollow, mute, unmute, report, repost or react, with exactly whom or what it is
for (ADR 0017). The AI chat proposes one, or a Screen offers it; only its card
signs it.
_Avoid_: action (in code, for this), bulk operation

**Screen**:
A program the AI chat wrote for the User, and what it lays out: posts, people,
charts and text, ranked by an algorithm of their own, with controls they set. It runs in
a sandbox in their browser that can only read public events (ADR 0016). A Kept
Screen is one they saved, on this device, for this Account: it runs again without a model.
_Avoid_: app, widget, artifact, dashboard (that is the signed-in home), feed

### Private messages

**Chat**:
A NIP-17 conversation, identified by the set of people in it — there is no
room id on the wire. Adding or removing someone is a different Chat.
_Avoid_: room, thread, DM channel

**Request**:
A Chat from someone the User neither follows nor has written to, waiting to be
accepted. Requests are ordered by Verification Score; low scorers are collapsed
and flagged senders never shown.
_Avoid_: message request inbox, spam folder

**Inbox relays**:
The relays a person names in their kind-10050 list: the only place anyone may
deliver them a private message. Someone without one cannot receive.
_Avoid_: DM relays, read relays (those are NIP-65)

**Complete to**:
How far back one inbox relay is guaranteed to have delivered every message —
two days newer than the oldest wrap it returned, because wraps are back-dated.
_Avoid_: synced until, loaded until

**Archived**:
A Chat put away by the User. It leaves Chats until someone writes in it again.
A deleted Request is gone instead — only Chats archive.
_Avoid_: hidden chat

**Muted chat**:
A Chat that neither notifies nor counts toward the unread badge, but stays in
Chats. Not the same as muting a person (NIP-51), which takes every Chat with
them away.
_Avoid_: silenced

**Outbox**:
Sent messages not yet delivered to every recipient: kept sealed on the device
with their signed wraps and sent again on their own — on start, every minute
for a while, and when the connection returns.
_Avoid_: pending queue, drafts

### Not to be confused

**Perspective**:
Whose trust scores the User is looking at — the House Observer's or their own. Orthogonal
to the Active Account: Perspective changes what you see, Active Account changes
who you are. Each Account keeps its own.
_Avoid_: POV, view, observer, lens

## Playback

- **The floor** — the app plays one sound at a time. Whatever starts sounding
  takes the floor and whatever held it pauses (`lib/playback.ts`). The music
  bar is one voice; a live stream, a replay, a note's clip once unmuted, an
  embedded player are the others. Muted playback (a clip autoplaying as it
  scrolls into view) makes no sound and takes nothing.
- **Best-effort embeds** — an embedded player is an iframe: the music always
  yields to it; it yields to the music only where its provider listens
  (YouTube, Vimeo).

## Connection speed

How constrained the device says its network is — read from the browser
(`lib/connection.ts`), never chosen by the User, and always one of three:
**Normal**, **Slow**, **Very slow**. Slow trims what loads on its own — the
tag catalogue, the next page of results, link previews, video metadata. Very
slow also drops remote avatars for initials. A **Thumbnail** that fails is
retried as the original picture only on Normal. A browser that says nothing
(every iOS browser) is Normal, so it behaves as it always has.
_Not to be confused with_ the Network page and network reach, which are about
a person's graph, not their radio.

- **Thumbnail** — a profile picture resized by the image proxy (`/img/`,
  `lib/avatarSrc.ts`): `sm` 128px for lists, `lg` 256px for avatars 56px and
  up. Off when `VITE_IMG_PROXY` is unset; the original picture is used.
