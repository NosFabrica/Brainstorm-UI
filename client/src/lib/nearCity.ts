/**
 * A map cell said as a reader would say it: the major city it is at or near.
 * Nostr names an area as a geohash (lib/geohash), which nobody reads; a
 * News tagging names the areas it affects that way. Answered from a list
 * held in the app (lib/majorCities), so nothing is asked of a server and it
 * reads the same offline. The precision is a city's, on purpose: the cells
 * people tag news with are a hundred kilometres and more across.
 */
import { decodeGeohash } from "@/lib/geohash";
import { MAJOR_CITIES } from "@/lib/majorCities";

/** How far from a cell's centre a city still names it, when none is inside. */
const REACH_KM = 120;
/**
 * The shortest cell a city can name. A three-character cell is about 150 km
 * across, a region; two characters are a country or more and one is a slice
 * of the globe, where a city inside says little of where.
 */
const CITY_SIZED = 3;
const EARTH_KM = 6371;
const rad = (deg: number) => (deg * Math.PI) / 180;

/** Great-circle distance, in kilometres. */
function distanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const a =
    Math.sin(rad(lat2 - lat1) / 2) ** 2 +
    Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lon2 - lon1) / 2) ** 2;
  return 2 * EARTH_KM * Math.asin(Math.sqrt(a));
}

/** Where a city stands in the list: lower is better known. -1 for a cell that names none. */
function cityIndexNear(geohash: string): number {
  const cell = decodeGeohash(geohash);
  if (!cell || geohash.trim().length < CITY_SIZED) return -1;
  // A city inside the cell names it, the best known first.
  const inside = MAJOR_CITIES.findIndex(
    ([, lat, lon]) => lat >= cell.south && lat <= cell.north && lon >= cell.west && lon <= cell.east,
  );
  if (inside >= 0) return inside;
  // A cell smaller than a city, or beside one: the nearest within reach.
  let nearest = -1;
  let best = REACH_KM;
  MAJOR_CITIES.forEach(([, lat, lon], i) => {
    const d = distanceKm(cell.lat, cell.lon, lat, lon);
    if (d <= best) {
      best = d;
      nearest = i;
    }
  });
  return nearest;
}

/** The major city a geohash cell is at or near; null when none is within reach, or it isn't a cell. */
export function cityNear(geohash: string): string | null {
  const i = cityIndexNear(geohash);
  return i >= 0 ? MAJOR_CITIES[i][0] : null;
}

/**
 * Several areas in a few words: "Near New York", "Near New York and
 * Philadelphia", "Near New York, London and 2 more areas". The two best-known
 * cities lead, each said once; the rest are counted, the areas no city names
 * among them. Null when no area is near a city the list knows.
 */
export function areasSaid(geohashes: string[]): string | null {
  const found = geohashes.map(cityIndexNear);
  const cities = [...new Set(found.filter((i) => i >= 0))].sort((a, b) => a - b).map((i) => MAJOR_CITIES[i][0]);
  if (!cities.length) return null;
  const unnamed = new Set(geohashes.filter((_, i) => found[i] < 0).map((g) => g.trim().toLowerCase())).size;
  const more = Math.max(cities.length - 2, 0) + unnamed;
  if (!more) return `Near ${cities.join(" and ")}`;
  return `Near ${cities.slice(0, 2).join(", ")} and ${more} more ${more === 1 ? "area" : "areas"}`;
}

/** A cell's size, said the way a reader picks one: by its geohash's length. */
export const AREA_SIZES = [
  { precision: 2, label: "Country" },
  { precision: 3, label: "Region" },
  { precision: 4, label: "City" },
  { precision: 5, label: "Neighbourhood" },
] as const;

/**
 * One area as a chip says it: the city that names it (`cityNear`), or for a
 * cell wider than a region the best-known city inside it; null where no city
 * in the list is near, never the geohash, which nobody reads. With its size
 * ("New York", "City"), and where it is in degrees, for a chip with no city.
 */
export function areaLabel(geohash: string): { name: string | null; size: string; where: string } {
  const h = geohash.trim().toLowerCase();
  const size = AREA_SIZES.find((s) => s.precision === h.length)?.label ?? "Area";
  const cell = decodeGeohash(h);
  const where = cell ? degrees(cell.lat, cell.lon) : "";
  const near = cityNear(h);
  if (near) return { name: near, size, where };
  const inside = cell
    ? MAJOR_CITIES.find(
        ([, lat, lon]) => lat >= cell.south && lat <= cell.north && lon >= cell.west && lon <= cell.east,
      )
    : undefined;
  return { name: inside ? `Around ${inside[0]}` : null, size, where };
}

/** A position as people write it: "35.2° N, 79.0° W". */
function degrees(lat: number, lon: number): string {
  return `${Math.abs(lat).toFixed(1)}° ${lat >= 0 ? "N" : "S"}, ${Math.abs(lon).toFixed(1)}° ${lon >= 0 ? "E" : "W"}`;
}

/** The cities whose names hold `typed`, those that start with it first, best known first within each. */
export function citiesMatching(typed: string, max = 6): (typeof MAJOR_CITIES)[number][] {
  const q = typed.trim().toLowerCase();
  if (!q) return [];
  const starts = MAJOR_CITIES.filter(([name]) => name.toLowerCase().startsWith(q));
  const within = MAJOR_CITIES.filter(([name]) => !name.toLowerCase().startsWith(q) && name.toLowerCase().includes(q));
  return [...starts, ...within].slice(0, max);
}
