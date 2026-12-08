---
name: dlist-builder
description: "Model any kind of thing as a standalone Decentralized List (DCoSL) on Nostr, drawing on public APIs, feeds, datasets or conversation for ideas and values but recording no provenance: a kind-39998 header with its own fields and display hints, plus kind-39999 items, checked by Brainstorm's own list rules and handed over as nak commands or as JSON for Brainstorm's List Management import. Use when someone wants to make a DList, publish a list of things to Nostr, bring off-platform data in-protocol, or replace ad-hoc API calls with list items."
---

# DList builder

A **DList** is a list header (kind 39998) that says what its items record and how they read,
and items (kind 39999) that name the header with `["z", "39998:<author>:<d>"]`. This skill
turns a data source into one: a header, then an item per record, every event checked by the
same code Brainstorm draws lists with. The person signs and publishes; you never see a key.

**The list is ours.** A DList models a kind of thing in its own terms: its own fields, its
own shape, its own ids, standing on its own like a mirror of the world rather than a copy of
one database. Outside sources (APIs, datasets, feeds, sites) are reference. They show what
fields a thing usually has, and they can supply the values when items are filled in bulk.
They never show up as provenance: no field, `d`, tag or description says where an item's
data came from. A list fed from a live source (a feed, a scoreboard) may mirror that source's
shape closely, in plain names, and still records nothing about it. A field may point outward
when a reader wants to go there (a feed's URL, a website, an id a link template fills): that
describes the thing, not how we got it.

Work in a folder of its own for each list, `dlists/<d>/` in the current project unless the
person names another. Everything there is rerunnable: the sample, the mapping script, the
list file, the built events.

The helper is `scripts/dlist.mjs` in this skill's folder (Node 20+, no install). Call it
`DLIST` below: `node <skill dir>/scripts/dlist.mjs`. Publishing and reading relays use
[nak](https://github.com/fiatjaf/nak). If `nak` is missing, say so and give the install
line (`go install github.com/fiatjaf/nak@latest`, or a package manager's); the import path
in step 7 needs no nak.

## Steps

### 1. Pin down the thing

Find out, asking only what you can't infer:

- **The thing**: a name, a URL, an API, a file, or "nothing yet, it's a new kind of thing".
- **What one item is**: one breed, one game, one feed entry, one tweet. Say it back as
  "one item = one …" and get a yes.
- **What makes two of them the same thing**: the breed's name, a feed's URL, a game's date
  and teams. That becomes each item's `d`.
- **Where values come from, if anywhere**: filled in bulk from a source, or added by hand
  later. Either way the source only informs the list.
- **Who signs the header**: their npub. Items name it in `z`, so it's needed before items
  are built. Items may be signed by another key (a bot's); the header's author stays the same.
- **One-off or kept up to date**: a feed or a scoreboard is re-ingested; a breed list isn't.

Done when you can write "one item = one ‹thing›, the same thing when ‹key› matches, header
signed by ‹npub›".

### 2. Look for a list that already exists

A second "Cat Breeds" splits everyone's items in two. Fetch the published headers and search them:

```sh
nak req -k 39998 -l 5000 wss://dcosl.brainstorm.world > headers.jsonl
DLIST find headers.jsonl cat breed
```

- A **community concept** that fits: file items under it (its coordinate in `z`; build with
  its author's npub as `--author`, and don't publish a header). If its fields fall short, the
  person makes their own version of it from its Dictionary entry in Brainstorm, rather than a
  new list.
- Nothing fits: say which came closest and why it doesn't fit, then go on.

Done when the person has chosen an existing coordinate, or agreed that none fits.

### 3. Look at real examples

Read [references/sources.md](references/sources.md). Find where things of this kind are
already described (the person's own API, a public API, an open dataset, a feed, a site) and
look at real records: what they say about one thing, what's always there, what's rare,
what formats. That's what the header is drawn from. For a thing with no source, design from
the conversation and from similar lists (`DLIST find`).

If items will be filled from a source, save a sample of at least five records under
`dlists/<d>/data/`, raw, and check its licence: data that asks for credit or share-alike
(OpenStreetMap's ODbL, CC BY) isn't copied into items without the person's say-so, because
the list carries no credit line.

Done when you can name the fields real records have, and, for a bulk fill, the sample is
saved and the person knows the licence.

### 4. Design the header

Read [references/modeling.md](references/modeling.md) and
[references/tag-grammar.md](references/tag-grammar.md). Get today's URL templates, then the
grammar as Brainstorm states it:

```sh
nak req -k 9999 -k 39999 -t z=39998:2efaa715bbb46dd5be6b7da8d7700266d11674b913b8178addb5c2e63d987331:url-templates -l 500 wss://dcosl.brainstorm.world > templates.jsonl
DLIST prompt --templates templates.jsonl
```

Write `dlists/<d>/<d>.list.json` in the import format the prompt shows (`d`, `tags`,
`templates`, `example`, `notes`), with an `example` taken from a real record. Name fields for
what they are to a reader, not for where a source keeps them, and leave the source's own
ids and bookkeeping behind.
Then:

```sh
DLIST check <d>.list.json --templates templates.jsonl
```

Show the person a table: each field, its requirement, its type, and the part it plays
(title, summary, image, link, fact, location, link template), plus the example's readout
line. Change it until they agree.

Done when `check` reports no `BLOCKING` line, every warning is fixed or explained to the
person, and the person has agreed the table.

### 5. Map records to items

Write `dlists/<d>/map.mjs` (or another language if the project prefers): it reads the
sample or the live source and prints one JSON object per line, as
[references/publishing.md](references/publishing.md) § Items file describes. Each record
gets a stable `d` from what makes the thing itself (step 1), never from a source's record id:
`neva-masquerade`, `https://example.com/feed.xml`, `2026-12-07-lal-at-bos`. Two source
records that come out with the same `d` are the same thing twice; `check` blocks the second.

```sh
node map.mjs data/sample.json > <d>.items.jsonl
DLIST check <d>.list.json --items <d>.items.jsonl --templates templates.jsonl
```

Done when every record is drafted or each blocked one is explained (a breed with no English
name is a fair skip; a mapping bug is not), no item carries anything that says where it came
from, and you have read the readout of at least five items and they read the way a person
would want.

### 6. Build

```sh
DLIST build <d>.list.json --author <npub> --out build --items <d>.items.jsonl --templates templates.jsonl [--concept]
```

`--concept` makes the header point at itself: a candidate community concept that others can
adopt. Use it for a new list meant to be the shared one; ask if unsure.

If the list proposes a new URL template, `build` stops and prints the `nak` line that
publishes the template first: its id goes into the header, and only signing gives an id.
Once the person has run it, build again with `--signed-templates build/templates.signed.jsonl`.

`build` writes `header.unsigned.jsonl`, `items.unsigned.jsonl`, `report.json` and
`preview.html`, a page of every item as Brainstorm reads it. Give the person the preview.

Done when `build` has written the header and items files and printed the publish commands.

### 7. Hand over

Give the person both ways in, and let them choose:

- **nak**: the commands `build` printed. `--prompt-sec` asks for their key once, in their
  own terminal; `--sec bunker://…` uses a remote signer instead. Never ask for an nsec, never
  put one in a file or a command you write, and never run the publish yourself unless the
  person asks you to and supplies the signer themselves.
- **Brainstorm**: Settings › Dictionary › List Management › New list › **Import from JSON…**,
  paste `<d>.list.json`, and the form fills in beside a live preview of the example item.
  The header publishes from there. Items still go in with nak: the import takes the header only.

Then give them what `build` printed for checking the relay and opening the list on Brainstorm.

Done when the person has the commands or the JSON, and knows which file holds what.

### 8. After they publish

When the person says it's published, run the two `nak req` lines `build` printed. Report the
header found (or not) and the count of items against the count built.

For a source that changes, point them at re-running steps 5 to 7: the same `d` replaces an
item, so a re-run updates the list in place rather than adding to it.

## Reading the list back

The point of the list is often to replace an app's own API calls. To read it in an app:

```json
{ "kinds": [39999], "#z": ["39998:<author>:<d>"], "limit": 5000 }
```

on `wss://dcosl.brainstorm.world`. Keep the newest event per `pubkey:d`, and weigh items by
who signed them: anyone can file an item under any list. More in
[references/publishing.md](references/publishing.md) § Reading.
