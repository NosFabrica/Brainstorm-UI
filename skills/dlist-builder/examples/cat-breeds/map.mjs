// Cat breeds as Wikidata lists them (query.sparql's results) → one item per breed, as the
// items file wants. Wikidata supplies values only: nothing in an item says it came from there.
//
//   curl -sS -G https://query.wikidata.org/sparql --data-urlencode "query@query.sparql" \
//     -H 'Accept: application/sparql-results+json' -H 'User-Agent: dlist-builder/1' > data/wikidata.json
//   node map.mjs data/wikidata.json > cat-breeds.items.jsonl
import { readFileSync } from "node:fs";

const rows = JSON.parse(readFileSync(process.argv[2], "utf8")).results.bindings;
const v = (r, k) => r[k]?.value ?? "";
// A breed is the same breed wherever it's described: its name is its d.
const slug = (s) =>
  s
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

for (const r of rows) {
  const q = v(r, "breed").split("/").pop();
  // A breed with no English label comes back labelled with its Q-id: that's no name.
  const name = v(r, "breedLabel") === q ? "" : v(r, "breedLabel");
  // Commons serves images over https too; ?width gives a thumbnail.
  const img = v(r, "image").replace(/^http:/, "https:");
  console.log(
    JSON.stringify({
      d: name ? slug(name) : undefined,
      values: {
        name,
        description: v(r, "breedDescription"),
        image: img ? `${img}?width=400` : "",
        origin: v(r, "origin"),
        wikipedia: v(r, "wiki"),
      },
    }),
  );
}
