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
  (a photo plus its caption on the next page). Join them into one line.
- Leave out what isn't a thing of this kind: adverts, page furniture, a passing mention that
  says nothing about it, a thing of another kind.
- The same thing twice in the material is one line.

## Fit: each field

For each declared field, in the header's order, decide its value and how you got it:

| How         | When                       | Example                                                                                    |
| ----------- | -------------------------- | ------------------------------------------------------------------------------------------ |
| `copied`    | the material says it       | the caption reads "Curta Type II"                                                          |
| `converted` | it says it in another form | "March 1972" → `1972-03`; "$125" → `125` under "Price (USD)"; a list joined into one value |
| `inferred`  | it shows it without saying | an LCD in the photo → mechanism "Electronic"                                               |
| (left out)  | it doesn't say or show it  |                                                                                            |

- **Only the header's fields.** An item with any other field is blocked. Anything the material
  has that no field takes goes in `left`, by a plain name, so the person can see what the
  header is missing.
- **Only the material.** Not what you know about the thing from elsewhere, however sure.
  Infer from what's there, say from what in a `note`, and don't infer a required field unless
  the material leaves no doubt.
- **The field's rules.** `brief` gives each field's label (what it means: read it, it's the
  header's own word) and rule: http(s) URLs for links and images, ISO 8601 dates, numbers bare
  with the unit the label names, `yes`/`no`. A place goes in `"at": {"lat": …, "lon": …}`, and
  the helper writes its geohash.
- **Point, don't carry.** A link to an image, not the image; a short description in plain
  words, not a page of copied text.
- **Doubt.** Anything you're unsure of (a name cut off by the page edge, two prices, a
  blurred digit) goes in `"doubt"`, in a sentence. It puts the item at the top of the review.

## The `d`: which item is it?

An item's `d` is its address in the list; publishing at the same `d` replaces the item.

1. **It's already on the list as yours** (the signer's): use that item's `d`. `fit` marks it
   "updating yours", and warns about any value the old item had that the new line lacks.
   Carry those over unless the material says they've changed.
2. **It's already there, someone else's**: `fit` says "listed by others". The person can
   vouch for theirs in Brainstorm or keep their own; ask.
3. **It's new**: follow the pattern of the `d`s already there (`brief` shows some). With none
   to follow, make it from what makes the thing itself: its name in lowercase with hyphens
   (`hp-12c`), its own URL, or a date and the parties (`2026-12-07-lal-at-bos`). Never a
   source's record id.

`fit` matches by Brainstorm's rule (the same value in the list's identifying field, whatever
its capitals). Use judgment past that: "TI-30" and "Texas Instruments TI-30 Galaxy" may be the
same calculator, and two places called "Joe's" may not be the same place.

## The items file

JSON Lines, one thing per line:

```json
{
  "d": "hp-12c",
  "values": { "name": "HP-12C", "mechanism": "Electronic", "typical-use": "Finance" },
  "at": { "lat": 40.7128, "lon": -74.006 },
  "tags": [["t", "finance"]],
  "fit": {
    "from": "api record 7",
    "fields": {
      "name": "copied",
      "mechanism": { "how": "inferred", "note": "RPN keys, LCD" },
      "typical-use": "copied"
    },
    "left": { "price": "$69", "battery": "CR2032" },
    "doubt": null
  }
}
```

- `values`: field → value. Numbers become text; an array is joined with ", "; empty values are
  dropped.
- `at`: a point, for a list with a location field.
- `tags`: extra single-letter index tags (`i` + `k` for NIP-73 external ids, `t` topics).
- `fit`: your notes. Read by `fit` for the review; never put in an event.

## What to tell the person

|                              | Count |
| ---------------------------- | ----- |
| Things found in the material |       |
| Items ready: new             |       |
| Items ready: updating yours  |       |
| Left out (with reasons)      |       |
| To review                    |       |

Then the doubts, one line each; inferred values at required fields; and what the material had
no field for, most frequent first.
