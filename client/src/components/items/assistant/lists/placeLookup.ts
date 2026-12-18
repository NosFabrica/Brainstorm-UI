/**
 * What the assistant knows of Food and Drink Places: a place is the one the
 * map has (services/osm), so it is found there before it is drafted, written
 * as the map has it, and looked for on the list by the map's id and not its
 * name. Two places called the same are two places.
 *
 * The list's own items came from the map (seeded from BTC Map, © OpenStreetMap
 * contributors, ODbL). One drafted here says the same of itself.
 *
 * A place the map doesn't have can still be drafted, from what the person knows
 * of it: its name, what kind of place it is, its street address and town. The
 * map is asked where that address is, for the pin. Such an item claims no map
 * id and none of the map's licence, and says where it came from.
 */
import { FIELDS } from "@/components/items/place";
import type { Resolved } from "@/lib/assistant";
import { encodeGeohash } from "@/lib/geohash";
import type { ItemValues } from "@/lib/listItem";
import { loadItemsAt, searchListItems, type DictionaryItem } from "@/services/dictionary";
import { isFoodOrDrink, locateAddress, lookupPlace, searchPlaces, type OsmPlace } from "@/services/osm";

/** The map's id for the place: the field two items are the same place by. */
export const OSM_ID = "osm-id";
/** Where the place is, as a geohash: the list's `location`. */
const CELL = "g";
/** A spot, then the wider cells a map asks by: the lengths the list's own items carry. */
const CELLS = [9, 6, 5, 4];

/** The place as the list writes one: a value per field the map had something for. */
function placeValues(place: OsmPlace): ItemValues {
  const written: Record<string, string | null> = {
    [FIELDS.name]: place.name,
    [FIELDS.category]: place.category,
    [FIELDS.address]: place.address,
    [FIELDS.locality]: place.locality,
    [FIELDS.cuisine]: place.cuisine,
    [OSM_ID]: place.osmId,
    [CELL]: encodeGeohash(Number(place.lat), Number(place.lon), CELLS[0]),
    [FIELDS.country]: place.country,
    [FIELDS.region]: place.region,
    [FIELDS.postalCode]: place.postalCode,
    [FIELDS.lat]: place.lat,
    [FIELDS.lon]: place.lon,
    [FIELDS.website]: place.website,
    [FIELDS.image]: place.image,
    [FIELDS.phone]: place.phone,
    [FIELDS.hours]: place.hours,
    [FIELDS.bitcoin]: place.bitcoin,
    [FIELDS.source]: "openstreetmap",
    [FIELDS.license]: "ODbL-1.0",
  };
  return Object.fromEntries(Object.entries(written).filter((entry): entry is [string, string] => !!entry[1]));
}

/** A link to a place's own page on OpenStreetMap. */
const ON_THE_MAP = /openstreetmap\.org\/(node|way|relation)\/(\d+)/i;

/** Enough of a place to tell it from its namesakes. */
const CHOICE = [FIELDS.name, FIELDS.category, FIELDS.address, FIELDS.locality, FIELDS.region, FIELDS.country, OSM_ID];

/**
 * Which place a draft means: the one its map id names, else the one the map finds for its name and
 * whatever was said of where it is. What the map says of the place stands over how it was typed;
 * what the person said that the map doesn't record (a description) stays.
 */
export async function resolvePlace(given: ItemValues): Promise<Resolved> {
  // A link to the place on the map, in whichever field it came, says which place as the map's id
  // does, and is no part of what is written of it.
  const page = Object.values(given)
    .map((value) => value?.match(ON_THE_MAP))
    .find(Boolean);
  const values = page
    ? Object.fromEntries(Object.entries(given).filter(([, value]) => !ON_THE_MAP.test(value)))
    : given;
  const said = (name: string) => values[name]?.trim() || null;
  const name = said(FIELDS.name);
  const id = said(OSM_ID) ?? (page ? `${page[1].toLowerCase()}:${page[2]}` : null);
  if (!id && !name) return { found: "none", why: "Say the place's name, and the town it's in." };

  const words = [name, said(FIELDS.address), said(FIELDS.locality), said(FIELDS.region), said(FIELDS.country)];
  const found = id ? await lookupPlace(id) : await searchPlaces(words.filter(Boolean).join(", "));
  if (!found)
    return {
      found: "none",
      why: "OpenStreetMap couldn't be reached just now, so the place can't be checked. Try again in a moment.",
    };
  if (!found.length) {
    if (id)
      return {
        found: "none",
        why: `OpenStreetMap has no food or drink place at ${id}. Its name and town may find it.`,
      };
    return unmapped(values);
  }
  if (found.length > 1)
    return {
      found: "several",
      choices: found.map((place) => {
        const all = placeValues(place);
        return Object.fromEntries(CHOICE.flatMap((field) => (all[field] ? [[field, all[field]]] : [])));
      }),
    };
  return { found: "one", values: { ...values, ...placeValues(found[0]) } };
}

