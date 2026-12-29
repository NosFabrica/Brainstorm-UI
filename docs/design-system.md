# Brainstorm Design System — primitives

Source of truth: the designer's **UI Foundations** sheet (brand guidelines v1, p17),
which specifies Card / Buttons / Tags & Badges / Alerts / Tabs / Segmented control /
Dropdown / Modal / StatTile in light **and** dark. Principle (p17): _"Use colour to
communicate, not decorate."_

These primitives exist so theming/radius/shadow/spacing are defined **once**. New
UI must use them instead of hand-rolling `bg-<color>-50 …` chips or `rounded-2xl
border bg-white dark:bg-slate-900` cards.

## Page widths — `client/src/lib/pageWidth.ts`

Every page's content sits in one of three widths, centered, with one gutter
(16px, 24px from `sm`). A page never writes its own
`mx-auto max-w-… px-4 sm:px-6`; `pageWidth.guard.test.ts` fails when one does.

| Width      | Size   | For                                                                                          |
| ---------- | ------ | -------------------------------------------------------------------------------------------- |
| `wide`     | 1280px | the footer, pages built of panels (settings, admin)                                          |
| `standard` | 1024px | every page someone browses: profiles, tags, lists of people, alerts, the network, info pages |
| `reading`  | 672px  | reading one thing (a post, an article), a feed of them (the dashboard), or one task (setup)  |

```tsx
<main className={cn(pageWidth("reading"), "flex-1 py-8")}>
```

- The top bar is none of these. It runs edge to edge on every page, pinned to the
  window: the B mark at the left, the search box in the middle, the account menu at the
  right, in the same place whatever the page under them and however wide the screen.
- A new page is `standard`. `reading` and `wide` are the exceptions, and
  `pageWidth.guard.test.ts` lists the pages that are allowed them.
- Long text in a `standard` page caps its own measure (`max-w-3xl`, left-aligned),
  so lines stay readable while the page's edges match its neighbours'.
- A capped block inside a page (a centered paragraph, a card) is not a page
  width and stays as it is.

## Colour system — `client/src/index.css` tokens

Canonical palette (brand guidelines v1, **p5 — Colour System**). _"Neutral tones
create clarity; purple and cyan are reserved for moments of trust, interaction and
focus."_ The **only** brand gradient is Aurora Purple → Aurora Cyan (never reversed).

| Token                              | Hex                 | Role                          |
| ---------------------------------- | ------------------- | ----------------------------- |
| `--background` (dark)              | `#0A0E18`           | Brainstorm Ink — dark ground  |
| `--background` (light)             | `#F2F3F0`           | Balanced White — light ground |
| `--brand-primary` / `--brand-link` | `#7237FF`           | Aurora Purple — the accent    |
| `--brand-accent`                   | `#13D2E5`           | Aurora Cyan — the accent      |
| Aurora Gradient                    | `#7237FF → #13D2E5` | always Purple → Cyan          |

**Sanctioned supporting shades** (designer-approved, reviewed against v1). These are
**not** additional brand colours — they are derived depth/interaction steps of the two
accents, used only where the palette needs a darker value. Do not treat them as a 5th/6th
brand colour, and never add other off-palette hues (no navy/indigo/teal-green) beside them.

| Token                   | Hex (light) | Purpose                                                                    | Rule                                                                                                                                                                           |
| ----------------------- | ----------- | -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `--brand-deep`          | `#2B174F`   | dark tint of Aurora Purple — depth on emphasis surfaces + deep accent text | In **dark** mode this token flips to a light violet, so on dark grounds don't use `bg-brand-deep`; use `dark:bg-brand-primary/[0.15]` + `dark:border-brand-accent/25` instead. |
| `--brand-primary-hover` | `#612FD9`   | Aurora Purple hover/active state                                           | Hover/active only.                                                                                                                                                             |
| `--brand-accent-hover`  | `#287E89`   | Aurora Cyan hover/active state                                             | Hover/active only.                                                                                                                                                             |

