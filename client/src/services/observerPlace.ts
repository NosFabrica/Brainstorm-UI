import { parsePlaces, placeSearchUrl, type ObserverPlace } from "@/lib/frontPage/place";
import { forecastUrl, parseForecast, type Forecast } from "@/lib/frontPage/weather";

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

/** How long a print waits for its weather before it goes on without. */
const FORECAST_WAIT_MS = 8000;

/**
 * Open-Meteo's forecast for `place`, for a paper about to print (lib/frontPage/weather). The
 * place's point to 0.01° and its units go from this browser to Open-Meteo, keyless and with
 * nothing else of the reader's. Null when the service doesn't answer in time or answers
 * something else: a paper prints without its weather rather than not at all.
 */
export async function fetchForecast(place: ObserverPlace, signal?: AbortSignal): Promise<Forecast | null> {
  const controller = new AbortController();
  const stop = () => controller.abort();
  const timer = setTimeout(stop, FORECAST_WAIT_MS);
  signal?.addEventListener("abort", stop, { once: true });
  try {
    if (signal?.aborted) return null;
    const response = await fetch(forecastUrl(place), {
      signal: controller.signal,
      credentials: "omit",
      referrerPolicy: "no-referrer",
    });
    return response.ok ? parseForecast(await response.text(), place) : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", stop);
  }
}
