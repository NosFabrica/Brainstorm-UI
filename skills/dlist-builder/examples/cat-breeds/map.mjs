// Wikidata's cat breeds (query.sparql's results) → one item per breed, as the items file wants.
//
//   curl -sS -G https://query.wikidata.org/sparql --data-urlencode "query@query.sparql" \
//     -H 'Accept: application/sparql-results+json' -H 'User-Agent: dlist-builder/1' > data/wikidata.json
//   node map.mjs data/wikidata.json > cat-breeds.items.jsonl
import { readFileSync } from "node:fs";

const rows = JSON.parse(readFileSync(process.argv[2], "utf8")).results.bindings;
const v = (r, k) => r[k]?.value ?? "";

for (const r of rows) {
  const q = v(r, "breed").split("/").pop();
  // Commons serves images over https too; ?width gives a thumbnail.
  const img = v(r, "image").replace(/^http:/, "https:");
  console.log(
    JSON.stringify({
      d: `wikidata-${q.toLowerCase()}`,
      values: {
        // A breed with no English label comes back labelled with its Q-id: that's no name.
        name: v(r, "breedLabel") === q ? "" : v(r, "breedLabel"),
        description: v(r, "breedDescription"),
        image: img ? `${img}?width=400` : "",
        origin: v(r, "origin"),
        wikipedia: v(r, "wiki"),
        wikidata: q,
      },
    }),
  );
}
