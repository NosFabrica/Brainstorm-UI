# Building, publishing and reading back

## Files in a list's folder

```
dlists/<d>/
  data/                    raw source responses, as fetched
  map.mjs                  source records → items file
  <d>.list.json            the header, in Brainstorm's import format
  <d>.items.jsonl          one record per line
  templates.jsonl          today's URL templates (nak req)
  headers.jsonl            published headers (nak req), for find and --version-of
  build/                   what `DLIST build` writes
```

## The list file

Brainstorm's import format, as `DLIST prompt` shows it:

```json
{
  "d": "cat-breeds",
  "tags": [["names", "Cat Breed", "Cat Breeds"], ["required", "name", "Breed name"], …],
  "templates": [{ "ref": "wikidata-item", "name": "Wikidata item", "template": "https://www.wikidata.org/wiki/{id}" }],
  "example": { "name": "Abyssinian", "wikidata": "Q206984" },
  "notes": []
}
```

The same file pastes into Brainstorm's **Import from JSON…** unchanged. `DLIST check` and
`build` also take a header event as `nak req` prints it, so an existing list can be read
straight from the relay:

```sh
nak req -k 39998 -a <author hex> -d <d> wss://dcosl.brainstorm.world > existing.json
```

## Items file

JSON Lines, one record per line:

```json
{"d": "wikidata-q42599", "values": {"name": "Neva Masquerade", "origin": ["Russia", "Soviet Union"], "wikidata": "Q42599"}}
{"d": "osm-node-123", "values": {"name": "Café X"}, "at": {"lat": 40.7128, "lon": -74.006}}
{"d": "rss-3f2a9c01d4e5b6a7", "values": {"title": "…", "url": "https://…"}, "tags": [["i", "https://…"], ["k", "web"]]}
```

- `d`: the item's stable id. Without one, the item gets a random `d`, and running the build
  again publishes it twice.
- `values`: field → value. Numbers become text, arrays are joined with ", ", empty values are
  dropped. A field the list doesn't declare blocks the item.
- `at`: a point. The list's `location` field gets its 9-character geohash, plus the
  6-, 5- and 4-character cells that relays find it by area with.
- `tags`: extra single-letter tags (`i`, `k`, `t`, `r`), written after the fields.

## Commands

```sh
DLIST prompt --templates templates.jsonl                  # the grammar, as Brainstorm gives it to an AI
DLIST find headers.jsonl <words…>                         # published lists that match
DLIST check <d>.list.json [--items <d>.items.jsonl] --templates templates.jsonl [--json]
DLIST build <d>.list.json --author <npub> --out build --items <d>.items.jsonl \
  --templates templates.jsonl [--concept | --version-of <address> --headers headers.jsonl] \
  [--signed-templates build/templates.signed.jsonl] [--relay wss://…]… [--app https://…]
```

- `check` exits 2 while anything blocks; `BLOCKING` lines say what.
- `--concept`: the header points at itself, a candidate community concept.
- `--version-of`: the header is your version of another list; items are filed under that list.
  Give your version the same `d` as the list it's a version of.
- `--relay`: where the printed commands publish (default `wss://dcosl.brainstorm.world`, the
  tag hub Brainstorm reads lists from). Add the person's own write relays if they want copies there.
- `--app`: the Brainstorm the printed links open (default `https://brainstorm.world`; staging is
  `https://brainstorm-staging.nosfabrica.com`).

## Publishing with nak

`build` prints the exact commands. The shape:

```sh
nak event --prompt-sec wss://dcosl.brainstorm.world < build/header.unsigned.jsonl
nak event --prompt-sec wss://dcosl.brainstorm.world < build/items.unsigned.jsonl
```

- nak reads one event per line, asks for the key once, signs each line and publishes it.
- `--sec bunker://…` signs with a remote signer (NIP-46) instead of a pasted key.
  `NOSTR_SECRET_KEY` in the environment works too; that's the person's to set.
- The person runs these. Don't ask for, read, store or echo a secret key.
- Items may be signed by a different key from the header's (a bot's); `z` still names the
  header's author, because `build` was given `--author`.
- New URL templates: `build` stops first and prints
  `nak event --prompt-sec <relay> < build/templates.unsigned.jsonl > build/templates.signed.jsonl`.
  The signed output is what gives their ids; build again with `--signed-templates`.

## Through Brainstorm instead

Settings › Dictionary › List Management › **New list** › **Import from JSON…**: paste
`<d>.list.json`. The form fills in beside a preview of the example item, says what it
dropped and why, publishes new URL templates before the list, and signs with the person's
own signer. Items aren't imported in bulk there: publish them with nak. After publishing,
the list's **Items** tab checks every item the relays hold.

## Updating and removing

- **Update**: change the list file or the mapping, build again, publish again. The same `d`
  replaces: the header in place, each item in place. An item dropped from the source isn't
  removed by a re-run.
- **Remove an item**: a NIP-09 deletion naming its address, signed by the item's author:
  `nak event -k 5 -t a=39999:<author hex>:<d> -c "" --prompt-sec wss://dcosl.brainstorm.world`.
  Relays may or may not honour it.
- **Withdraw a version or concept pointer**: republish the header with `["b", "b-tag-deferred"]`
  in place of its pointer.

## Checking the relay

```sh
nak req -k 39998 -a <author hex> -d <d> wss://dcosl.brainstorm.world
nak req -k 39999 -t z=39998:<author hex>:<d> -l 5000 wss://dcosl.brainstorm.world | wc -l
```

Compare the count with `items.unsigned.jsonl`'s line count. A shortfall usually means the
relay rate-limited the batch: publish the file again. Each item is signed afresh and replaces
itself at its `d`, so a second run adds nothing twice.

## Reading

An app that used to call the source's API reads the list instead:

```json
["REQ", "items", { "kinds": [39999], "#z": ["39998:<author hex>:<d>"], "limit": 5000 }]
```

- Keep the newest event per `pubkey` + `d`.
- Anyone can file an item under any list. Read only the authors you trust
  (`"authors": [<header author>, <bot key>]`), or weigh them by web of trust as Brainstorm
  does (NIP-85 kind-30382 ranks).
- Read each field by the header's declarations and display roles, not by position:
  [tag-grammar.md](tag-grammar.md). In JavaScript, `scripts/lib/lists.js` exports
  Brainstorm's own readers (`definitionOf`, `checkItem` and its `resolved` readout).
- Relays answer tag filters on single-letter tags only: `#z`, `#g`, `#i`, `#t`, not a field
  like `#origin`. Put what an app must query by in an index tag (§ Items file, `tags`).