Guardrails (p5): purple/cyan mark **trust · interaction · focus** — reserve them for those
moments. Chrome (UI icons, section labels, body) leans on the **neutrals** (Ink / Balanced
White / slate) so the accents keep their meaning. A large colour surface behind body copy
uses the neutrals or an **Aurora Purple → Ink** fade — not a saturated Purple→Cyan
(legibility) and never an off-palette hue.

## Tones — `client/src/lib/tones.ts`

One map, light + dark per tone. `tone(t)` → `{ bg, text, border, icon, dot }`.

- Named: `emerald amber orange red rose sky blue indigo violet fuchsia teal slate brand accent`
- Semantic aliases: `success`→emerald · `warning`→amber · `danger`→red · `info`→sky · `neutral`→slate
- `brand` = Aurora Purple, `accent` = Aurora Cyan.

## Chip — `components/ui/chip.tsx`

Tinted pill for tags, status badges, counts (p17 "Tags & Badges").

Tag chips on people rows in search (`components/search/PersonTagChips.tsx`): every person wears their own tags quietly in `slate`; the tag the words matched is the one loud chip in `brand` (an unknown-creator tag stays `slate` with the plain-words tooltip). Right-aligned so a list scans, at most two in the typeahead and three on a card, one on a phone; always a link to the tag page, never a filter.

```tsx
<Chip tone="emerald" icon={Check}>Verified</Chip>
<Chip tone="slate" dot>Member</Chip>
<Chip tone="success" size="sm">Saved</Chip>
```

## ToggleChip — `components/ui/toggle-chip.tsx`

The pill that is pressed: a filter, a sort or a choice that is on or off (Open now, a
category, Newest / Top, a price). A `button` with `aria-pressed` and a keyboard focus
ring; Chip stays the span for tags and badges that do nothing when pressed. Never
hand-roll `rounded-full border … aria-pressed` again.

| Variant           | On                    | For                                                          |
| ----------------- | --------------------- | ------------------------------------------------------------ |
| `solid` (default) | filled Aurora Purple  | filters over a map or a list of places, a composer's choices |
| `soft`            | purple tint, bordered | the facet rows over search results                           |
| `ghost`           | filled, no border     | a short row of sorts, or a split beside a heading            |

`count` goes after the label, dimmed, and is read with it ("Open now 3"). Layout is the
caller's: `className` merges over the defaults, so a pill holding an icon adds
`inline-flex items-center gap-1.5`, and a tighter one `px-2.5`.

```tsx
<ToggleChip pressed={openNow} onClick={toggle} count={3}>Open now</ToggleChip>
<ToggleChip variant="soft" pressed={when === "today"} onClick={…}>Today</ToggleChip>
<ToggleChip variant="ghost" pressed={sort === "top"} onClick={…}>Top</ToggleChip>
```