/**
 * Where a place's item sits: the map's id for it, as the list's own items are addressed
 * ("osm-node-10011069455"). Everyone who adds the place puts it there, so asking the list for that
 * address finds it whoever added it.
 */
export function placeAddress(values: ItemValues): string | null {
  const id = values[OSM_ID]?.trim();
  return id && /^(node|way|relation):\d+$/.test(id) ? `osm-${id.replace(":", "-")}` : null;
}

/**
 * What a place's card draws (components/items/PlaceDraft), with what only says where the record
 * came from: the map's id, the source and the licence, which the lookup writes and no one types.
 */
export const PLACE_DRAWN: readonly string[] = [
  FIELDS.name,
  FIELDS.category,
  FIELDS.cuisine,
  FIELDS.description,
  FIELDS.address,
  FIELDS.locality,
  FIELDS.region,
  FIELDS.postalCode,
  FIELDS.country,
  FIELDS.lat,
  FIELDS.lon,
  CELL,
  FIELDS.website,
  FIELDS.phone,
  FIELDS.hours,
  FIELDS.bitcoin,
  FIELDS.image,
  OSM_ID,
  FIELDS.source,
  FIELDS.license,
];

/**
 * A place the map doesn't have, drafted from what the person knows of it. Needs enough to stand
 * as a place: a name, a kind the list is for, a street address and town. The pin is where the map
 * puts that address: at the door when it knows the number, on the street when it doesn't.
 */
async function unmapped(values: ItemValues): Promise<Resolved> {
  const said = (name: string) => values[name]?.trim() || null;
  const name = said(FIELDS.name);
  const town = said(FIELDS.locality);
  const street = said(FIELDS.address);
  const noSuch = `OpenStreetMap has no food or drink place called ${name}${town ? ` in ${town}` : ""}.`;
  if (!street || !town)
    return {
      found: "none",
      why: `${noSuch} A place the map doesn't have can still be drafted from what the person knows of it: ask for its street address and town, then draft it again with those and what kind of place it is.`,
    };
  const category = said(FIELDS.category)?.toLowerCase().replace(/\s+/g, "_") ?? null;
  if (!category || !isFoodOrDrink(category))
    return {
      found: "none",
      why: `${noSuch} To draft it from what the person knows, say what kind of food or drink place it is, in OpenStreetMap's word: restaurant, cafe, bar, pub, fast_food, bakery, ice_cream and the like.`,
    };

  const postal = [said(FIELDS.region), said(FIELDS.postalCode)].filter(Boolean).join(" ");
  const spots = await locateAddress([street, town, postal, said(FIELDS.country)].filter(Boolean).join(", "));
  if (!spots)
    return {
      found: "none",
      why: "OpenStreetMap couldn't be reached just now, so the address can't be placed. Try again in a moment.",
    };
  const [spot] = spots;
  if (!spot)
    return {
      found: "none",
      why: `${noSuch} The map couldn't place the address ${street}, ${town} either: the street or the town may be written another way.`,
    };

  // What the person said stands; what they didn't say of where it is, the map fills.
  const filled: Record<string, string | null> = {
    [FIELDS.region]: spot.region,
    [FIELDS.postalCode]: spot.postalCode,
    [FIELDS.country]: spot.country,
  };
  const { [OSM_ID]: _noMapId, [FIELDS.license]: _noLicence, ...told } = values;
  return {
    found: "one",
    values: {
      ...Object.fromEntries(Object.entries(filled).filter((entry): entry is [string, string] => !!entry[1])),
      ...told,
      [FIELDS.category]: category,
      [FIELDS.lat]: spot.lat,
      [FIELDS.lon]: spot.lon,
      [CELL]: encodeGeohash(Number(spot.lat), Number(spot.lon), CELLS[0]),
      [FIELDS.source]: said(FIELDS.website) ? "website" : "person",
    },
    // The card says it isn't the map's record. What it can't say is how sure the pin is.
    ...(!spot.exact && {
      note: "Its pin is on the street, not at the door: the map knows the street and not this number.",
    }),
  };
}

const hostOf = (url: string | null | undefined): string | null => {
  try {
    return url ? new URL(url.trim()).host.replace(/^www\./, "").toLowerCase() : null;
  } catch {
    return null;
  }
};
/**
 * What tells two places of one name apart while the map has an id for neither: the town each is
 * in. Two drafts of "Joe's" are two places when one is in Austin and one in Dallas, and one place,
 * said again, when both are in Austin.
 */
