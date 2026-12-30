/** A team as the Sports Teams list describes one: the community concept's field names. */
import { fieldReader } from "@/components/items/listedFields";
import type { ConceptDefinition } from "@/lib/conceptResolution";
import { httpUrl } from "@/lib/dlistFields";

export const TEAM_FIELDS = {
  name: "name",
  description: "description",
  sport: "sport",
  league: "league",
  country: "country",
  city: "city",
  venue: "venue",
  commonName: "common-name",
  knownAs: "known-as",
  image: "image",
  website: "website",
  spot: "g",
} as const;

/** The team the item names, read through the definition; null when it gives no name. */
export function teamOf(item: { tags: string[][] }, definition: ConceptDefinition) {
  const read = fieldReader(item, definition);
  const name = read(TEAM_FIELDS.name);
  if (!name) return null;
  return {
    name,
    description: read(TEAM_FIELDS.description),
    sport: read(TEAM_FIELDS.sport),
    /** Its league's item on Sports Leagues, by address. */
    league: read(TEAM_FIELDS.league),
    country: read(TEAM_FIELDS.country),
    city: read(TEAM_FIELDS.city),
    venue: read(TEAM_FIELDS.venue),
    commonName: read(TEAM_FIELDS.commonName),
    knownAs: read(TEAM_FIELDS.knownAs),
    image: httpUrl(read(TEAM_FIELDS.image)),
    website: httpUrl(read(TEAM_FIELDS.website)),
  };
}
