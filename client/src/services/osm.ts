/**
 * Food and drink places as OpenStreetMap records them: which place someone
 * means, and what the map says of it. For drafting an item of the Food and
 * Drink Places list, whose items are OpenStreetMap's own records.
 *
 * Asked of our own origin — `GET /osm/search` and `/osm/lookup`, which nginx
 * proxies to OpenStreetMap's search (Nominatim) and caches — never of
 * OpenStreetMap from the person's browser: the lookup rule services/github
 * follows. Every request leaves from the one address, and the search asks for
 * no more than one a second from an application, so the proxy holds the whole
 * app to that. In development Vite proxies the same paths.
 *
 * It is asked once for a thing someone said, never as they type.
 */

export interface OsmPlace {
  /** The map's own id, as the list writes it: "node:10011069455". */
  osmId: string;
  name: string;
  /** The kind of place, as the map's amenity or shop value: restaurant, cafe, bakery. */
  category: string;
  /** Street address, one line. */
  address: string | null;
  locality: string | null;
  region: string | null;
  postalCode: string | null;
  /** ISO 3166-1, two capitals. */
  country: string | null;
  lat: string;
  lon: string;
  /** The first cuisine the map lists. */
  cuisine: string | null;
  website: string | null;
  phone: string | null;
  /** Opening hours, in the map's syntax. */
  hours: string | null;
  /** How bitcoin is taken, where the map says: lightning, onchain, both, or yes. */
  bitcoin: string | null;
  /** A picture of the place, where the map links one that is a picture. */
  image: string | null;
}

const TIMEOUT_MS = 8000;
/** A search's answers are for choosing among: a handful, not a page. */
const LIMIT = 8;

/** What the list calls a food or drink place, by the map's own keys. */
const KINDS: Record<string, ReadonlySet<string>> = {
  amenity: new Set(["restaurant", "cafe", "bar", "pub", "fast_food", "food_court", "ice_cream", "biergarten"]),
  shop: new Set([
    "bakery",
    "butcher",
    "cheese",
    "chocolate",
    "coffee",
    "confectionery",
    "convenience",
    "deli",
    "dairy",
    "farm",
    "greengrocer",
    "health_food",
    "pasta",
    "pastry",
    "seafood",
    "spices",
    "tea",
    "wine",
    "alcohol",
    "beverages",
    "supermarket",
  ]),
  craft: new Set(["brewery", "winery", "distillery"]),
};

/** Whether a kind of place, in the map's words (an amenity, shop or craft value), is one the list is for. */
export function isFoodOrDrink(category: string): boolean {
  const kind = category.trim().toLowerCase();
  return !!kind && Object.values(KINDS).some((kinds) => kinds.has(kind));
}

const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
/** "-24.1724920" → "-24.172492": the number, without the zeros the search pads it with. */
const degrees = (v: unknown): string | null => {
  const n = Number(str(v) ?? NaN);
  return Number.isFinite(n) ? String(n) : null;
};
const web = (v: unknown): string | null => {
  const s = str(v);
  return s && /^https?:\/\//i.test(s) ? s : null;
};

/**
 * The map's `image` when it is a picture's own address. It is as often a page about one (a
 * Wikimedia Commons file page), which draws as nothing.
 */
const picture = (v: unknown): string | null => {
  const url = web(v);
  if (!url) return null;
  try {
    const { hostname, pathname } = new URL(url);
    return /\.(jpe?g|png|webp|gif|avif)$/i.test(pathname) && !/(^|\.)wikimedia\.org$/.test(hostname) ? url : null;
  } catch {
    return null;
  }
};

function bitcoinOf(tags: Record<string, unknown>): string | null {
  const yes = (key: string) => str(tags[key]) === "yes";
  const lightning = yes("payment:lightning");
  const onchain = yes("payment:onchain");
  if (lightning && onchain) return "both";
  if (lightning) return "lightning";
  if (onchain) return "onchain";
  return yes("currency:XBT") || yes("payment:bitcoin") ? "yes" : null;
}