export const placeApart = (values: ItemValues): string | null => values[FIELDS.locality]?.trim() || null;

/**
 * Whether a draft is an earlier draft of the place put right: the same name at the same street
 * address, neither on the map. The town it was first said to be in may have been the wrong one,
 * and the same door is the same place.
 */
export function placeCorrects(was: ItemValues, now: ItemValues): boolean {
  const said = (values: ItemValues, field: string) => values[field]?.trim().toLowerCase() || null;
  if (was[OSM_ID]?.trim() || now[OSM_ID]?.trim()) return false;
  const [name, street] = [said(now, FIELDS.name), said(now, FIELDS.address)];
  return !!name && !!street && said(was, FIELDS.name) === name && said(was, FIELDS.address) === street;
}

/** How big "where it stands" is: a geohash cell of this length is about a kilometre across. */
const NEAR = 6;

/**
 * Whether an item of the list is the place a draft means. By the map's id when both have one.
 * A place without one is the same place as one that stands where it does and has its website or
 * its name: a chain's branches share a website and a name, so neither says it alone.
 */
export function samePlace(values: ItemValues, item: { tags: string[][] }): boolean {
  const theirs = (name: string) => item.tags.find((t) => t[0] === name)?.[1]?.trim() || null;
  const [id, theirId] = [values[OSM_ID]?.trim() || null, theirs(OSM_ID)];
  if (id && theirId) return id.toLowerCase() === theirId.toLowerCase();

  const cell = values[CELL]?.trim().slice(0, NEAR);
  if (!cell || cell.length < NEAR || !item.tags.some((t) => t[0] === CELL && t[1]?.startsWith(cell))) return false;
  const [site, theirSite] = [hostOf(values[FIELDS.website]), hostOf(theirs(FIELDS.website))];
  if (site && theirSite && site === theirSite) return true;
  const called = (name: string | null | undefined) => name?.trim().toLowerCase() || null;
  return !!called(values[FIELDS.name]) && called(values[FIELDS.name]) === called(theirs(FIELDS.name));
}

/** A place among its namesakes, said the way someone would point at it: its name, its street, its town. */
export function placeChoice(values: ItemValues): string {
  return [values[FIELDS.name], values[FIELDS.address], values[FIELDS.locality]]
    .map((part) => part?.trim())
    .filter(Boolean)
    .join(" · ");
}

/** What a person changes by hand on a place's draft, and what is said of the rest. */
export function placeEditing(values: ItemValues): { fields: readonly string[]; note: string } {
  const theirs = [FIELDS.description, FIELDS.website, FIELDS.phone, FIELDS.hours, FIELDS.image];
  return values[OSM_ID]?.trim()
    ? {
        // What a person knows of a place that the map may not. Its name, kind, address and spot are the map's.
        fields: theirs,
        note: "Its name, what it is and where it is are OpenStreetMap's. If one is wrong, it is put right there.",
      }
    : {
        // Everything but where it is: the pin was put by its address, and a new address is a new pin.
        fields: [FIELDS.name, FIELDS.category, FIELDS.cuisine, ...theirs],
        note: "Where it is came from its address. To move it, tell me its address again.",
      };
}

/** The wider cells of where a place is, beside its spot: a map asking by area finds it by them. */
export function placeCells(values: ItemValues): string[][] {
  const spot = values[CELL]?.trim();
  return spot ? CELLS.slice(1).flatMap((length) => (spot.length > length ? [[CELL, spot.slice(0, length)]] : [])) : [];
}

/**
 * The list's items that may be this place. The list is thousands long, so it is asked, not read:
 * for the address a place's items sit at (the map's id), and for the place's name, which finds one
 * somebody added elsewhere at an address of their own.
 */
export async function findPlace(headers: string[], values: ItemValues): Promise<DictionaryItem[]> {
  const address = placeAddress(values);
  const words = (values[FIELDS.name] ?? "").split(/\s+/).filter(Boolean);
  const [at, named] = await Promise.all([
    // eslint-disable-next-line no-restricted-syntax -- relay probe: is it on the list now, asked before a draft the person signs
    address ? loadItemsAt(headers, [address]) : Promise.resolve([]),
    // eslint-disable-next-line no-restricted-syntax -- relay probe: is it on the list now, asked before a draft the person signs
    searchListItems(headers, words),
  ]);
  return [...at, ...named.filter((item) => !at.some((one) => one.id === item.id))];
}
