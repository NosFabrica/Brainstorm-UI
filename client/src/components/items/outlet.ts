/** A news outlet as the News Outlets list describes one: the community concept's field names. */
import { fieldReader } from "@/components/items/listedFields";
import type { ConceptDefinition } from "@/lib/conceptResolution";
import { httpUrl } from "@/lib/dlistFields";

export const OUTLET_FIELDS = {
  name: "name",
  description: "description",
  website: "website",
  country: "country",
  language: "language",
  type: "type",
  knownAs: "known-as",
  image: "image",
} as const;

export interface NewsOutlet {
  name: string;
  description: string | null;
  website: string | null;
  country: string | null;
  language: string | null;
  type: string | null;
  knownAs: string | null;
  image: string | null;
}

/** The outlet the item names, read through the definition; null when it gives no name. */
export function outletOf(item: { tags: string[][] }, definition: ConceptDefinition): NewsOutlet | null {
  const read = fieldReader(item, definition);
  const name = read(OUTLET_FIELDS.name);
  if (!name) return null;
  return {
    name,
    description: read(OUTLET_FIELDS.description),
    website: httpUrl(read(OUTLET_FIELDS.website)),
    country: read(OUTLET_FIELDS.country),
    language: read(OUTLET_FIELDS.language),
    type: read(OUTLET_FIELDS.type),
    knownAs: read(OUTLET_FIELDS.knownAs),
    image: httpUrl(read(OUTLET_FIELDS.image)),
  };
}
