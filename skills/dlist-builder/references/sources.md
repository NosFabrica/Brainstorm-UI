# Finding and sampling a source

## Where to look, in order

1. **The person's own source.** If they named an API or pasted a URL, start there. Read its
   docs for: auth, rate limits, pagination, the id field, the licence.
2. **An official API that needs no key.** Many do (Open Library, MusicBrainz, the Met
   Museum, USGS, NASA's open APIs with `DEMO_KEY`, most government open-data portals). Check
   by fetching: a 401/403 means a key, as TheCatAPI now requires even for its breed list.
3. **An open dataset that covers the domain.**
   - **Wikidata** covers almost any kind of thing (breeds, species, films, people, sports
     teams, elements, buildings). No key; CC0. Use its SPARQL endpoint (below).
   - **OpenStreetMap** for places (Overpass API; ODbL, attribution required).
   - **Open Library** for books, **MusicBrainz** for music, **TMDB** for films (key needed,
     free), **Podcast Index** for podcasts (key needed, free).
4. **A feed**: RSS, Atom or JSON Feed. Look for `<link rel="alternate" type="application/rss+xml">`
   in a page's head, or `/feed`, `/rss`, `/atom.xml`, `/feed.json`.
5. **Scraping**, last, only where the site's terms and `robots.txt` allow it, slowly, with
   a User-Agent that names the tool.

If a source needs a key, the person gets it and keeps it: in an environment variable that
the mapping script reads, never in the list, the items, or a file you commit.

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
  and add `?width=400` for a thumbnail.
- Add `LIMIT 20` while sampling.

## Feeds

RSS and Atom are XML: parse with a library if the project has one, else a small regex over
`<item>`/`<entry>` is enough for a sample. Take each entry's `guid`/`id` (for `d`), `title`,
`link`, `pubDate`/`updated` (convert to ISO 8601), and its summary stripped of HTML and
trimmed to a sentence or two.

## Recording what you found

Write down, for the person and for the list's description:

- the source and the endpoint used;
- the licence and any attribution it asks for;
- the id field, and how many records there are;
- which fields are always, usually, and rarely present in the sample.
