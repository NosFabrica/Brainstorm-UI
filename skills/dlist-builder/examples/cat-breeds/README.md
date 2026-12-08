# Example: Cat Breeds from Wikidata

A list built end to end with this skill, from a source that needs no key.

- **One item** = one breed: Wikidata's instances of "cat breed" (Q43577), 142 on 2026-12-07,
  136 with an English name.
- **`d`** = `wikidata-<q-id>`, so a re-run replaces each breed in place.
- **Shows** the name, Wikidata's one-line description, a Commons photo, the Wikipedia
  article as the link, origin as a fact, and a link to the Wikidata item through a new URL
  template, "Wikidata item" (`https://www.wikidata.org/wiki/{id}`).

```sh
DLIST=../../scripts/dlist.mjs
nak req -k 9999 -k 39999 -t z=39998:2efaa715bbb46dd5be6b7da8d7700266d11674b913b8178addb5c2e63d987331:url-templates -l 500 wss://dcosl.brainstorm.world > templates.jsonl
mkdir -p data && curl -sS -G https://query.wikidata.org/sparql --data-urlencode "query@query.sparql" \
  -H 'Accept: application/sparql-results+json' -H 'User-Agent: dlist-builder/1' > data/wikidata.json
node map.mjs data/wikidata.json > cat-breeds.items.jsonl
node $DLIST check cat-breeds.list.json --items cat-breeds.items.jsonl --templates templates.jsonl
node $DLIST build cat-breeds.list.json --author <your npub> --out build --items cat-breeds.items.jsonl --templates templates.jsonl --concept
```

The first `build` stops to have the new template published; the second, with
`--signed-templates build/templates.signed.jsonl`, writes the header and the items.

A "cat breeds" concept already exists on the tag hub (`39998:8e901369…:cat-breed`, a
Tapestry concept with no fields and no items). Making this a version of it instead of a new
list: rename `d` to `cat-breed` and build with
`--version-of 39998:8e901369d45081cf05fe17ba802441dd731f73e000149c333daf4880a58e5fb1:cat-breed --headers headers.jsonl`.

`cat-breeds.items.sample.jsonl` is the first lines of the mapped file, for a look without fetching.
