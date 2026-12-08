# Modeling a list

## Principles

1. **One item = one thing that has its own identity.** A breed, a game, a feed entry, a
   place. Not a page of results, not a day's worth of things. If the source's record holds
   several things (a game with two teams and forty players' stats), the item is the game,
   and the teams and players are items of their own lists, named by `address` fields.
2. **The `d` comes from the source's id.** `<source>-<id>`, lowercase: `wikidata-q42599`,
   `osm-node-123`, `tmdb-603`, `nba-0022300061`. Re-ingesting then replaces each item in place
   instead of adding a second. For a source with no ids, hash something stable (a feed entry's
   `guid`, else its link) into a short hex: `rss-` + the first 16 hex of its SHA-256.
3. **Point, don't carry.** An item names a thing and says what it is; it never carries the
   thing itself. Link to an article, don't copy its text; link to an image, don't re-host it;
   for a song, the title, artist and a link, never the lyrics. A one-line description in your
   own words (or the source's own short description, if its licence allows) is fine.
4. **Fields are the source's names, made plain.** `releaseDate` → `release-date`,
   `strBreed` → `name`. Prefer names other lists already use for the same thing (`name`,
   `title`, `description`, `image`, `url`, `author`, `published-at`, `g`): run `DLIST find` and
   look at the fields of similar lists.
5. **Keep it lean.** Declare what a person reading the list wants and what identifies the
   thing. Ten fields is a lot. A source's internal flags, counters and URLs to its own API
   stay behind.
6. **Required means "every item has it, and is useless without it".** Usually the name and
   the source id. Everything else is recommended or optional, so an incomplete record still
   lists.
7. **Keep the source's id as a field**, even when it's in `d`: it's what a link template fills
   (`wikidata` → `https://www.wikidata.org/wiki/{id}`), and readers can search it.
8. **Say where the data is from** in the description: the source, and its licence
   ("Data: Wikidata, CC0"; "Data © OpenStreetMap contributors, ODbL"), and put
   `["r", "<url>"]` tags on the header for the source's site and its licence page, as Books
   does. If the licence requires attribution per item, add an optional `source` field.
9. **Things that change are replaced, not appended.** A score, a price, a status: the item
   holds the current value, and a re-ingest republishes it at the same `d`. Add `updated-at`
   when readers need to know how fresh it is. History that matters is items of its own (one
   per game, not one per team).

## Choosing what each part shows

Ask: on a card in a list of these, what should a person see?

- **title**: what people call it. Never an id, unless that's all the thing has.
- **summary**: the one line that tells two items apart: an artist, a team-vs-team line, a
  feed's site name, a breed's description.
- **image**: the thing's own picture (cover, photo, logo), not a site's icon. The list's
  `image` tag is the icon every item falls back to: a Twemoji pinned by version works well,
  `https://cdn.jsdelivr.net/gh/jdecked/twemoji@15.1.0/assets/svg/<codepoint>.svg`.
- **link**: the thing's own page elsewhere (Wikipedia, its official site).
- **facts**: what someone opening the item looks for: origin, date, score, price, rating.
- **location**: anything with a place: give `at` in the items file, call the field `g`.
- **media**: only for a direct audio or video file URL.

## Relations between lists

When one thing refers to another that is a list item itself (a game's teams, a book's
author, a song's album), give the field type `address` and the value the other item's
address `39999:<pubkey>:<d>`. Build the referenced list first. When the other thing has no
list and doesn't need one, a plain text name is fine.

## Patterns

| Source kind                                  | One item =               | `d`                                                    | Notes                                                                                                                                                    |
| -------------------------------------------- | ------------------------ | ------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Reference data (breeds, elements, countries) | one entry                | `wikidata-q…` or the source's code                     | Wikidata is the default source; link template to Wikidata.                                                                                               |
| Catalogue (books, movies, songs)             | one work                 | `<catalogue>-<id>`                                     | Cover as image; the catalogue's page as a link template; `i` with NIP-73 isbn where it applies.                                                          |
| Places                                       | one place                | `osm-node-…`                                           | `at` → `g`; address and opening hours as facts; credit OpenStreetMap.                                                                                    |
| Feed (RSS, Atom, JSON Feed)                  | one entry                | `rss-<hash of guid>`                                   | title, summary (the feed's own summary, trimmed), link, `published-at`, `site-name`; `i` = the URL, `k` = web. Or one item per _feed_ in a "Feeds" list. |
| Social posts (tweets, notes)                 | one post                 | `x-<post id>`                                          | Point, don't carry: author, date, URL, and at most a short excerpt. Item per post is right only when people curate them; for an archive, link to it.     |
| Events, games, matches                       | one game                 | `<league>-<game id>`                                   | `starts-at` ISO; teams as `address` fields or text; score as facts; replaced as it changes.                                                              |
| Stats                                        | one subject per period   | `<league>-<player>-<season>`                           | One list per kind of stat line. Numbers as text, unit in the label.                                                                                      |
| A new kind of thing                          | (decide with the person) | slug of its name + short random tail, or a natural key | Design from conversation: ask what makes two of them the same, what someone wants to see first, what links out.                                          |

## Worked examples already live

- **URLs** (`39998:2efaa715…:urls`): `url` required and the link; `title`, `description`,
  `image`; facts for site, author, dates, format, paywall; NIP-73 `i`/`k` on every item.
- **Books** (`39998:6aca05b8…:books`): `d` = `ol-<Open Library work id>`, cover as image,
  Open Library and Goodreads link templates.
- **Food and Drink Places** (`39998:b83a28b7…:food-and-drink-places`): `d` = `osm-<type>-<id>`,
  `g` with prefixes 9, 6, 5, 4; address, hours and payment as facts.
- **GitHub Accounts**: one required field (`github-username`) and a link template; the
  rest is display.

Read any of them with `nak req -k 39998 -a <author> -d <d> wss://dcosl.brainstorm.world`.

## Before showing the design

- Every field has a reason to exist, and the person can say what each is for.
- The title field is filled for (nearly) every record in the sample.
- `check` passes and the example reads well.
- The description says what one item is, and where the data comes from.
