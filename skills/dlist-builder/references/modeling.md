# Modeling a list

## Principles

1. **The list is ours.** It models a kind of thing in its own terms and stands on its own.
   Sources gave ideas and maybe values; nothing in the header or the items says which. A
   reader should never need to know a source existed.
2. **One item = one thing that has its own identity.** A breed, a game, a feed entry, a
   place. Not a page of results, not a day's worth of things. If one thing holds several
   others (a game with two teams and forty players' stats), the item is the game, and the
   teams and players are items of their own lists, named by `address` fields.
3. **The `d` comes from the thing, not from a database.** Whatever makes two of them the
   same thing, made plain: a name (`neva-masquerade`), the thing's own URL
   (`https://example.com/feed.xml`), a date and the parties (`2026-12-07-lal-at-bos`), a
   world identifier the thing carries itself (`isbn-9780441013593`). Re-filling then
   replaces each item in place, and two source records of the same thing fold into one.
   Never a source's record id (`wikidata-q42599`, `osm-node-123`, `tmdb-603`). A thing with
   no natural key that's made by hand gets Brainstorm's own `d` (leave `d` out); it then
   can't be re-filled in place.
4. **Point, don't carry.** An item names a thing and says what it is; it never carries the
   thing itself. Link to an article, don't copy its text; link to an image, don't re-host it;
   for a song, the title, artist and a link, never the lyrics. A one-line description in your
   own words (or a source's own short description) is fine.
5. **Fields are named for the reader.** Plain words for what the value is, and the names
   other lists already use for the same thing (`name`, `title`, `description`, `image`,
   `url`, `author`, `published-at`, `g`): run `DLIST find` and look at similar lists. Not the
   names a source keeps them under (`strBreed`, `P495`). A list fed from a live source may
   mirror that source's fields one for one, renamed plainly.
6. **Keep it lean.** Declare what a person reading the list wants and what identifies the
   thing. Ten fields is a lot. A source's ids, flags, counters, fetch dates and API URLs stay
   behind.
7. **Required means "every item has it, and is useless without it".** Usually the name.
   Everything else is recommended or optional, so an incomplete record still lists.
8. **An outward field earns its place by its reader.** A feed's URL, a website, a
   Wikipedia article, or an id a link template fills (`github-username`) is there because
   someone reading the list wants to go there. Not because the data came from there: if
   nobody reading cat breeds wants Wikidata, there's no `wikidata` field.
9. **Things that change are replaced, not appended.** A score, a price, a status: the item
   holds the current value, and a re-fill republishes it at the same `d`. Add `updated-at`
   when readers need to know how fresh the value is. History that matters is items of its
   own (one per game, not one per team).

## Choosing what each part shows

Ask: on a card in a list of these, what should a person see?

- **title**: what people call it. Never an id, unless that's all the thing has.
- **summary**: the one line that tells two items apart: an artist, a team-vs-team line, a
  feed's site name, a breed's description.
- **image**: the thing's own picture (cover, photo, logo), not a site's icon. The list's
  `image` tag is the icon every item falls back to: a Twemoji pinned by version works well,
  `https://cdn.jsdelivr.net/gh/jdecked/twemoji@15.1.0/assets/svg/<codepoint>.svg`.
- **link**: the thing's own page elsewhere (its official site, its Wikipedia article).
- **facts**: what someone opening the item looks for: origin, date, score, price, rating.
- **location**: anything with a place: give `at` in the items file, call the field `g`.
- **media**: only for a direct audio or video file URL.

## Relations between lists

When one thing refers to another that is a list item itself (a game's teams, a book's
author, a song's album), give the field type `address` and the value the other item's
address `39999:<pubkey>:<d>`. Build the referenced list first. When the other thing has no
list and doesn't need one, a plain text name is fine.

## Patterns

| Kind of thing                           | One item =               | `d`                                                   | Notes                                                                                                                    |
| --------------------------------------- | ------------------------ | ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Reference (breeds, elements, countries) | one entry                | its name, slugged (`neva-masquerade`)                 | Wikidata has most of these, CC0, for values.                                                                             |
| Works (books, movies, songs)            | one work                 | title and year or author, slugged (`the-matrix-1999`) | Cover as image; `i` with NIP-73 `isbn` where it applies.                                                                 |
| Places                                  | one place                | name and a 7-character geohash (`joes-pizza-dr5regw`) | `at` → `g`; address and opening hours as facts.                                                                          |
| Feeds (RSS, Atom, JSON Feed)            | one feed                 | its URL                                               | title, description, `feed-url`, site link. The feed's URL is an outward field a reader may use, or may ignore.           |
| Feed entries                            | one entry                | its link                                              | title, summary (trimmed), link, `published-at`, `site-name`; `i` = the URL, `k` = web.                                   |
| Social posts (tweets, notes)            | one post                 | its URL                                               | Point, don't carry: author, date, URL, and at most a short excerpt. Item per post is right only when people curate them. |
| Events, games, matches                  | one game                 | date and the parties (`2026-12-07-lal-at-bos`)        | `starts-at` ISO; teams as `address` fields or text; score as facts; replaced as it changes.                              |
| Stats                                   | one subject per period   | subject and period (`lebron-james-2025-26`)           | One list per kind of stat line. Numbers as text, unit in the label.                                                      |
| A new kind of thing                     | (decide with the person) | a natural key, or leave `d` out                       | Design from conversation: ask what makes two of them the same, what someone wants to see first, what links out.          |

## Lists already live

- **URLs** (`39998:2efaa715…:urls`): `d` is the URL itself; `url` required and the link;
  `title`, `description`, `image`; facts for site, author, dates, format, paywall; NIP-73
  `i`/`k` on every item.
- **Books** (`39998:6aca05b8…:books`) and **Food and Drink Places**
  (`39998:b83a28b7…:food-and-drink-places`): good for shape (cover as image, link templates,
  `g` with prefixes 9, 6, 5, 4, address and hours as facts). Their `d`s are source record ids
  (`ol-…`, `osm-…`), made before this skill; don't copy that into a new list. Items added to
  those lists do follow it (the `dlist-items` skill), so a thing lands at the address it has.
- **GitHub Accounts**: one required field (`github-username`) and a link template; the
  rest is display.

Read any of them with `timeout 30 nak req -k 39998 -a <author> -d <d> wss://dcosl.brainstorm.world < /dev/null`.

## Before showing the design

- Every field has a reason to exist for a reader, and the person can say what each is for.
- Nothing in the header or the example names where the data came from.
- The title field is filled for (nearly) every record in the sample.
- `check` passes and the example reads well.
- The description says what one item is.
