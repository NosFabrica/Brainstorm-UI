import { describe, expect, it } from "vitest";
import { cellInView, cellsCovering, decodeGeohash, encodeGeohash, isSpot, osmEmbedUrl, osmPageUrl } from "./geohash";

describe("decodeGeohash", () => {
  it("decodes to the cell's centre (Wikipedia's examples)", () => {
    const c = decodeGeohash("ezs42")!;
    expect(c.lat).toBeCloseTo(42.605, 2);
    expect(c.lon).toBeCloseTo(-5.603, 2);
    const fine = decodeGeohash("u4pruydqqvj")!;
    expect(fine.lat).toBeCloseTo(57.64911, 4);
    expect(fine.lon).toBeCloseTo(10.40744, 4);
  });

  it("puts the point it was made from inside its cell — La Tarantella, a BTC Map import", () => {
    const c = decodeGeohash("6ex01945p")!;
    expect(c.south).toBeLessThanOrEqual(-25.3064685);
    expect(c.north).toBeGreaterThanOrEqual(-25.3064685);
    expect(c.west).toBeLessThanOrEqual(-57.58726425);
    expect(c.east).toBeGreaterThanOrEqual(-57.58726425);
  });

  it("reads upper case and surrounding space as the same hash", () => {
    expect(decodeGeohash(" 6EX01945P ")).toEqual(decodeGeohash("6ex01945p"));
  });

  it("refuses what isn't a geohash: empty, or a letter outside the alphabet (a, i, l, o)", () => {
    expect(decodeGeohash("")).toBeNull();
    expect(decodeGeohash("6ex0a")).toBeNull();
    expect(decodeGeohash("-25.3,-57.5")).toBeNull();
  });
});

describe("the map of a cell", () => {
  it("pins a spot, framed wide enough to show its streets", () => {
    const c = decodeGeohash("6ex01945p")!;
    expect(isSpot(c)).toBe(true);
    const url = new URL(osmEmbedUrl(c));
    expect(url.origin + url.pathname).toBe("https://www.openstreetmap.org/export/embed.html");
    expect(url.searchParams.get("marker")).toBe(`${c.lat.toFixed(6)},${c.lon.toFixed(6)}`);
    const [west, south, east, north] = url.searchParams.get("bbox")!.split(",").map(Number);
    expect(east - west).toBeCloseTo(0.005, 5);
    expect(north - south).toBeCloseTo(0.005, 5);
    expect(osmPageUrl(c)).toBe(
      `https://www.openstreetmap.org/?mlat=${c.lat.toFixed(6)}&mlon=${c.lon.toFixed(6)}#map=16/${c.lat.toFixed(6)}/${c.lon.toFixed(6)}`,
    );
  });

  it("frames a coarse cell as an area, with no pin to suggest a spot", () => {
    const c = decodeGeohash("6ex0")!;
    expect(isSpot(c)).toBe(false);
    const url = new URL(osmEmbedUrl(c));
    expect(url.searchParams.get("marker")).toBeNull();
    // Wider than the minimum frame, so the frame is the cell itself.
    const [west, south, east, north] = url.searchParams.get("bbox")!.split(",").map(Number);
    expect([west, south, east, north].map((n) => n.toFixed(4))).toEqual(
      [c.west, c.south, c.east, c.north].map((n) => n.toFixed(4)),
    );
    expect(osmPageUrl(c)).not.toContain("mlat");
  });
});

// What a map's view asks a relay for (`#g`): a few cells, as fine as a few allow, that together
// cover the view. Events tagged with a cell at that precision answer.
describe("cellsCovering", () => {
  const overlaps = (hash: string, b: { south: number; west: number; north: number; east: number }) => {
    const c = decodeGeohash(hash)!;
    return c.south < b.north && c.north > b.south && c.west < b.east && c.east > b.west;
  };

  it("covers downtown Austin with a cell an event on Sixth Street is tagged with", () => {
    const downtown = { south: 30.26, west: -97.75, north: 30.28, east: -97.73 };
    const cells = cellsCovering(downtown);
    // A live event at Sixth Street and Congress carries g tags 9v6kpvc, 9v6kpv, 9v6kp, 9v6k…
    expect(cells.some((c) => "9v6kpvc".startsWith(c))).toBe(true);
    expect(cells.length).toBeLessThanOrEqual(8);
    expect(cells.every((c) => overlaps(c, downtown))).toBe(true);
  });

  it("asks for coarser cells as the view widens, never more than eight, all the same size", () => {
    const texas = { south: 26, west: -106, north: 36, east: -94 };
    const cells = cellsCovering(texas);
    expect(cells.length).toBeGreaterThan(0);
    expect(cells.length).toBeLessThanOrEqual(8);
    expect(new Set(cells.map((c) => c.length)).size).toBe(1);
    expect(cells[0].length).toBeLessThan(
      cellsCovering({ south: 30.26, west: -97.75, north: 30.28, east: -97.73 })[0].length,
    );
    expect(cells.every((c) => overlaps(c, texas))).toBe(true);
  });
});

describe("encodeGeohash", () => {
  it("names the cell a point is in, to the length asked for", () => {
    // Wikipedia's example, and a place as the Food and Drink Places list holds it.
    expect(encodeGeohash(57.64911, 10.40744, 11)).toBe("u4pruydqqvj");
    expect(encodeGeohash(-24.172492, -65.3713545, 9)).toBe("6e9w2rw11");
    expect(encodeGeohash(-24.172492, -65.3713545, 4)).toBe("6e9w");
  });
});

// Which of a tag's areas a map shows: the places offered under it follow the view.
describe("cellInView", () => {
  const newYork = { south: 40, west: -76, north: 42, east: -72 };

  it("tells an area in view from one that isn't", () => {
    expect(cellInView("dr5", newYork)).toBe(true);
    expect(cellInView("dr5r", newYork)).toBe(true);
    expect(cellInView("gcp", newYork)).toBe(false);
  });

  it("counts an area the view only touches part of", () => {
    expect(cellInView("dr5", { south: 40.5, west: -74, north: 45, east: -60 })).toBe(true);
  });

  it("finds an area where the world repeats, as Leaflet's longitudes run past 180", () => {
    expect(cellInView("dr5", { south: 0, west: 100, north: 60, east: 300 })).toBe(true);
    expect(cellInView("gcp", { south: 0, west: -370, north: 60, east: -350 })).toBe(true);
  });

  it("finds nothing for a word that isn't a geohash", () => {
    expect(cellInView("", newYork)).toBe(false);
  });
});
