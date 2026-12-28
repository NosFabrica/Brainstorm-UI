# Tag grammar

The rules a header and its items follow, condensed from Brainstorm-UI's
[dlist-presentation-conventions.md](https://github.com/NosFabrica/Brainstorm-UI/blob/staging/docs/dictionary/dlist-presentation-conventions.md),
which says where each comes from (the DList NIP, a convention, a Tapestry draft, or
Brainstorm's own provisional choice). `DLIST prompt` prints the same grammar as Brainstorm's
List Management gives it to an AI; when the two disagree, the prompt is current.

## The header (kind 39998)

```
["d", "<slug>"]                                   the list's identifier: lowercase-hyphenated, plural noun (cat-breeds)
["names", "<Singular>", "<Plural>"]               "Cat Breed", "Cat Breeds"
["description", "<what the list is>"]             one item = one what; never where the data came from
["required" | "recommended" | "optional", "<field>", "<label>"]
["field-type", "<field>", "url" | "tel" | "email" | "address" | "event" | "geohash"]
["display", "<role>", "<field>"]                  title, summary, image, link, media, location
["display", "fact", "<field>", "<Label>"]         repeatable, in order
["image", "<https url>"]                          the list's icon
["link", "<template id>", "<relay>", "<placeholder>", "<field>", …]
["b", "39998:<own pubkey>:<d>", "pointer"]        points at itself: a candidate community concept (--concept)
["b", "<other list's address>", "pointer"]        a version of another list (--version-of)
```

Fields:

- A field's name is the tag an item carries it in: lowercase, hyphenated, no spaces.
  Never `d`, `z`, `b`, `e`, `a`, `p`, `alt`, `client`, `expiration`: those are the event's own.
- **required** only what every item has and is useless without (usually just the
  name). **recommended** what most have. **optional** the rest. An item missing a
  required field won't publish.
- The 3rd element is a short label ("Website", "ISBN-13"). It labels the field's link.
- A field declared twice keeps its strongest requirement. Declare each once.

Field types change rendering only where there is one obvious rendering:

| Type      | Values                                | Renders as                           |
| --------- | ------------------------------------- | ------------------------------------ |
| (none)    | anything                              | text                                 |
| `url`     | http(s) URLs                          | a link                               |
| `tel`     | phone numbers                         | a call link                          |
| `email`   | one email address                     | a mail link                          |
| `address` | `kind:pubkey:d` of another event      | that event's name, linked            |
| `event`   | an event id or `nevent`               | (provisional; shown as text for now) |
| `geohash` | geohash areas, each with its prefixes | (provisional; a map picker in forms) |

A renderer never guesses a type from a value. Numbers, dates, booleans and enums are text:
write dates as ISO 8601 (`2026-12-07`, `2026-12-07T19:30:00Z`), numbers bare with the unit in
the label (`["optional", "weight-kg", "Weight (kg)"]`), booleans `yes`/`no`.

## How an item reads: display roles

| Role       | The item's…                | Field value must be                                                   |
| ---------- | -------------------------- | --------------------------------------------------------------------- |
| `title`    | name, its largest text     | anything                                                              |
| `summary`  | line under the title       | anything                                                              |
| `image`    | own picture                | http(s) URL                                                           |
| `link`     | own page elsewhere         | http(s) URL                                                           |
| `media`    | playable file              | URL ending .mp3 .m4a .ogg .wav .flac .aac .opus .mp4 .webm .mov .m3u8 |
| `location` | place, offered as a map    | geohash; call the field `g`                                           |
| `fact`     | "Label: value" on its page | anything                                                              |

- A role names a **declared** field, once per role. The first tag for a role wins.
- Without hints: title is the first required field; summary is a field named `summary` or
  `description`; no image, link, media, location or facts. Always give `title`, and
  `summary`, `image` and `link` whenever the data has them.
- A fact never repeats a field another role shows. Its label defaults to the field name in
  words (`opening-hours` → "Opening hours").
- Facts show on the item's own page only, not in rows and cards: use them for what someone
  opening the item wants to see (origin, date, score, price), and keep it under ten.
- A value that fails its role's rule (an image that isn't http(s)) means that item has no
  image. It isn't an error, but `check` warns.

## Link templates

A link built from the item's fields, to a destination the header fixes:

```
["link", "<template event id>", "wss://dcosl.brainstorm.world", "<placeholder>", "<field>", …]
```

- Templates are items of the URL Templates list
  (`39998:2efaa715bbb46dd5be6b7da8d7700266d11674b913b8178addb5c2e63d987331:url-templates`),
  each `["url-template", "https://host/path/{name}"]` and `["name", "What it opens"]`.
  A header pins one **by event id**.
- Use an existing template when one builds the link (`templates.jsonl` lists them).
  Otherwise propose one in the list file's `"templates"` and name it in the `link` by its
  `ref`; `build` has it published first.
- Template rules: starts with a literal `https://host/`; placeholders `{name}` only after
  the host, letters, digits and `_`; nothing else (`{+path}`, `{?q}` are invalid). Values
  are percent-encoded, so a placeholder fills one path segment or query value, never a slash.
- Prefer a template over a stored URL when the URL is built from an id (`https://github.com/{username}`):
  the item stays small, and the link can be fixed in one place. Store a whole URL, as a
  `url` field shown as `link`, when the source gives one that can't be built.

## Items (kind 39999)

```
["d", "<stable id>"]                  from the thing itself: neva-masquerade, https://example.com/feed.xml
["z", "39998:<header author>:<d>"]    the list it's filed under
["<field>", "<value>"]                one tag per field that has a value, in the header's order
["alt", "<Singular>: <title>"]        what a client that can't draw it shows
```

`build` writes these. Beside the fields an item may carry single-letter index tags that
relays filter on; they aren't fields and need no declaration:

- `["i", "<external id>"]` + `["k", "<kind>"]`: NIP-73 external content, so every item about
  the same thing can be found: `["i", "https://example.com/page"]` + `["k", "web"]`,
  `["i", "isbn:9780441013593"]` + `["k", "isbn"]`, `["i", "geo:dr5r"]` + `["k", "geo"]`.
  Only use the NIP-73 forms; if unsure, leave `i` out. (The URLs list declares `i` as a field
  too, to show it; that's optional.)
- `["g", "<geohash>"]` and its shorter prefixes, for a place (`at` in the items file does this).
- `["t", "<hashtag>"]`, lowercase, for topics.

A field value is one string. A field given twice shows only its first value in Brainstorm: join
a list of values into one (`"Ethiopia, Egypt"`), which `build` does for an array. Where a list
already repeats a field (its items carry one tag per value), follow the list: name the field
with `--repeat` and an array becomes one tag per value.

## Versions and community concepts

- A **community concept** is a header that points at itself (`--concept`). The Brainstorm
  Dictionary lists the ones its curators published; anyone's can be adopted.
- A **version** of a list is your own header pointing at it with `b`. It reuses the list's
  `d`, declares the fields you want, and governs how _you_ read the list. Items are still
  filed under the original (`z` names it), so everyone's items stay in one place.
- Don't put `b` tags in the list file's `tags`: Brainstorm's import drops them. Use
  `--concept` or `--version-of`.
