// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import type { ObserverPlace } from "./place";
import { publishedCopy } from "./personal";
import { parsePage, serialize } from "./validate";
import { forecastUrl, parseForecast, setForecast, type Forecast } from "./weather";

const LISBON: ObserverPlace = {
  name: "Lisbon, Lisbon, Portugal",
  latitude: 38.7167,
  longitude: -9.1333,
  fahrenheit: false,
};

// Open-Meteo's answer for Lisbon on 2026-12-10, as it came (trimmed of nothing the parser reads).
const ANSWER = JSON.stringify({
  latitude: 38.746044,
  longitude: -9.175565,
  timezone: "Europe/Lisbon",
  current: { time: "2026-12-10T17:15", interval: 900, temperature_2m: 13.0, weather_code: 0 },
  daily: {
    time: ["2026-12-10", "2026-12-11", "2026-12-12", "2026-12-13"],
    weather_code: [0, 1, 63, 1],
    temperature_2m_max: [14.3, 14.3, 13.8, 15.3],
    temperature_2m_min: [6.3, 4.9, 6.0, 6.3],
    precipitation_probability_max: [0, 0, 80, 0],
    sunrise: ["2026-12-10T07:43", "2026-12-11T07:44", "2026-12-12T07:45", "2026-12-13T07:46"],
    sunset: ["2026-12-10T17:14", "2026-12-11T17:15", "2026-12-12T17:15", "2026-12-13T17:15"],
  },
});

describe("the forecast for a reader's place", () => {
  it("is asked for the place to 0.01°, in its own time zone, with nothing else of the reader's", () => {
    const url = new URL(forecastUrl(LISBON));
    expect(url.origin + url.pathname).toBe("https://api.open-meteo.com/v1/forecast");
    expect(url.searchParams.get("latitude")).toBe("38.72");
    expect(url.searchParams.get("longitude")).toBe("-9.13");
    expect(url.searchParams.get("timezone")).toBe("auto");
    expect(url.searchParams.get("forecast_days")).toBe("4");
    expect(url.searchParams.has("temperature_unit")).toBe(false);
    expect([...url.searchParams.keys()].sort()).toEqual(
      ["current", "daily", "forecast_days", "latitude", "longitude", "timezone"].sort(),
    );
  });

  it("is asked in °F for a place that reads it", () => {
    const url = new URL(forecastUrl({ ...LISBON, fahrenheit: true }));
    expect(url.searchParams.get("temperature_unit")).toBe("fahrenheit");
  });

  it("reads now, today and the three days after from the service's answer", () => {
    expect(parseForecast(ANSWER, LISBON)).toEqual({
      place: "Lisbon, Lisbon, Portugal",
      unit: "°C",
      now: { temp: 13, words: "Clear sky" },
      today: { date: "2026-12-10", high: 14, low: 6, rain: 0, words: "Clear sky", sunrise: "07:43", sunset: "17:14" },
      ahead: [
        { date: "2026-12-11", high: 14, low: 5, rain: 0, words: "Mainly clear" },
        { date: "2026-12-12", high: 14, low: 6, rain: 80, words: "Rain" },
        { date: "2026-12-13", high: 15, low: 6, rain: 0, words: "Mainly clear" },
      ],
    });
  });

  it("is none when the answer isn't a forecast", () => {
    expect(parseForecast("<html>busy</html>", LISBON)).toBeNull();
    expect(parseForecast(JSON.stringify({ error: true, reason: "Too many requests" }), LISBON)).toBeNull();
    expect(parseForecast(JSON.stringify({ current: {}, daily: { time: [] } }), LISBON)).toBeNull();
  });
});

const PAGE = `<!doctype html><html><head><meta charset="utf-8"><title>The Daily Me</title><style>:root{--ink:#111}</style></head><body><div class="sheet">
<div class="folio"><span>Thursday, December 10, 2026</span></div>
<header class="masthead"><h1>The Daily Me</h1><p class="motto">News from the people I trust</p></header>
<div class="dateline"><span>120 events</span><span>40 voices</span></div>
<section class="fold"><h2 class="lead-head">A lead</h2><p>Story.</p></section>
</div></body></html>`;

const forecast = (place = LISBON): Forecast => parseForecast(ANSWER, place)!;
const text = (el: Element | null) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();

describe("the forecast strip on a printed paper", () => {
  it("sits under the nameplate and its dateline, above the lead, with today and three days ahead", () => {
    const doc = parsePage(PAGE);
    setForecast(doc, forecast());
    const strip = doc.querySelector(".forecast")!;
    expect(strip.previousElementSibling?.className).toBe("dateline");
    expect(strip.nextElementSibling?.className).toBe("fold");
    expect(text(strip.querySelector(".forecast-now"))).toBe("Lisbon 13°C Clear sky Sunrise 07:43 · Sunset 17:14");
    expect(Array.from(strip.querySelectorAll(".forecast-days > li")).map(text)).toEqual([
      "Today 14° 6° Clear sky 0% rain",
      "Fri 14° 5° Mainly clear 0% rain",
      "Sat 14° 6° Rain 80% rain",
      "Sun 15° 6° Mainly clear 0% rain",
    ]);
  });

  it("credits the weather service with a link that opens outside the paper", () => {
    const doc = parsePage(PAGE);
    setForecast(doc, forecast());
    const credit = doc.querySelector(".forecast-credit a")!;
    expect(credit.textContent).toBe("Weather data by Open-Meteo.com");
    expect(credit.getAttribute("href")).toBe("https://open-meteo.com/");
    expect(credit.getAttribute("target")).toBe("_blank");
    expect(credit.getAttribute("rel")).toBe("noopener noreferrer");
  });

  it("reads the clock in twelve hours where the temperature is in °F", () => {
    const doc = parsePage(PAGE);
    setForecast(doc, forecast({ ...LISBON, fahrenheit: true }));
    expect(text(doc.querySelector(".forecast-now"))).toBe("Lisbon 13°F Clear sky Sunrise 7:43 a.m. · Sunset 5:14 p.m.");
  });

  it("is the reader's weather: a published copy that keeps weather private carries no trace of it", () => {
    const doc = parsePage(PAGE);
    setForecast(doc, forecast());
    const whole = serialize(doc);
    expect(publishedCopy(whole, []).html).toContain("Open-Meteo");
    const copy = publishedCopy(whole, ["weather"]);
    expect(copy.removed).toEqual(["weather"]);
    expect(copy.html).not.toContain("forecast");
    expect(copy.html).not.toContain("Lisbon");
    expect(copy.html).toContain("A lead");
    expect(copy.html).toContain("--ink:#111");
  });

  it("is set once however often it is set, and removed when there is no forecast", () => {
    const doc = parsePage(PAGE);
    setForecast(doc, forecast());
    setForecast(doc, forecast());
    expect(doc.querySelectorAll(".forecast")).toHaveLength(1);
    expect(doc.querySelectorAll("style")).toHaveLength(2);
    setForecast(doc, null);
    expect(doc.querySelector(".forecast")).toBeNull();
    expect(doc.querySelectorAll("style")).toHaveLength(1);
  });

  it("leads a page that has no nameplate", () => {
    const doc = parsePage("<!doctype html><html><head></head><body><p>Story.</p></body></html>");
    setForecast(doc, forecast());
    expect(doc.body.firstElementChild?.className).toBe("forecast");
  });
});
