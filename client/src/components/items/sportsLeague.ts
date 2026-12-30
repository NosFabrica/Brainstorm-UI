/** A competition as the Sports Leagues list describes one: the community concept's field names. */
import { fieldReader } from "@/components/items/listedFields";
import type { ConceptDefinition } from "@/lib/conceptResolution";
import { httpUrl } from "@/lib/dlistFields";

export const LEAGUE_FIELDS = {
  name: "name",
  description: "description",
  sport: "sport",
  country: "country",
  format: "format",
  knownAs: "known-as",
  image: "image",
  website: "website",
} as const;

/** The competition the item names, read through the definition; null when it gives no name. */
export function leagueOf(item: { tags: string[][] }, definition: ConceptDefinition) {
  const read = fieldReader(item, definition);
  const name = read(LEAGUE_FIELDS.name);
  if (!name) return null;
  return {
    name,
    description: read(LEAGUE_FIELDS.description),
    sport: read(LEAGUE_FIELDS.sport),
    country: read(LEAGUE_FIELDS.country),
    format: read(LEAGUE_FIELDS.format),
    knownAs: read(LEAGUE_FIELDS.knownAs),
    image: httpUrl(read(LEAGUE_FIELDS.image)),
    website: httpUrl(read(LEAGUE_FIELDS.website)),
  };
}
