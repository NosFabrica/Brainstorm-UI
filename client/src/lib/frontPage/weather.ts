/**
 * The forecast for where the reader is (the schedule's `place`, ./place): the request, the
 * shape of the answer, and the strip a paper printed here carries under its nameplate. As
 * the reference skill asks it of Open-Meteo (the-nostr-observer's `scripts/wires.mjs`), so
 * the figures are the service's own in the place's own units. Pure: the request itself is
 * services/observerPlace.
 *
 * The strip is set by the app, not written by the model: the figures on the page are the
 * ones the service gave, it is always in the same place, and it is always marked as the
 * reader's own (./personal), so a copy they publish can leave where they are out.
 */
import { coordinate, type ObserverPlace } from "./place";
import { PERSONAL_ATTR } from "./readerSettings";

export interface ForecastDay {
  /** The day in the place's own calendar, `YYYY-MM-DD`. */
  date: string;
  high: number | null;
  low: number | null;
  /** The chance of rain, in percent. */
  rain: number | null;
  /** The sky in a word or two. */
  words: string;
}

export interface Forecast {
  /** The place as the schedule names it. */
  place: string;
  unit: "°C" | "°F";
  now: { temp: number | null; words: string };
  today: ForecastDay;
  /** The three days after. */
  ahead: ForecastDay[];
}

/** WMO weather interpretation codes, as Open-Meteo documents them. */
const SKY: Record<number, string> = {
  0: "Clear sky",
  1: "Mainly clear",
  2: "Partly cloudy",
  3: "Overcast",
  45: "Fog",
  48: "Freezing fog",
  51: "Light drizzle",
  53: "Drizzle",
  55: "Heavy drizzle",
  56: "Freezing drizzle",
  57: "Freezing drizzle",
  61: "Slight rain",
  63: "Rain",
  65: "Heavy rain",
  66: "Freezing rain",
  67: "Freezing rain",
  71: "Slight snow",
  73: "Snow",
  75: "Heavy snow",
  77: "Snow grains",
  80: "Showers",
  81: "Showers",
  82: "Violent showers",
  85: "Snow showers",
  86: "Snow showers",
  95: "Thunderstorm",
  96: "Thunderstorm with hail",
  99: "Thunderstorm with hail",
};

const DAILY = "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max";

/**
 * Open-Meteo's forecast for `place`: its point to 0.01° (a city, not a street) and its units,
 * and nothing else of the reader's. °F is asked of the service, so no figure is converted
 * and rounded again here.
 */
export function forecastUrl(place: ObserverPlace): string {
  const point = `latitude=${coordinate(place.latitude)}&longitude=${coordinate(place.longitude)}`;
  const units = place.fahrenheit ? "&temperature_unit=fahrenheit" : "";
  return `https://api.open-meteo.com/v1/forecast?${point}&current=temperature_2m,weather_code&daily=${DAILY}&forecast_days=4&timezone=auto${units}`;
}

const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const whole = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) ? Math.round(value) : null;
const sky = (code: unknown): string => (typeof code === "number" && SKY[code]) || "Unsettled";

/** The forecast in the service's answer to `forecastUrl(place)`; null when it isn't one. */
export function parseForecast(body: string, place: ObserverPlace): Forecast | null {
  let root: unknown;
  try {
    root = JSON.parse(body);
  } catch {
    return null;
  }
  const answer = (root ?? {}) as { current?: Record<string, unknown>; daily?: Record<string, unknown> };
  const daily = answer.daily ?? {};
  const dates = list(daily.time).filter((d): d is string => typeof d === "string" && /^\d{4}-\d\d-\d\d$/.test(d));
  if (!dates.length) return null;
  const day = (i: number): ForecastDay => ({
    date: dates[i],
    high: whole(list(daily.temperature_2m_max)[i]),
    low: whole(list(daily.temperature_2m_min)[i]),
    rain: whole(list(daily.precipitation_probability_max)[i]),
    words: sky(list(daily.weather_code)[i]),
  });
  return {
    place: place.name,
    unit: place.fahrenheit ? "°F" : "°C",
    now: { temp: whole(answer.current?.temperature_2m), words: sky(answer.current?.weather_code) },
    today: day(0),
    ahead: dates.slice(1, 4).map((_, i) => day(i + 1)),
  };
}

// --- the strip ------------------------------------------------------------------------

/** Marks the strip and its stylesheet as the app's own, so setting one again replaces it. */
export const FORECAST_ATTR = "data-forecast";

const CREDIT = { text: "Weather data by Open-Meteo.com", href: "https://open-meteo.com/" };

/**
 * The strip's own rules, carried with it: the house stylesheet is the one every printer
 * shares and the writer is sent, and nothing but this app sets a strip. Its colours and
 * faces are the house's tokens, so the look this app dresses a paper in (./skin) reaches it.
 */
