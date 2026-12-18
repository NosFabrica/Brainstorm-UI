/**
 * Where the reader is, for their paper's weather: the lookup and the shapes of the reference
 * app (Amethyst's `ObserverWeather`), so every app writes the same `place` into the schedule
 * (lib/frontPage/observerSchedule). Pure: the request itself is services/observerPlace.
 */

/** A place as the schedule keeps it. The coordinates are rounded when written, not here. */
export interface ObserverPlace {
  /** The city with its region and country, as the search named it. */
  name: string;
  latitude: number;
  longitude: number;
  /** °F (the US' units) rather than °C. */
  fahrenheit: boolean;
}

/** How many matches a search lists, as the reference app does. */
export const PLACE_MATCHES = 6;

/** The countries that read the temperature in °F (Amethyst's `FAHRENHEIT_COUNTRIES`). */
const FAHRENHEIT_COUNTRIES = new Set(["US", "LR", "MM", "BS", "BZ", "KY", "PW", "FM", "MH"]);

/**
 * A coordinate to 0.01° (about a kilometre: a forecast needs no more, and the schedule holds
 * no more), written without a trailing zero run or an exponent.
 */
export function coordinate(value: number): string {
  const hundredths = Math.round(value * 100);
  const sign = hundredths < 0 ? "-" : "";
  const abs = Math.abs(hundredths);
  const whole = Math.floor(abs / 100);
  const frac = abs % 100;
  if (frac === 0) return `${sign}${whole}`;
  if (frac % 10 === 0) return `${sign}${whole}.${frac / 10}`;
  return `${sign}${whole}.${String(frac).padStart(2, "0")}`;
}

/** Open-Meteo's place search for what the reader typed. */
export function placeSearchUrl(query: string): string {
  return `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(query.trim())}&count=8&language=en&format=json`;
}

const text = (value: unknown): string | null => (typeof value === "string" && value.trim() ? value.trim() : null);
const number = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) ? value : null);

/**
 * The places a search answered, each named with its region and country, °F where the country
 * reads it. A body that isn't the search's answer, or an answer with no matches, is none.
 */
export function parsePlaces(body: string): ObserverPlace[] {
  let root: unknown;
  try {
    root = JSON.parse(body);
  } catch {
    return [];
  }
  const results = (root as { results?: unknown } | null)?.results;
  if (!Array.isArray(results)) return [];
  return results.flatMap((result): ObserverPlace[] => {
    if (!result || typeof result !== "object") return [];
    const o = result as Record<string, unknown>;
    const name = text(o.name);
    const latitude = number(o.latitude);
    const longitude = number(o.longitude);
    if (name === null || latitude === null || longitude === null) return [];
    const region = text(o.admin1);
    const label = [name, region !== name ? region : null, text(o.country)].filter(Boolean).join(", ");
    const code = text(o.country_code)?.toUpperCase();
    return [{ name: label, latitude, longitude, fahrenheit: !!code && FAHRENHEIT_COUNTRIES.has(code) }];
  });
}
