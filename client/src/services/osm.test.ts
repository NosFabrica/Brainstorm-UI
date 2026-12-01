// @vitest-environment jsdom
/**
 * Food and drink places as OpenStreetMap records them, asked of our own
 * origin (`/osm/…`, which nginx proxies to OpenStreetMap's search and caches):
 * the lookup rule services/github follows. What comes back is the place, in
 * the words the Food and Drink Places list uses.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const fetchMock = vi.fn<(input: string, init?: RequestInit) => Promise<Response>>();
vi.stubGlobal("fetch", (input: string, init?: RequestInit) => fetchMock(input, init));

import { lookupPlace, searchPlaces } from "./osm";

const ok = (body: unknown) =>
  Promise.resolve(new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } }));
const status = (code: number) => Promise.resolve(new Response("", { status: code }));

/** A restaurant, as OpenStreetMap's search answered for it (2026-12-01). */
const coque = {
  place_id: 4769221,
  osm_type: "node",
  osm_id: 13730112185,
  lat: "-24.1724920",
  lon: "-65.3713545",
  category: "amenity",
  type: "restaurant",
  name: "Coque",
  display_name: "Coque, El Pregón, Los Molinos, Municipio de San Salvador de Jujuy, Jujuy, Y4616XAQ, Argentina",
  address: {
    amenity: "Coque",
    road: "El Pregón",
    suburb: "Los Molinos",
    city: "Municipio de San Salvador de Jujuy",
    state: "Jujuy",
    postcode: "Y4616XAQ",
    country: "Argentina",
    country_code: "ar",
  },
  extratags: {
    phone: "+54 388 609 4025",
    cuisine: "argentinian;sorrentinos",
    "currency:XBT": "yes",
    "payment:onchain": "yes",
    "payment:lightning": "yes",
  },
};

const cafe = {
  osm_type: "way",
  osm_id: 5,
  lat: "48.3880670",
  lon: "9.9871421",
  category: "amenity",
  type: "cafe",
  name: "Corner Cafe",
  address: { house_number: "37", road: "Wiblinger Straße", town: "Neu-Ulm", postcode: "89231", country_code: "de" },
  extratags: {
    "contact:website": "https://cafe.example/",
    "contact:phone": "+49 731 0000",
    opening_hours: "Mo-Fr 09:00-17:00",
    "payment:lightning": "yes",
  },
};

beforeEach(() => {
  fetchMock.mockReset();
});

describe("searchPlaces", () => {
  it("finds a place by what was said of it, and reads it as the list words it", async () => {
    fetchMock.mockImplementation(() => ok([coque]));
    const found = await searchPlaces("Coque, San Salvador de Jujuy");

    const asked = new URL(fetchMock.mock.calls[0][0], "http://localhost");
    expect(asked.pathname).toBe("/osm/search");
    expect(Object.fromEntries(asked.searchParams)).toEqual({
      q: "Coque, San Salvador de Jujuy",
      format: "jsonv2",
      addressdetails: "1",
      extratags: "1",
      limit: "8",
    });
    expect(found).toEqual([
      {
        osmId: "node:13730112185",
        name: "Coque",
        category: "restaurant",
        address: "El Pregón",
        locality: "Municipio de San Salvador de Jujuy",
        region: "Jujuy",
        postalCode: "Y4616XAQ",
        country: "AR",
        lat: "-24.172492",
        lon: "-65.3713545",
        cuisine: "argentinian",
        website: null,
        phone: "+54 388 609 4025",
        hours: null,
        bitcoin: "both",
        image: null,
      },
    ]);
  });

  it("reads a street address, a contact's website and phone, hours, and how bitcoin is taken", async () => {
    fetchMock.mockImplementation(() => ok([cafe]));
    expect((await searchPlaces("Corner Cafe Neu-Ulm"))![0]).toMatchObject({
      osmId: "way:5",
      address: "37 Wiblinger Straße",
      locality: "Neu-Ulm",
      country: "DE",
      website: "https://cafe.example/",
      phone: "+49 731 0000",
      hours: "Mo-Fr 09:00-17:00",
      bitcoin: "lightning",
    });
  });

  it("reads the place's picture when the map has one that is a picture, not a page about one", async () => {
    const pictured = (image: string) => ({ ...cafe, extratags: { ...cafe.extratags, image } });
    fetchMock.mockImplementation(() => ok([pictured("https://cafe.example/front.JPG?w=800")]));
    expect((await searchPlaces("Corner Cafe"))![0].image).toBe("https://cafe.example/front.JPG?w=800");
    fetchMock.mockImplementation(() => ok([pictured("https://commons.wikimedia.org/wiki/File:Corner_Cafe.jpg")]));
    expect((await searchPlaces("Corner Cafe"))![0].image).toBeNull();
    fetchMock.mockImplementation(() => ok([pictured("File:Corner Cafe.jpg")]));
    expect((await searchPlaces("Corner Cafe"))![0].image).toBeNull();
  });

  it("leaves out what isn't a food or drink place, and what has no name", async () => {
    const town = { ...coque, osm_type: "relation", osm_id: 9, category: "boundary", type: "administrative" };
    const bank = { ...coque, osm_id: 10, category: "amenity", type: "bank" };
    const bakery = { ...coque, osm_id: 11, category: "shop", type: "bakery", name: "Pan" };
    const unnamed = { ...coque, osm_id: 12, name: "" };
    fetchMock.mockImplementation(() => ok([town, bank, bakery, unnamed, coque]));
    expect((await searchPlaces("Coque"))!.map((p) => p.osmId)).toEqual(["node:11", "node:13730112185"]);
  });

  it("is null when OpenStreetMap couldn't be asked: that is not the map saying there's no such place", async () => {
    fetchMock.mockImplementation(() => status(503));
    expect(await searchPlaces("Coque")).toBeNull();
    fetchMock.mockImplementation(() => Promise.reject(new Error("offline")));
    expect(await searchPlaces("Coque")).toBeNull();
  });

  it("asks nothing for nothing", async () => {
    expect(await searchPlaces("  ")).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("lookupPlace", () => {
  it("asks for the one place a map id names", async () => {
    fetchMock.mockImplementation(() => ok([cafe]));
    const found = await lookupPlace("way:5");

    const asked = new URL(fetchMock.mock.calls[0][0], "http://localhost");
    expect(asked.pathname).toBe("/osm/lookup");
    expect(asked.searchParams.get("osm_ids")).toBe("W5");
    expect(found!.map((p) => p.name)).toEqual(["Corner Cafe"]);
  });

  it("asks nothing for what isn't a map id", async () => {
    expect(await lookupPlace("the corner cafe")).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