A segmented control (one choice of two or three, on a shared track: the perspective
toggles, the hashtag page's options) is not a row of ToggleChips, and neither is an
action that remembers its state (Follow, RSVP, agree, a reaction).

## Result rows — `components/search/SerpRow.tsx`, `sections.tsx`

The rows on the Top page and the home feed follow Google's result proportions (the team, 2026-09-29: "do I need glasses?"). Reading text on a result row is never below 14px, meta never below 12px; pills are the exception.

| Element                                        | Size                                                                                |
| ---------------------------------------------- | ----------------------------------------------------------------------------------- |
| Author name (the source line)                  | 14px `text-sm`, avatar 24px                                                         |
| Time, feed, type meta, engagement              | 12px `text-xs`                                                                      |
| Title (articles, linked pages, news headlines) | 20px `text-xl` at `sm:`, 18px on phones, `leading-[1.3]`                            |
| Snippet body                                   | 14px `text-sm leading-[1.58]`, three lines, two under a title                       |
| Thumbnail                                      | 92px square, `rounded-xl`, 16px gap                                                 |
| Row                                            | `py-3.5`, lists are `space-y-1` — whitespace before dividers, no rules between rows |
| Section title                                  | 16px (`SectionHeader variant="title"`); "See all" 13px; "+N more from" 12px         |

A NIP-84 highlight (kind 9802) is drawn as a passage marked in a highlighter's amber
(`HighlightMark` / `HighlightQuote` in `components/share/HighlightQuote.tsx`) on the Top row,
the All row and its page — amber there means only "the words they marked". The page shows the
passage in its paragraph and the text it is from; the rows say the source in a "From …" line.

### The search popup — `components/search/SearchBox.tsx`

The popup offers **destinations**; the results page explains and previews. We cannot know
whether "developer" means the tag or a person, so each reading is one row of its own kind and
the reader picks (the team, 2026-10-01, after Google's "Poodle · Dog breed").

- Fixed order: completion or `#topic` → shop (the page, when the words ask to shop) → tags (2)
  → people (6) → "See all results".
- The grey line's first word is the kind: `Tag · 5 people`, `Topic · …`, `Shop · 4+ listings`.
  People keep their handle.
- A people row is someone whose **name or handle** matched. A tag's people are behind the tag
  row, which opens the tag page; nobody is pulled into the list for carrying a tag.
- A listed person who carries the matched tag wears it quietly: grey text with a small tag
  icon (`PersonTagLabel`), one tag per person, a label and not a link, clipped before the name
  is, icon only on a phone. The coloured pill is for the results page.
- Shop only when the words ask to shop — shop, store, buy, price, "for sale" — and name
  something of at least three letters (`shopWords` in `lib/personContent.ts`). The Shop
  **page** for the words comes first (`honey` / `Shop · 4+ listings` → `/?q=honey&t=shop`):
  shopping is a place to land, as Google's is a tab. The count is a floor — listings named by
  the words; the page also finds mentions. No single product gets a row.
- What a person publishes (Articles, Media, …) shows on hover or the arrowed row, desktop only.

### Listing cards and product options — `ListingCard`, `lib/listingVariants.ts`

One product is one card, wherever things for sale are listed (the Shop tab, the Everything
row, a seller's shelf and page, "More for sale", the popup's count).

- **Which listings are one product** is the seller's to say: the Open Markets `type` tag
  (`variable` parent, `variation`s pointing at it with an `a` tag, the option in `spec`).
  Only listings that carry no `type` are folded by the older title guess.
- The card is the parent's (its title, its page). It says `10 options` when every option is
  in hand, `Options available` when a search found some without their parent, and
  `From $46.20` only when the options' prices differ. With an options badge, the photo count
  is not shown.
- The parent is never one of its own options. On a product page the options are chips named
  by their spec value under the option's name (`Size  XS S M …`), sizes small to large, the
  one being read marked; each chip is that option's own listing, with its own buy link.
- The options row sits where a shopper chooses: inside the product card, under the title and
  above the buy buttons (`ListingOptions`), not below the description.
- The seller's categories are how a listing is found, not what a buyer reads first: under the
  description, five at first with `+N more`, each once (no plural or case repeats) and never
  the seller's own name (`categoriesToShow`).
- A product page is laid out as a store lays one out: photos; the seller's name as a small
  upper-case line above the title, linking to their page; the price large in words with the
  reader's money quietly beside it; who follows the seller (`FollowedByLine`); a thin rule;
  then the options and the buttons; then the description, folded past ~600 characters.
- Options are boxes a thumb can hit (40px tall), the chosen one filled, under a line that says
  `Size: 6XL` — or `Choose a size` on the product's own page, where none is chosen.
- Buying leads: where there is somewhere to buy, that button is the filled one and comes
  first, and messaging the seller is the outlined second. Both are 44px tall; on a phone each
  takes the full width.
- On a phone, once the buy buttons scroll away, a slim bar above the tab bar repeats the price
  and the same link out. It offsets by `--bs-bottom-chrome`. There is no cart, quantity or
  checkout anywhere: payment stays with the seller.
- Hidden means not shown: a hidden option is not offered, and a hidden parent hides its options.

### KindPill — `components/ui/kind-pill.tsx`

The Chip that says what a content item _is_ — Spec, Article, Listing, App, Event, Stream, Track… —
fed by the one registry in `lib/kindLabel.ts`. **By default only a spec is named**, where it sits among
other kinds (the Articles tab, Everything's Articles section, the reader page): a spec from Nostr Hub has
no NIP number, and the word is what says what it is. Every other kind stays unlabelled until a signed-in
reader turns on _Kind labels on every card_ (Settings › Advanced, per device, `lib/technicalView.ts`) —
the team's and technical readers' view, where every card, row and tile says its kind. Always slate: a kind
is a label, not a status, and colour is kept for trust and interaction. Never a link, never on a person.
A NIP number is never derived or invented.

One exception: a quoted event drawn as words (`EmbeddedNoteCard`) that is not a note, thread or comment
names its kind in its header, as a slate `Chip` — a quoted zap or reaction says nothing by itself. A
quote whose kind has a card of its own is drawn as that card instead (`lib/embedShape`). A quoted
activity — a reaction, zap, deletion, report, label, vote, award, approval, RSVP, follow list, trust
score or designation — says what happened in the words its All-tab row uses (`lib/resultReaders`
`readKind`, through `components/share/EmbeddedActivity`), and quotes what it is about one level
down; SerpRow's `ActivityRow` says the same on the Top page. One reader per kind, every surface.

```tsx
<KindPill event={hit.event} />
<KindPill label="News" />   // where the content's shape is the label
```

## StatTile — `components/ui/stat-tile.tsx`

Metric tile (p15: icon + value + label).

```tsx
<StatTile icon={Users} value="1.2K" label="People" tone="brand" aside={<Chip .../>} />
<StatTile compact value={4} label="Faults" tone="warning" />   // one line: dot · value · label, for a strip of counts above a list
```

## SectionHeader — `components/ui/section-header.tsx`

Aurora-cyan mono kicker + hairline (the "TRUST OVER NOISE" style labels).

```tsx
<SectionHeader kicker="Identity" icon={UserRound} />
```

`variant="title"` renders a sentence-case heading in the display face instead
— for surfaces that stack many sections (the search results page), where a
column of coloured kickers reads as decoration. Colour stays with the content.

```tsx
<SectionHeader variant="title" kicker="Latest" />
```

## Card — `components/ui/card.tsx`

Canonical surface (semantic tokens → theme-aware). Default is quiet; pass
`interactive` for the hover-lift (clickable cards only), or `accent` for the
Aurora wash + glow when one card in a set genuinely has to be noticed (the
backup nag, the plan you are on). Reach for `accent` rather than spelling out a
`border-brand-accent/… ring-…` yourself — the prop carries the dark values too.

```tsx
<Card>…</Card>
<Card interactive onClick={…}>…</Card>
<Card accent={isMine}>…</Card>
<Card asChild interactive><Link href={…}>…</Link></Card>   // a card that is a link, button, form or landmark keeps its element
```

## Explainer videos — `components/ExplainerVideo.tsx`, `config/explainers.ts`

A walkthrough video we made has one home and any number of pointers to it.

- **`ExplainerVideo`** plays it, on the page that explains the feature
  (`/how-tags-work`). It has sound, so it shows the still and a play button and
  loads nothing until pressed; give it an `id` so links can land on it.
- **`ExplainerVideoLink`** is the pointer from the feature's own pages: a row
  with the still, the title and the length.
- The file ships with the app and is named once, in `config/explainers.ts`,
  which also says how to size it. With `src` null, neither renders.

## ReadingText — `components/share/ReadingText.tsx`

Any body of network prose shown in full on an event page — a note, a listing's
description, a calendar event's About, a video summary. Owns the reading type
(`post` for the event itself, `body` for a description under a hero title),
paragraphs, light markdown, HTML-to-text, and the prose pass that finds
headlines, captions and section heads in unmarked text (`lib/noteBlocks.ts`).
Don't hand-roll `whitespace-pre-line text-sm leading-relaxed` for these.

```tsx
<ReadingText text={listing.description} tags={event.tags} className="mt-4" />
<ReadingText tokens={tokens} size="post" renderToken={rich} />   // NoteContent
```

Pass the event's `tags` whenever the text came from an event: they carry its
custom emoji (below).

## Custom emoji (NIP-30) — `components/ui/custom-emoji.tsx`, `lib/customEmoji.ts`

An event's `["emoji", shortcode, url]` tags turn `:shortcode:` in its text into
an inline picture. Text from an event is never shown bare: it goes through a
renderer that knows the event's tags.

| Text                                         | Use                                                                    |
| -------------------------------------------- | ---------------------------------------------------------------------- |
| A note body                                  | `NoteContent tags={event.tags}`                                        |
| A description, summary or article as prose   | `ReadingText tags={event.tags}`                                        |
| Markdown                                     | `MarkdownBody tags`, or `useMarkdownEmoji` for your own react-markdown |
| A title, a caption, a one-line field         | `<EmojiText text={title} tags={event} />`                              |
| A person's name or bio, from a profile map   | `<ProfileEmojiText pubkey={pk} text={name} />` (reads their kind 0)    |
| A Thing's title or description (`lib/thing`) | `thing.emoji`                                                          |

An event without emoji tags is never scanned. Plain-string sinks (document
titles, `aria-label`, toasts, OS notifications, share images) keep the
`:shortcode:` text.

## Also use the existing themed primitives

- `ui/badge.tsx` — brand/success/warning variants (rounded-full).
- `ui/alert.tsx` — info / success / warning / destructive (matches p17 Alerts).
- `settings/TabRow.tsx`: a page's tabs (`main`) and the views inside one (`sub`). One line at every
  width: it scrolls, fades where there is more, and keeps the open tab in sight.
- `ui/tabs.tsx` (rounded-full pill), `ui/button.tsx` (Primary/Secondary/ghost/destructive).

## Not migrated (intentionally bespoke)

Hero/photo panels (Login, Onboarding, HomeHero, marketing heroes) · OG/share
preview cards (fixed-light by design) · data-viz/domain visuals (VerificationCoin,
tier rings, network donut, sparklines) · the AccountMenu panel + AppsLauncher tiles.

## Deferred

Interface icons should be Phosphor per guidelines p16; the app uses `lucide-react`.
Migration deferred — do not treat lucide as a bug. Primitives are icon-agnostic.

## Compromised accounts

An account whose key is in someone else's hands (CONTEXT.md **Compromised**), and the
owner's **New account** when there is one. Everything is in `components/compromised/`, and
all of it draws nothing for anyone else, so it can sit on every surface that shows a person.

| Piece                                             | Where it goes                                                                                | What it says                                                                                                                                                 |
| ------------------------------------------------- | -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `CompromisedMark pubkey`                          | beside a name, in every row that names a person                                              | red "Compromised" chip; green "New account" chip on the owner's new account                                                                                  |
| `useCompromisedRing(pubkey)`                      | an avatar's class, ahead of the tier ring: `useCompromisedRing(pk) ?? tierRing(score) ?? ""` | a red ring. Not trust chrome: it ignores the score display setting and search's quiet chrome                                                                 |
| `CompromisedBanner status`                        | top of the compromised account's page                                                        | the fact, what not to do, the new account (`SuccessorCard`: Follow + latest post), Unfollow / Report (`CompromisedActions`), the owner's post that proves it |
| `ReplacesBanner replaces`                         | top of the new account's page                                                                | this account replaces a compromised one; link back                                                                                                           |
| `CompromisedAuthorNotice pubkey postedAt eventId` | under the byline of a post or article page                                                   | calm for content from before the compromise, a warning for content after it, the proof post named as where the owner said so                                 |
| `CompromisedWatermark pubkey postedAt eventId`    | first child of a content container that carries `WATERMARK_HOST`                             | a shield-and-word stamp across content posted after the compromise only, on hover: it shows, then settles to a trace. Never the message on its own           |
| `NewAccountResult compromisedPubkey`              | above a compromised account's card in a list of people                                       | the owner's new account as a highlighted person card, put first whatever the ranking says                                                                    |
| `CompromisedChatWarning pubkeys`                  | under a chat's header, and with `placement="composer"` above its composer                    | you're messaging a compromised account; message the new one instead                                                                                          |
| `CompromisedFollowsAlert observer`                | dashboard and /alerts, above the flagged-follows count                                       | which accounts you follow are compromised, with Unfollow and the new account to follow                                                                       |

All of it reads `hooks/useCompromised`, which batches lookups against the server's public
`/compromised` check (`services/compromised.ts`), the only record: admins mark accounts in
the Admin page's Compromised tab.

## Labelled accounts

An account found to run a scam or to pretend to be someone else, or one that is a bot
(CONTEXT.md **Label**). Everything is in `components/labels/`, and all of it draws nothing for
anyone else.

| Piece                    | Where it goes                                       | What it says                                                                                                             |
| ------------------------ | --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `LabelMark pubkey`       | inside `CompromisedMark`, so in every name row      | red "Scam" or "Impostor" chip; a small neutral "Bot" chip, which is no warning                                           |
| `LabelBanner pubkey own` | top of the account's page, unless it is Compromised | what not to do, and for an impostor a link to the real account; on the owner's own page, "This is wrong" sends an appeal |

It reads `hooks/useAccountLabel`, which batches lookups against the server's public `/labels`
(`services/accountLabels.ts`). A server that doesn't publish labels answers 404 and isn't asked
again. Admins confirm or reject what the labelling service found in the Admin page's Labels tab.
Spam is never shown to readers.

## Retired accounts

An account its owner no longer uses (CONTEXT.md **Retired**), and the owner's **Current
account**. The calm sibling of Compromised: slate, the archive icon, `role="note"`, and no
ring, watermark, report or dashboard alert, because nothing is wrong with the account.
Everything is in `components/retired/`, and all of it draws nothing for anyone else.

| Piece                                      | Where it goes                                                                                                                          | What it says                                                                                                                   |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `RetiredMark pubkey`                       | beside a name. `CompromisedMark` falls back to it, so every row that names a person has it; the profile's name row carries it directly | grey "Retired" chip. Nothing on the current account                                                                            |
| `RetiredBanner pubkey`                     | top of the retired account's page                                                                                                      | one slim row: the account is retired, and the current account by name with a Follow; under it, a quiet Unfollow for a follower |
| `CurrentAccountNote pubkey`                | above the current account's page                                                                                                       | one line: this is their current account, an older one is retired; link back                                                    |
| `RetiredAuthorNotice pubkey`               | under the byline of a post or article page                                                                                             | posted from a retired account; link to the current one                                                                         |
| `CurrentAccountResult retiredPubkey known` | above a retired account's card in a list of people                                                                                     | the current account as a lightly set-apart person card, put first; its own row further down steps aside                        |
| `RetiredChatNote pubkeys`                  | under a chat's header                                                                                                                  | messages here may go unseen; message the current account instead                                                               |

On the retired profile itself, two things step back so the current account is the one
action: the profile's own Follow is an outline (`FollowButton quiet`), and the signed-out
"Join free" invites through the current account (`inviteThrough` in `services/retired.ts`).

All of it reads `hooks/useRetired`. The record is `config/retired.ts` for now
(`services/retired.ts`): the server holds no retired record yet.
