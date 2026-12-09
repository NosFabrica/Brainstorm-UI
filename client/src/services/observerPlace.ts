import { parsePlaces, placeSearchUrl, type ObserverPlace } from "@/lib/frontPage/place";

/**
 * Open-Meteo's matches for a city the reader typed, as the reference app asks for them
 * (lib/frontPage/place). The typed text goes from this browser to Open-Meteo, keyless and
 * with nothing else of the reader's; the Where field says so before it is sent. Throws when
 * the service doesn't answer, which is not the same as no matches.
 */
export async function searchPlaces(query: string, signal?: AbortSignal): Promise<ObserverPlace[]> {
  const response = await fetch(placeSearchUrl(query), {
    signal,
    credentials: "omit",
    referrerPolicy: "no-referrer",
  });
  if (!response.ok) throw new Error(`Place search answered ${response.status}`);
  return parsePlaces(await response.text());
}
