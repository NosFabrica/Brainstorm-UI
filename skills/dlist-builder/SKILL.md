---
name: dlist-builder
description: "Design a standalone Decentralized List (DCoSL) header for any kind of thing on Nostr: a kind-39998 header with its own fields and display hints, drawing on public APIs, feeds, datasets or conversation for ideas but recording no provenance, checked by Brainstorm's own list rules and handed over as nak commands or as JSON for Brainstorm's List Management import. Items are made by other means (scripts, downloads, scraping); the skill builds them only when asked. Use when someone wants to make a DList, model a kind of thing on Nostr, bring off-platform data in-protocol, or replace ad-hoc API calls with a list."
---

# DList builder

A **DList** is a list header (kind 39998) that says what its items record and how they read,
and items (kind 39999) that name the header with `["z", "39998:<author>:<d>"]`. This skill
designs the **header**: its fields, their types, how an item reads (title, summary, image,
link, facts), and its link templates, all checked by the same code Brainstorm draws lists
with. The person signs and publishes; you never see a key.

**Items are off by default.** They're made by other means: a script, a download, a scraper,
a bot, people adding them in Brainstorm. Don't fill a list with items unless the person asks
for it; then see [Items, when asked](#items-when-asked).

**The list is ours.** A DList models a kind of thing in its own terms: its own fields, its
own shape, its own ids, standing on its own like a mirror of the world rather than a copy of
one database. Outside sources (APIs, datasets, feeds, sites) are reference: they show what
fields a thing usually has. They never show up as provenance: no field, `d`, tag or
description says where anything came from. A header for items fed from a live source (a
feed, a scoreboard) may mirror that source's shape closely, in plain names, and still
records nothing about it. A field may point outward when a reader wants to go there (a
feed's URL, a website, an id a link template fills): that describes the thing, not how we
got it.

Work in a folder of its own for each list, `dlists/<d>/` in the current project unless the
person names another.

The helper is `scripts/dlist.mjs` in this skill's folder (Node 20+, no install). Call it
`DLIST` below: `node <skill dir>/scripts/dlist.mjs`. Publishing and reading relays use
[nak](https://github.com/fiatjaf/nak). If `nak` is missing, say so and give the install
line (`go install github.com/fiatjaf/nak@latest`, or a package manager's); the import path
in step 6 needs no nak.

**Relays.** Read and publish at `wss://dcosl.brainstorm.world`, the tag hub Brainstorm reads
lists from, unless the person names another (a local test relay, their own): then use theirs
in every command here, and give it to `DLIST build` as `--relay`. Read as the commands here
do, with `timeout` in front and `< /dev/null` after: without a terminal, `nak req` waits for
filters on its standard input and never ends. A read of every header or of a whole list adds
`--paginate -l 100000`: a relay sends a few thousand events at most per request. A relay can be slow to show events it was just
sent: if a count right after publishing is short, wait a few seconds and read again.

## Steps

### 1. Pin down the thing

Find out, asking only what you can't infer:

- **The thing**: a name, a URL, an API, a file, or "nothing yet, it's a new kind of thing".
- **What one item is**: one breed, one game, one feed entry, one tweet. Say it back as
  "one item = one …".
- **What makes two of them the same thing**: the breed's name, a feed's URL, a game's date
  and teams. Whatever makes items later uses it for each item's `d`.
- **Who signs the header**: their npub.

Done when you can write "one item = one ‹thing›, the same thing when ‹key› matches, header
signed by ‹npub›".

### 2. Look for a list that already exists

A second "Cat Breeds" splits everyone's items in two. Fetch the published headers and search them:

```sh
timeout 60 nak req -k 39998 --paginate -l 100000 wss://dcosl.brainstorm.world < /dev/null > headers.jsonl
DLIST find headers.jsonl cat breed
```

- A **community concept** that fits: items go under it, and there may be no header to make.
  If its fields fall short, make the person's own version of it (`--version-of`, step 5)
  rather than a new list.
- Nothing fits: say which came closest and why it doesn't fit, then go on.

Done when the person has chosen an existing coordinate, or none fits.

### 3. Look at real examples

Read [references/sources.md](references/sources.md). Find where things of this kind are
already described (the person's own API, a public API, an open dataset, a feed, a site) and
look at a few real records: what they say about one thing, what's always there, what's
rare, what formats. That's what the header is drawn from. For a thing with no source, design
from the conversation and from similar lists (`DLIST find`).

Done when you can name the fields real records have.

### 4. Design the header

Read [references/modeling.md](references/modeling.md) and
[references/tag-grammar.md](references/tag-grammar.md). Get today's URL templates, then the
grammar as Brainstorm states it:

```sh
timeout 30 nak req -k 9999 -k 39999 -t z=39998:2efaa715bbb46dd5be6b7da8d7700266d11674b913b8178addb5c2e63d987331:url-templates -l 500 wss://dcosl.brainstorm.world < /dev/null > templates.jsonl
DLIST prompt --templates templates.jsonl
```

Write `dlists/<d>/<d>.list.json` in the import format the prompt shows (`d`, `tags`,
`templates`, `example`, `notes`), with an `example` modelled on a real record. Name fields
for what they are to a reader, not for where a source keeps them, and leave the source's
own ids and bookkeeping behind. Then:

```sh
DLIST check <d>.list.json --templates templates.jsonl
```

Show the person a table: each field, its requirement, its type, and the part it plays
(title, summary, image, link, fact, location, link template), plus the example's readout
line. Change it until they agree.

Done when `check` reports no `BLOCKING` line, every warning is fixed or explained to the
person, and the person has agreed the table.

### 5. Build

```sh
DLIST build <d>.list.json --author <npub> --out build --templates templates.jsonl [--concept | --version-of <address> --headers headers.jsonl]
```

`--concept` makes the header point at itself: a candidate community concept that others can
adopt. Use it for a new list meant to be the shared one; ask if unsure. `--version-of` makes
it the person's own version of an existing list (step 2), with the same `d`.

If the list proposes a new URL template, `build` stops and prints the `nak` line that
publishes the template first: its id goes into the header, and only signing gives an id.
Once the person has run it, build again with `--signed-templates build/templates.signed.jsonl`.

`build` writes `header.unsigned.jsonl`, `report.json` and `preview.html`, the example item
as Brainstorm reads it. Give the person the preview.

Done when `build` has written the header and printed the publish commands.

### 6. Hand over

Give the person both ways in, and let them choose:

- **nak**: the commands `build` printed. `--prompt-sec` asks for their key in their own
  terminal; `--sec bunker://…` uses a remote signer instead. Never ask for an nsec, never put
  one in a file or a command you write, and never run the publish yourself unless the person
  asks you to and supplies the signer themselves.
- **Brainstorm**: Settings › Dictionary › List Management › New list › **Import from JSON…**,
  paste `<d>.list.json`, and the form fills in beside a live preview of the example item.

For whatever will make the items, give them in a few lines: the list's coordinate
(`39998:<author hex>:<d>`, the `z` every item carries), the field names, and how an item's
`d` is chosen (step 1). [references/publishing.md](references/publishing.md) § Items file
is the format `DLIST build --items` takes, if their script wants the checks too.

Done when the person has the commands or the JSON, and knows which file holds what.

### 7. After they publish

When the person says it's published, run the `nak req` line `build` printed and report
whether the header is there.

## Items, when asked

Only when the person asks for items to be made here. For material of any other shape (a scan,
a mixed folder, a mailbox), or to check items against a published list, the `dlist-items`
skill does the fitting with more care. For one regular source mapped by a script:

1. Save a sample of at least five source records under `dlists/<d>/data/`, raw. Licensing is
   handled by a separate workflow, outside this skill: copy the values and add no credit.
2. Write `dlists/<d>/map.mjs` (or another language if the project prefers): it reads the
   sample or the live source and prints one JSON object per line, as
   [references/publishing.md](references/publishing.md) § Items file describes. Each record
   gets a stable `d` from what makes the thing itself, never from a source's record id:
   `neva-masquerade`, `https://example.com/feed.xml`, `2026-12-07-lal-at-bos`. Two records
   that come out with the same `d` are the same thing twice; `check` blocks the second.
3. Check, then build with the items:

   ```sh
   node map.mjs data/sample.json > <d>.items.jsonl
   DLIST check <d>.list.json --items <d>.items.jsonl --templates templates.jsonl
   DLIST build <d>.list.json --author <npub> --out build --items <d>.items.jsonl --templates templates.jsonl
   ```

   `build` adds `items.unsigned.jsonl` and puts every item in `preview.html`. Items filed
   under another list (`--version-of`) name that list in `z`.

4. After they publish, count the items on the relay against the count built. For a source
   that changes, a re-run updates each item in place at its `d`.

Done when every record is drafted or each blocked one is explained, no item says where it
came from, and you've read the readout of at least five items.

## Reading the list back

The point of the list is often to replace an app's own API calls. To read it in an app:

```json
{ "kinds": [39999], "#z": ["39998:<author>:<d>"], "limit": 5000 }
```

on `wss://dcosl.brainstorm.world`. Keep the newest event per `pubkey:d`, and weigh items by
who signed them: anyone can file an item under any list. More in
[references/publishing.md](references/publishing.md) § Reading.
