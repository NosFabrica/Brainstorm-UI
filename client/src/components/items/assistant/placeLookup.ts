/**
 * What the assistant knows of Food and Drink Places: a place is the one the
 * map has (services/osm), so it is found there before it is drafted, written
 * as the map has it, and looked for on the list by the map's id and not its
 * name. Two places called the same are two places.
 *
 * The list's own items came from the map (seeded from BTC Map, © OpenStreetMap
 * contributors, ODbL). One drafted here says the same of itself.
 */
import { FIELDS } from "@/components/items/place";
import type { Resolved } from "@/lib/addAgent";
import { encodeGeohash } from "@/lib/geohash";
import type { ItemValues } from "@/lib/listItem";
import { loadItemsAt, searchListItems, type DictionaryItem } from "@/services/dictionary";
import { lookupPlace, searchPlaces, type OsmPlace } from "@/services/osm";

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

/** Enough of a place to tell it from its namesakes. */
const CHOICE = [FIELDS.name, FIELDS.category, FIELDS.address, FIELDS.locality, FIELDS.region, FIELDS.country, OSM_ID];

/**
 * Which place a draft means: the one its map id names, else the one the map finds for its name and
 * whatever was said of where it is. What the map says of the place stands over how it was typed;
 * what the person said that the map doesn't record (a description) stays.
 */
export async function resolvePlace(values: ItemValues): Promise<Resolved> {
  const said = (name: string) => values[name]?.trim() || null;
  const name = said(FIELDS.name);
  const id = said(OSM_ID);
  if (!id && !name) return { found: "none", why: "Say the place's name, and the town it's in." };

  const words = [name, said(FIELDS.address), said(FIELDS.locality), said(FIELDS.region), said(FIELDS.country)];
  const found = id ? await lookupPlace(id) : await searchPlaces(words.filter(Boolean).join(", "));
  if (!found)
    return {
      found: "none",
      why: "OpenStreetMap couldn't be reached just now, so the place can't be checked. Try again in a moment.",
    };
  if (!found.length) {
    const where = said(FIELDS.locality);
    return {
      found: "none",
      why: `OpenStreetMap has no food or drink place ${id ? `at ${id}` : `called ${name}${where ? ` in ${where}` : ""}`}. Its street or town may find it; a place the map doesn't have can be added to OpenStreetMap first.`,
    };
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
  if (!address) return [];
  const words = (values[FIELDS.name] ?? "").split(/\s+/).filter(Boolean);
  const [at, named] = await Promise.all([loadItemsAt(headers, [address]), searchListItems(headers, words)]);
  return [...at, ...named.filter((item) => !at.some((one) => one.id === item.id))];
}
