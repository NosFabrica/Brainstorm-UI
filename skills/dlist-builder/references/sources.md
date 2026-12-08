# Looking at sources

A source is reference, never the list's master. It has two uses:

- **Ideas, always.** Real records show what a thing of this kind usually has, what's always
  there and what's rare, and in what formats. The header is drawn from that, in our own
  names and shape.
- **Values, sometimes.** When items are filled in bulk (a breed list, a feed, a
  scoreboard), a mapping script copies values from the source into each item.

Nothing records the source: no field holding its record id, no source prefix in `d`, no
credit in the description, no `r` tag pointing at it. A field that points outward is fine
when a reader wants to go there (a feed's URL, a website), because it describes the thing.

## Where to look

1. **The person's own source.** If they named an API or pasted a URL, start there. Read its
   docs for: auth, rate limits, pagination, what it says about one thing, the licence.
2. **An official API that needs no key.** Many do (Open Library, MusicBrainz, the Met
   Museum, USGS, NASA's open APIs with `DEMO_KEY`, most government open-data portals). Check
   by fetching: a 401/403 means a key, as TheCatAPI now requires even for its breed list.
3. **An open dataset that covers the domain.** Wikidata covers almost any kind of thing (no
   key, CC0; query below); OpenStreetMap places; Open Library books; MusicBrainz music;
   TMDB films (free key).
4. **A feed**: RSS, Atom or JSON Feed. Look for `<link rel="alternate" type="application/rss+xml">`
   in a page's head, or `/feed`, `/rss`, `/atom.xml`, `/feed.json`.
5. **Scraping**, last, only where the site's terms and `robots.txt` allow it, slowly, with
   a User-Agent that names the tool.

For ideas alone, two or three sources side by side beat one: the fields they share are the
thing's; the fields only one has are usually that source's own bookkeeping.

If a source needs a key, the person gets it and keeps it: in an environment variable that
the mapping script reads, never in the list, the items, or a file you commit.

## Licences

Before filling items from a source, tell the person its licence. Data under CC0 or in the
public domain, and plain facts, can be copied. Data whose licence asks for credit or
share-alike (OpenStreetMap's ODbL, CC BY, most commercial APIs' terms) isn't copied in bulk
without the person's say-so, because the list carries no credit line. Use it for ideas, or
find another source for the values.

## Fetching

- Save raw responses under `dlists/<d>/data/` as fetched, one file per request, so the
  mapping can be rerun without fetching again.
- Send a User-Agent naming the tool (`dlist-builder/1 (<contact or repo>)`). Wikidata and
  MusicBrainz refuse requests without one.
- Respect rate limits: one request a second unless the docs say more. Page with the
  source's own cursor.
- Fetch a sample of at least five records first. Fetch the whole set only once the person
  has agreed the design.

## Wikidata

Everything that is an instance of a class (`wdt:P31`), with an image, a country of origin
and the English Wikipedia article:

```sh
Q='SELECT ?item ?itemLabel ?itemDescription (SAMPLE(?img) AS ?image)
  (GROUP_CONCAT(DISTINCT ?originLabel; separator=", ") AS ?origin) (SAMPLE(?article) AS ?wiki)
WHERE {
  ?item wdt:P31 wd:Q43577 .
  OPTIONAL { ?item wdt:P18 ?img }
  OPTIONAL { ?item wdt:P495 ?o . ?o rdfs:label ?originLabel FILTER(LANG(?originLabel)="en") }
  OPTIONAL { ?article schema:about ?item ; schema:isPartOf <https://en.wikipedia.org/> }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "en" }
} GROUP BY ?item ?itemLabel ?itemDescription'
curl -sS -G https://query.wikidata.org/sparql --data-urlencode "query=$Q" \
  -H 'Accept: application/sparql-results+json' -H 'User-Agent: dlist-builder/1' > data/wikidata.json
```

- Find the class: search `https://www.wikidata.org/w/api.php?action=wbsearchentities&search=cat%20breed&language=en&format=json&type=item`,
  then check a known member's `P31` (instance of).
- Useful properties: `P18` image, `P495` country of origin, `P571` inception, `P577`
  publication date, `P856` official website, `P625` coordinates, `P17` country.
- An item with no English label comes back labelled with its Q-id: treat that as no name.
- Images come as `http://commons.wikimedia.org/wiki/Special:FilePath/…`: make them `https:`
  and add `?width=400` for a thumbnail. They're Commons files under their own licences; an
  item points at one, it doesn't copy it.
- Wikidata often holds one thing twice. Items keyed by the thing (its name) rather than the
  Q-id fold those together, and `check` shows the second as a repeated `d`.
- Add `LIMIT 20` while sampling.

## Feeds

RSS and Atom are XML: parse with a library if the project has one, else a small regex over
`<item>`/`<entry>` is enough for a sample. Each entry has a `title`, a `link` (the entry's
own URL, which makes a good `d`), `pubDate`/`updated` (convert to ISO 8601), and a summary
to strip of HTML and trim to a sentence or two.

## What to tell the person

Not for the list, for them:

- which sources you looked at, and which fields they share;
- what makes two records the same thing, and how many records there are;
- for a bulk fill, the licence and whether it asks for credit.