export const STRIP_CSS = `
.forecast{display:flex;flex-wrap:wrap;align-items:baseline;gap:2px 22px;border-bottom:1px solid var(--ink);padding:8px 0;font-family:var(--util);font-size:.8rem;line-height:1.35;color:var(--ink-2)}
.forecast-now{display:flex;flex-wrap:wrap;align-items:baseline;gap:0 9px}
.forecast-place,.forecast-day{font-size:.7rem;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:var(--ink-3)}
.forecast-temp{font-size:1rem;font-weight:700;color:var(--ink)}
.forecast-words{color:var(--ink)}
.forecast-days{list-style:none;margin:0;padding:0;display:flex;flex-wrap:wrap;gap:0 20px}
.forecast-days>li{display:flex;align-items:baseline;gap:6px;white-space:nowrap}
.forecast-range{font-weight:700;color:var(--ink);font-variant-numeric:tabular-nums}
.forecast-range .low{font-weight:400;color:var(--ink-3)}
.forecast-credit{margin:0 0 0 auto;font-size:.7rem;letter-spacing:.04em;color:var(--ink-3)}
.forecast-credit a{color:inherit}
@media (max-width:720px){
.forecast{gap:3px 14px}
.forecast-days{gap:0 11px}
.forecast-days>li{gap:4px;font-size:.76rem}
.forecast-days .forecast-day{letter-spacing:.04em}
.forecast-credit{margin-left:0}
}`;

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
/** The weekday of a `YYYY-MM-DD` date: the calendar's, whatever zone this is run in. */
const weekday = (date: string): string => {
  const [y, m, d] = date.split("-").map(Number);
  return WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
};
const degrees = (n: number | null): string => (n === null ? "–" : `${n}°`);

/**
 * Sets `forecast` as one line under `doc`'s nameplate (under its folio and dateline when the
 * page has them; first on the page when it has no nameplate), marked as the reader's weather.
 * A strip already set is replaced, and with no forecast it is only removed.
 */
export function setForecast(doc: Document, forecast: Forecast | null | undefined): void {
  doc.querySelectorAll(`[${FORECAST_ATTR}]`).forEach((el) => el.remove());
  if (!forecast) return;

  const el = (name: string, className: string, text?: string) => {
    const made = doc.createElement(name);
    made.className = className;
    if (text !== undefined) made.textContent = text;
    return made;
  };
  // A space between the parts, so the strip still reads as words where its styles don't reach.
  const spaced = (parent: Element, parts: Element[]) => {
    parts.forEach((part, i) => parent.append(...(i ? [" ", part] : [part])));
    return parent;
  };
  const strip = el("aside", "forecast");
  strip.setAttribute(FORECAST_ATTR, "");
  strip.setAttribute(PERSONAL_ATTR, "weather");
  strip.setAttribute("aria-label", `Weather for ${forecast.place}`);

  const now = spaced(el("div", "forecast-now"), [
    el("span", "forecast-place", forecast.place.split(",")[0].trim()),
    el("span", "forecast-temp", forecast.now.temp === null ? "–" : `${forecast.now.temp}${forecast.unit}`),
    el("span", "forecast-words", forecast.now.words),
  ]);

  const days = el("ol", "forecast-days");
  [forecast.today, ...forecast.ahead].forEach((day, i) => {
    const range = el("span", "forecast-range", `${degrees(day.high)} `);
    range.append(el("span", "low", degrees(day.low)));
    const item = spaced(doc.createElement("li"), [
      el("span", "forecast-day", i === 0 ? "Today" : weekday(day.date)),
      range,
    ]);
    item.setAttribute("title", day.rain === null ? day.words : `${day.words}, ${day.rain}% rain`);
    days.append(item);
  });

  const credit = el("p", "forecast-credit");
  const link = doc.createElement("a");
  link.href = CREDIT.href;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  link.textContent = CREDIT.text;
  credit.append(link);

  strip.append(now, days, credit);

  const masthead = doc.querySelector(".masthead");
  if (masthead) {
    let above: Element = masthead;
    while (above.nextElementSibling?.matches(".folio, .dateline")) above = above.nextElementSibling;
    above.after(strip);
  } else {
    (doc.querySelector(".sheet") ?? doc.body).prepend(strip);
  }

  // After the house's own, whose tokens it uses; removed with the strip from a published copy.
  const style = doc.createElement("style");
  style.setAttribute(FORECAST_ATTR, "");
  style.setAttribute(PERSONAL_ATTR, "weather");
  style.textContent = STRIP_CSS;
  doc.head.append(style);
}

/** What a strip carried when it stood several lines tall, and one line has no room for. */
const TALL = ".forecast-sun, .forecast-days .forecast-sky, .forecast-days .forecast-rain";

/** Sets a strip `doc` was printed with, however tall it was then, as the one line it is now. */
export function trimForecast(doc: Document): void {
  if (!doc.querySelector(`.forecast[${FORECAST_ATTR}]`)) return;
  doc.querySelectorAll(TALL).forEach((el) => el.remove());
  const style = doc.querySelector(`style[${FORECAST_ATTR}]`);
  if (style) style.textContent = STRIP_CSS;
}
