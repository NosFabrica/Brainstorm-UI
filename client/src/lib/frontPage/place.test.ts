import { describe, expect, it } from "vitest";
import { coordinate, parsePlaces, placeSearchUrl } from "./place";

describe("the Observer's place lookup (the reference app's: Amethyst's ObserverWeather)", () => {
  it("writes a coordinate to 0.01°, with no trailing zeros and no exponent", () => {
    expect(coordinate(42.3876)).toBe("42.39");
    expect(coordinate(-71.0995)).toBe("-71.1");
    expect(coordinate(38.7223)).toBe("38.72");
    expect(coordinate(-9.1393)).toBe("-9.14");
    expect(coordinate(51)).toBe("51");
    expect(coordinate(0.05)).toBe("0.05");
    expect(coordinate(-0.004)).toBe("0");
    expect(coordinate(1e-7)).toBe("0");
  });

  it("asks Open-Meteo's place search for what was typed, trimmed and encoded", () => {
    expect(placeSearchUrl("  São Paulo ")).toBe(
      "https://geocoding-api.open-meteo.com/v1/search?name=S%C3%A3o%20Paulo&count=8&language=en&format=json",
    );
  });

  it("names each match with its region and country, and reads °F where the country does", () => {
    const body = JSON.stringify({
      results: [
        {
          name: "Somerville",
          latitude: 42.3876,
          longitude: -71.0995,
          admin1: "Massachusetts",
          country: "United States",
          country_code: "US",
        },
        {
          name: "Lisbon",
          latitude: 38.72509,
          longitude: -9.1498,
          admin1: "Lisbon",
          country: "Portugal",
          country_code: "PT",
        },
        { name: "Singapore", latitude: 1.28967, longitude: 103.85007, country: "Singapore", country_code: "SG" },
      ],
    });
    expect(parsePlaces(body)).toEqual([
      { name: "Somerville, Massachusetts, United States", latitude: 42.3876, longitude: -71.0995, fahrenheit: true },
      // A region named as the city is said once.
      { name: "Lisbon, Portugal", latitude: 38.72509, longitude: -9.1498, fahrenheit: false },
      { name: "Singapore, Singapore", latitude: 1.28967, longitude: 103.85007, fahrenheit: false },
    ]);
  });

  it("leaves out a match with no name or no coordinates, and reads anything else as no matches", () => {
    const body = JSON.stringify({
      results: [
        { latitude: 1, longitude: 2 },
        { name: "Nowhere" },
        { name: "Null Island", latitude: 0, longitude: 0 },
        "x",
      ],
    });
    expect(parsePlaces(body)).toEqual([{ name: "Null Island", latitude: 0, longitude: 0, fahrenheit: false }]);
    // Open-Meteo answers a search with no matches with no `results` at all.
    expect(parsePlaces(JSON.stringify({ generationtime_ms: 0.4 }))).toEqual([]);
    expect(parsePlaces("<html>busy</html>")).toEqual([]);
    expect(parsePlaces("null")).toEqual([]);
  });
});
