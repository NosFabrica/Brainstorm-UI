/**
 * A map cell said as a reader would: the major city it is at or near. A News
 * tagging names the areas it affects as geohashes, and no reader knows one.
 * The cells below are the well-known ones for their cities.
 */
import { describe, expect, it } from "vitest";
import { areaLabel, areasSaid, citiesMatching, cityNear } from "./nearCity";
import { MAJOR_CITIES } from "./majorCities";

describe("cityNear", () => {
  it.each([
    ["dr5", "New York"],
    ["dr4", "Philadelphia"],
    ["gcp", "London"],
    ["u09", "Paris"],
    ["xn7", "Tokyo"],
    ["9q8", "San Francisco"],
  ])("names the major city inside the cell %s: %s", (cell, city) => {
    expect(cityNear(cell)).toBe(city);
  });

  it("names the city a small cell sits in: a few streets of Manhattan are New York", () => {
    expect(cityNear("dr5ru")).toBe("New York");
  });

  it("takes either case, as a tag may be written", () => {
    expect(cityNear("DR5")).toBe("New York");
  });

  it("names nothing for a cell the size of a country or a continent: a city inside it says little of where", () => {
    // `d` holds New York and Bogotá both; `dr` runs from Virginia to Maine.
    expect(cityNear("d")).toBeNull();
    expect(cityNear("dr")).toBeNull();
    expect(areasSaid(["d", "dr5"])).toBe("Near New York and 1 more area");
  });

  it("names nothing for open ocean, or for something that isn't a cell", () => {
    expect(cityNear("000")).toBeNull();
    expect(cityNear("not a cell")).toBeNull();
    expect(cityNear("")).toBeNull();
  });
});

describe("areasSaid", () => {
  it("says one area by its city", () => {
    expect(areasSaid(["dr5"])).toBe("Near New York");
  });

  it("says two by both", () => {
    expect(areasSaid(["dr4", "dr5"])).toBe("Near New York and Philadelphia");
  });

  it("leads with the two best-known cities and counts the rest, the unnamed ones too", () => {
    expect(areasSaid(["000", "gcp", "dr4", "dr5"])).toBe("Near New York, London and 2 more areas");
    expect(areasSaid(["000", "dr4", "dr5"])).toBe("Near New York, Philadelphia and 1 more area");
  });

  it("says a city once, however many of its cells are named", () => {
    expect(areasSaid(["dr5", "dr5r", "dr5ru"])).toBe("Near New York");
  });

  it("says nothing when no area is near a city it knows, or none is named", () => {
    expect(areasSaid(["000"])).toBeNull();
    expect(areasSaid([])).toBeNull();
  });
});

describe("MAJOR_CITIES", () => {
  it("is a list of distinct names at real coordinates", () => {
    const names = MAJOR_CITIES.map(([name]) => name);
    expect(new Set(names).size).toBe(names.length);
    for (const [name, lat, lon] of MAJOR_CITIES) {
      expect(name.trim()).toBe(name);
      expect(Math.abs(lat), name).toBeLessThanOrEqual(90);
      expect(Math.abs(lon), name).toBeLessThanOrEqual(180);
    }
  });
});

describe("areaLabel", () => {
  it("names an area by its city and its size", () => {
    expect(areaLabel("dr5")).toMatchObject({ name: "New York", size: "Region" });
    expect(areaLabel("gcpv")).toMatchObject({ name: "London", size: "City" });
  });

  it("names a country-sized cell by the best-known city inside it", () => {
    expect(areaLabel("xn")).toMatchObject({ name: "Around Tokyo", size: "Country" });
  });

  it("names no city where none is near, never the geohash, and says where it is in degrees", () => {
    expect(areaLabel("2m")).toMatchObject({ name: null, size: "Country" });
    // The cell's centre: dr5 runs from 39.4° to 40.8° N.
    expect(areaLabel("dr5").where).toBe("40.1° N, 73.8° W");
  });
});

describe("citiesMatching", () => {
  it("puts the names that start with what was typed first", () => {
    expect(citiesMatching("lon").map(([name]) => name)).toEqual(["London", "Barcelona", "Thessaloniki"]);
    expect(citiesMatching("york").map(([name]) => name)).toEqual(["New York"]);
  });

  it("matches nothing for nothing typed", () => {
    expect(citiesMatching("  ")).toEqual([]);
  });
});