function placeOf(r: Record<string, unknown>): OsmPlace | null {
  const type = str(r.osm_type);
  const id = typeof r.osm_id === "number" ? String(r.osm_id) : str(r.osm_id);
  const name = str(r.name);
  const category = str(r.type);
  const lat = degrees(r.lat);
  const lon = degrees(r.lon);
  if (!type || !id || !name || !category || !lat || !lon) return null;
  if (!KINDS[str(r.category) ?? ""]?.has(category)) return null;
  const address = (r.address ?? {}) as Record<string, unknown>;
  const tags = (r.extratags ?? {}) as Record<string, unknown>;
  const street = [str(address.house_number), str(address.road)].filter(Boolean).join(" ");
  return {
    osmId: `${type}:${id}`,
    name,
    category,
    address: street || null,
    locality:
      str(address.city) ??
      str(address.town) ??
      str(address.village) ??
      str(address.municipality) ??
      str(address.hamlet),
    region: str(address.state),
    postalCode: str(address.postcode),
    country: str(address.country_code)?.toUpperCase() ?? null,
    lat,
    lon,
    cuisine: str(tags.cuisine)?.split(";")[0].trim() || null,
    website: web(tags.website) ?? web(tags["contact:website"]),
    phone: str(tags.phone) ?? str(tags["contact:phone"]),
    hours: str(tags.opening_hours),
    bitcoin: bitcoinOf(tags),
    image: picture(tags.image),
  };
}

/** The map's answer to a question, each result read by `read`; null when it couldn't be asked. */
async function ask<T>(
  path: string,
  params: Record<string, string>,
  read: (result: Record<string, unknown>) => T | null,
): Promise<T[] | null> {
  const query = new URLSearchParams({ ...params, format: "jsonv2", addressdetails: "1", extratags: "1" });
  try {
    const res = await fetch(`${path}?${query}`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!res.ok) return null;
    const body = (await res.json()) as unknown;
    if (!Array.isArray(body)) return null;
    return body.flatMap((r) => read(r as Record<string, unknown>) ?? []);
  } catch {
    return null;
  }
}

/**
 * The food and drink places the map has for these words ("Coque, San Salvador de Jujuy"), best
 * match first. Empty when it has none; null when it couldn't be asked, which is not the same.
 */
export async function searchPlaces(words: string): Promise<OsmPlace[] | null> {
  const q = words.trim();
  if (!q) return [];
  return ask("/osm/search", { q, limit: String(LIMIT) }, placeOf);
}

/** The place a map id names ("node:10011069455"): one, or none when it isn't a food or drink place the map has. */
export async function lookupPlace(osmId: string): Promise<OsmPlace[] | null> {
  const [, type, id] = /^(node|way|relation):(\d+)$/.exec(osmId.trim()) ?? [];
  if (!type) return [];
  return ask("/osm/lookup", { osm_ids: `${type[0].toUpperCase()}${id}` }, placeOf);
}

/** Where a street address is, for a place the map doesn't have as a place. */
export interface OsmSpot {
  lat: string;
  lon: string;
  /** The map knows the address to the door. False when it knew only the street, or the town: the spot is near, not there. */
  exact: boolean;
  locality: string | null;
  region: string | null;
  postalCode: string | null;
  /** ISO 3166-1, two capitals. */
  country: string | null;
}

function spotOf(r: Record<string, unknown>): OsmSpot | null {
  const lat = degrees(r.lat);
  const lon = degrees(r.lon);
  if (!lat || !lon) return null;
  const address = (r.address ?? {}) as Record<string, unknown>;
  return {
    lat,
    lon,
    exact: !!str(address.house_number),
    locality:
      str(address.city) ??
      str(address.town) ??
      str(address.village) ??
      str(address.municipality) ??
      str(address.hamlet),
    region: str(address.state),
    postalCode: str(address.postcode),
    country: str(address.country_code)?.toUpperCase() ?? null,
  };
}

/**
 * A suite, unit or "#160": the map files an address by its street number, and the rest loses it the
 * match. The word stands alone and is followed by a number, or a letter with or without one ("B",
 * "A100"), so a name that only starts like one ("Steiner St", "United States") or is written like
 * one ("Ste Genevieve") is kept.
 */
const UNIT = /\s*(?:#\s*\w+|\b(?:suite|ste|unit|apt|apartment)\b\.?\s*#?\s*(?:\d\w*|[a-z]\d*\b))/gi;

/**
 * Where a street address is ("13492 Research Blvd, Austin, Texas"): the map's best answer, alone,
 * or none. Null when it couldn't be asked.
 */
export async function locateAddress(words: string): Promise<OsmSpot[] | null> {
  const q = words
    .replace(UNIT, "")
    .replace(/\.(?=\s|,|$)/g, "")
    .replace(/\s+,/g, ",")
    .replace(/\s+/g, " ")
    .trim();
  if (!q) return [];
  const found = await ask("/osm/search", { q, limit: "1" }, spotOf);
  return found && found.slice(0, 1);
}
