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
  /** Sunrise and sunset in the place's own time, `HH:MM`. */
  today: ForecastDay & { sunrise: string | null; sunset: string | null };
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

const DAILY = "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset";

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
const clock = (iso: unknown): string | null =>
  typeof iso === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(iso) ? iso.slice(11, 16) : null;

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
    today: { ...day(0), sunrise: clock(list(daily.sunrise)[0]), sunset: clock(list(daily.sunset)[0]) },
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
const STRIP_CSS = `
.forecast{display:grid;grid-template-columns:minmax(0,1.15fr) minmax(0,3fr);gap:0 22px;align-items:stretch;border-bottom:1px solid var(--ink);padding:12px 0 10px;font-family:var(--util);color:var(--ink-2)}
.forecast-now{display:flex;flex-direction:column;gap:3px;padding-right:22px;border-right:1px solid var(--rule)}
.forecast-place{font-size:.68rem;font-weight:700;letter-spacing:.16em;text-transform:uppercase;color:var(--ink-3)}
.forecast-temp{font-family:var(--serif);font-size:2rem;font-weight:700;line-height:1;color:var(--ink)}
.forecast-words{font-size:.82rem;color:var(--ink)}
.forecast-sun{font-size:.7rem;color:var(--ink-3)}
.forecast-days{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:0 18px}
.forecast-days>li{display:flex;flex-direction:column;gap:3px;min-width:0}
.forecast-day{font-size:.68rem;font-weight:700;letter-spacing:.16em;text-transform:uppercase;color:var(--ink-3)}
.forecast-range{font-family:var(--serif);font-size:1.15rem;font-weight:700;line-height:1.1;color:var(--ink);font-variant-numeric:tabular-nums}
.forecast-range .low{font-weight:400;color:var(--ink-3)}
.forecast-sky{font-size:.78rem;color:var(--ink-2)}
.forecast-rain{font-size:.7rem;color:var(--ink-3)}
.forecast-credit{grid-column:1/-1;margin:9px 0 0;font-size:.62rem;letter-spacing:.04em;color:var(--ink-3)}
.forecast-credit a{color:inherit}
@media (max-width:720px){
.forecast{grid-template-columns:1fr;gap:10px 0}
.forecast-now{flex-direction:row;flex-wrap:wrap;align-items:baseline;gap:4px 10px;padding:0 0 10px;border-right:0;border-bottom:1px solid var(--rule)}
.forecast-place,.forecast-sun{flex-basis:100%}
.forecast-days{grid-template-columns:repeat(2,minmax(0,1fr));gap:12px 18px}
}`;

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
/** The weekday of a `YYYY-MM-DD` date: the calendar's, whatever zone this is run in. */
const weekday = (date: string): string => {
  const [y, m, d] = date.split("-").map(Number);
  return WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
};
/** `07:43` as the place reads a clock: twelve hours where the temperature is in °F. */
const hour = (time: string, twelve: boolean): string => {
  if (!twelve) return time;
  const [h, m] = time.split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "a.m." : "p.m."}`;
};
const degrees = (n: number | null): string => (n === null ? "–" : `${n}°`);

/**
 * Sets `forecast` as a strip under `doc`'s nameplate (under its folio and dateline when the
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
  const twelve = forecast.unit === "°F";

  const strip = el("aside", "forecast");
  strip.setAttribute(FORECAST_ATTR, "");
  strip.setAttribute(PERSONAL_ATTR, "weather");
  strip.setAttribute("aria-label", `Weather for ${forecast.place}`);

  const { sunrise, sunset } = forecast.today;
  const now = spaced(el("div", "forecast-now"), [
    el("span", "forecast-place", forecast.place.split(",")[0].trim()),
    el("span", "forecast-temp", forecast.now.temp === null ? "–" : `${forecast.now.temp}${forecast.unit}`),
    el("span", "forecast-words", forecast.now.words),
    ...(sunrise && sunset
      ? [el("span", "forecast-sun", `Sunrise ${hour(sunrise, twelve)} · Sunset ${hour(sunset, twelve)}`)]
      : []),
  ]);

  const days = el("ol", "forecast-days");
  [forecast.today, ...forecast.ahead].forEach((day, i) => {
    const range = el("span", "forecast-range", `${degrees(day.high)} `);
    range.append(el("span", "low", degrees(day.low)));
    days.append(
      spaced(doc.createElement("li"), [
        el("span", "forecast-day", i === 0 ? "Today" : weekday(day.date)),
        range,
        el("span", "forecast-sky", day.words),
        ...(day.rain !== null ? [el("span", "forecast-rain", `${day.rain}% rain`)] : []),
      ]),
    );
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
