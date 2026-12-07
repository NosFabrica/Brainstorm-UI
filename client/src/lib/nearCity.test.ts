/**
 * A map cell said as a reader would: the major city it is at or near. A News
 * tagging names the areas it affects as geohashes, and no reader knows one.
 * The cells below are the well-known ones for their cities.
 */
import { describe, expect, it } from "vitest";
import { areasSaid, cityNear } from "./nearCity";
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
