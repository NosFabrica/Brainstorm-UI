# Fitting material to a header

The header is the contract. The material is whatever arrived. Fitting is deciding, for each
thing in the material, which of the header's fields it fills and with what, and saying how
you decided.

## Two ways to fit

**Regular material**: many records of one shape (an API's JSON, a CSV, a feed). Judging each
record by hand is slow and no better. Instead:

1. Read five to ten records closely and decide the mapping: which source key fills which
   field, which conversions, what has no field.
2. Write `fit.mjs` (or the project's language): raw records in, one `items.jsonl` line out per
   record, with the same fit notes on every line (`"name": "copied"`, `"price"` in `left`).
3. Run it, then judge a sample of its output against the raw records: at least ten, and
   every record the script found odd (a missing key, an empty title, a value of the wrong
   shape). Fix the script, not the output.

**Irregular material**: a scanned page, photos, a folder of mixed files, a mailbox, a pile of
transcripts. Judge each thing. For many things, split the material into parts and fit each
part with a helper agent given `DLIST brief`'s output and this file; merge their lines and run
`fit` over the whole.

## Split: what are the things?

List the things before fitting any. A thing is what one item is (`brief` says: "one item =
one ‹singular›"). For each, note where it is in the material: that's its `from` ("p. 2,
top-left photo", "record 14", "invoice.pdf, line 3", "clip 4, 0:42").

- One file may hold many things (a catalogue page), and one thing may be spread over many
  (a cover photo plus a price sticker in the next photo). Join them into one line.
- Leave out what isn't a thing of this kind: adverts, page furniture, a passing mention that
  says nothing about it, a thing of another kind.
- The same thing twice in the material is one line.

## Fit: each field

For each declared field, in the header's order, decide its value and how you got it:

| How         | When                       | Example                                                                                                                                |
| ----------- | -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `copied`    | the material says it       | the spine reads "Layered Money"                                                                                                        |
| `converted` | it says it in another form | "© 2021" → `2021` under "Year first published"; "180 pp." → `180`; "978-1-7361105-1-5" → `9781736110515`; a list joined into one value |
| `inferred`  | it shows it without saying | a cover printed in English → language `eng`                                                                                            |
| (left out)  | it doesn't say or show it  |                                                                                                                                        |

- **Only the header's fields.** An item with any other field is blocked. Anything the material
  has that no field takes goes in `left`, by a plain name, so the person can see what the
  header is missing.
- **Only the material.** Not what you know about the thing from elsewhere, however sure.
  Infer from what's there, reading it with general knowledge (a city and a ZIP code give the
  country and the state), say from what in a `note`, and don't infer a required field unless
  the material leaves no doubt.
- **Fields for where it came from.** If the header declares them (`source`, `license`, a
  source's id such as `btcmap-id`), fill them when the material or the person gives the value.
  Add nothing of the kind the header doesn't ask for.
- **The field's rules.** `brief` gives each field's label (what it means: read it, it's the
  header's own word) and rule: http(s) URLs for links and images, ISO 8601 dates, numbers bare
  with the unit the label names, `yes`/`no`. A place goes in `"at": {"lat": …, "lon": …}`, and
  the helper writes its geohash.
- **The list's own way of writing it.** The items already on the list show how a field's
  values are written there (`fast_food`, not "Fast food"; `US`, not "United States"). Write
  yours the same way, and call it `converted`. Where the list writes it two ways, follow most of
  its items and say so in the note.
- **The list as a key.** Where the material says something in its own code (a map icon, a
  category number) and the list already holds some of the same things (by the same id), see how
  the list files those, and say how many agreed in the note: "café icon → `cafe`, as 13 of 13".
  It's still `inferred`, and one that disagrees is a doubt.
- **Point, don't carry.** A link to an image, not the image; a short description in plain
  words, not a page of copied text.
- **Doubt.** Anything you're unsure of (a title cut off by the page edge, two prices, a
  blurred digit) goes in `"doubt"`, in a sentence. It puts the item at the top of the review.

## The `d`: which item is it?

An item's `d` is its address in the list; publishing at the same `d` replaces the item.

1. **It's already on the list as yours** (the signer's): use that item's `d`. `fit` marks it
   "updating yours", and warns about any value the old item had that the new line lacks.
   Carry those over unless the material says they've changed.
2. **It's already there, someone else's**: `fit` says "listed by others". Leave yours out
   (`"leave"`) and name them to the person: they can vouch for theirs in Brainstorm, or ask for
   their own.
3. **It's new**: follow the pattern of the `d`s already there (`brief` shows some) when the
   material lets you rebuild it. Some lists use a source's ids (`osm-node-<id>`, `ol-<id>`):
   when the material carries that id, use the pattern, so the thing lands at the address
   everyone else files it under. A pattern you can't rebuild (the random tail Brainstorm's add
   form appends) isn't one to follow. Otherwise make it from what makes the thing itself: its
   name in lowercase with hyphens (`layered-money`), its own URL, or a date and the parties
   (`2026-12-07-lal-at-bos`). On a list without a source-id pattern, never start one.

`fit` matches by Brainstorm's rule (the same value in the list's identifying field, whatever
its capitals). Use judgment past that: "The Price of Tomorrow" and "The Price of Tomorrow: Why Deflation
Is the Key to an Abundant Future" may be the same book, and two books called "Bitcoin" may not be.

## The items file

JSON Lines, one thing per line:

```json
{
  "d": "layered-money",
  "values": { "title": "Layered Money", "author": "Nik Bhatia", "isbn": "9781736110515", "year": "2021" },
  "tags": [
    ["i", "isbn:9781736110515"],
    ["k", "isbn"]
  ],
  "fit": {
    "from": "api record 7",
    "fields": {
      "title": "copied",
      "author": { "how": "converted", "note": "first of authors[]" },
      "isbn": "copied",
      "year": { "how": "converted", "note": "publish_date \"March 2021\"" }
    },
    "left": { "publisher": "Nik Bhatia", "edition_count": "3" },
    "doubt": null
  }
}
```

- `values`: field → value. Numbers become text; empty values are dropped. An array is joined
  with ", ", except at a field the list repeats: `brief` names those ("Repeats"), from the items
  already on the list or `--repeat`. There each value becomes its own tag, the way the list's
  items carry them, so give an array of values rather than joining them yourself.
- `at`: a point, for a list with a location field.
- `tags`: extra single-letter index tags (`i` + `k` for NIP-73 external ids, `t` topics).
- `fit`: your notes. Read by `fit` for the review; never put in an event.
- `leave`: why this thing won't be published ("listed by npub1…", "the material can't name
  it"). `fit` reports it as left out and builds nothing for it.

## What to tell the person

|                             | Count |
| --------------------------- | ----- |
| Records in the material     |       |
| Not of the list's kind      |       |
| Items ready: new            |       |
| Items ready: updating yours |       |
| Left out: listed by others  |       |
| Left out: other reasons     |       |
| To review                   |       |

Then the doubts, one line each; inferred values at required fields; and what the material had
no field for, most frequent first.
