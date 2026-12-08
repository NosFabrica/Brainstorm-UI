---
name: dlist-builder
description: "Model any data source (a public API, a feed, a dataset, or things described in conversation) as a Decentralized List (DCoSL) on Nostr: a kind-39998 header with fields and display hints, plus kind-39999 items ingested from the source, checked by Brainstorm's own list rules and handed over as nak commands or as JSON for Brainstorm's List Management import. Use when someone wants to make a DList, publish a list of things to Nostr, bring off-platform data in-protocol, or replace ad-hoc API calls with list items."
---

# DList builder

A **DList** is a list header (kind 39998) that says what its items record and how they read,
and items (kind 39999) that name the header with `["z", "39998:<author>:<d>"]`. This skill
turns a data source into one: a header, then an item per record, every event checked by the
same code Brainstorm draws lists with. The person signs and publishes; you never see a key.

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

- **The source**: a name, a URL, an API, a file, or "nothing yet, it's a new kind of thing".
- **What one item is**: one breed, one game, one feed entry, one tweet. Say it back as
  "one item = one …" and get a yes.
- **Who signs the header**: their npub. Items name it in `z`, so it's needed before items
  are built. Items may be signed by another key (a bot's); the header's author stays the same.
- **One-off or kept up to date**: a feed or a scoreboard is re-ingested; a breed list isn't.

Done when you can write "one item = one ‹thing›, from ‹source›, header signed by ‹npub›".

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

### 3. Find and sample the source

Read [references/sources.md](references/sources.md) before choosing a source. Prefer, in
order: an official API that needs no key; an open dataset (Wikidata, OpenStreetMap, Open
Library, government open data); a feed (RSS, Atom, JSON Feed); scraping, only where the
site's terms allow it. For a thing with no source, skip to step 4 and design from the
conversation.

Save a real sample of at least five records under `dlists/<d>/data/`, raw, as fetched. Then
note: each record's stable id, which fields are always present, their formats, and the
data's licence.

Done when the sample is saved, the stable id is chosen, and the licence is known (or the
person is told it isn't).

### 4. Design the header

Read [references/modeling.md](references/modeling.md) and
[references/tag-grammar.md](references/tag-grammar.md). Get today's URL templates, then the
grammar as Brainstorm states it:

```sh
nak req -k 9999 -k 39999 -t z=39998:2efaa715bbb46dd5be6b7da8d7700266d11674b913b8178addb5c2e63d987331:url-templates -l 500 wss://dcosl.brainstorm.world > templates.jsonl
DLIST prompt --templates templates.jsonl
```

Write `dlists/<d>/<d>.list.json` in the import format the prompt shows (`d`, `tags`,
`templates`, `example`, `notes`), with an `example` taken from a real record of the sample.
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
gets a stable `d` from the source's own id (`wikidata-q42599`, `osm-node-123`, `nba-0022300061`).

```sh
node map.mjs data/sample.json > <d>.items.jsonl
DLIST check <d>.list.json --items <d>.items.jsonl --templates templates.jsonl
```

Done when every record is drafted or each blocked one is explained (a breed with no English
name is a fair skip; a mapping bug is not), and you have read the readout of at least five
items and they read the way a person would want.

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
