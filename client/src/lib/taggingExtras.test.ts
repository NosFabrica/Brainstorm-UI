import { describe, expect, it } from "vitest";
import { areaTags, normalArea, NO_EXTRAS, taggingExtrasOf } from "./taggingExtras";

/** The News tagging header as published (2026-12-07), less its `z`s. */
const newsHeader = {
  tags: [
    ["d", "tagging:news-tagging"],
    ["names", "Tagging of an event as News", "Taggings of events as News"],
    ["a", "39999:2efaa715bbb46dd5be6b7da8d7700266d11674b913b8178addb5c2e63d987331:news"],
    ["optional", "g", "Every prefix of each area the news affects"],
    ["optional", "i", "Each area the news affects, as geo:<geohash>"],
    ["field-type", "g", "geohash"],
    ["display", "location", "g"],
  ],
};

describe("taggingExtrasOf", () => {
  it("reads News's areas from its header, with the i that goes with them", () => {
    expect(taggingExtrasOf(newsHeader)).toEqual({
      areas: { name: "g", requirement: "optional", geoRefs: true },
      unsupported: [],
    });
  });

  it("gives nothing for a header that declares nothing, as the SDK mints them", () => {
    expect(
      taggingExtrasOf({
        tags: [
          ["d", "tagging:x-tagging"],
          ["names", "a", "b"],
        ],
      }),
    ).toEqual(NO_EXTRAS);
    expect(taggingExtrasOf(null)).toEqual(NO_EXTRAS);
  });

  it("asks nothing for the tags every tagging carries anyway", () => {
    expect(
      taggingExtrasOf({
        tags: [
          ["required", "e"],
          ["optional", "polarity"],
        ],
      }),
    ).toEqual(NO_EXTRAS);
  });

  it("needs a geohash type for areas: an untyped g is a field it has no input for", () => {
    const header = {
      tags: [
        ["optional", "g"],
        ["optional", "i"],
      ],
    };
    const extras = taggingExtrasOf(header);
    expect(extras.areas).toBeNull();
    expect(extras.unsupported.map((f) => f.name)).toEqual(["g", "i"]);
  });

  it("writes no i when the header declares none, and keeps a required area required", () => {
    const header = {
      tags: [
        ["required", "g"],
        ["field-type", "g", "geohash"],
        ["optional", "url"],
      ],
    };
    const extras = taggingExtrasOf(header);
    expect(extras.areas).toEqual({ name: "g", requirement: "required", geoRefs: false });
    expect(extras.unsupported.map((f) => f.name)).toEqual(["url"]);
  });
});

describe("areaTags", () => {
  const field = { name: "g", requirement: "optional" as const, geoRefs: true };

  it("writes each area with every prefix, then each area as geo:, as the News taggings on the hub do", () => {
    expect(areaTags(["svc", "th3"], field)).toEqual([
      ["g", "svc"],
      ["g", "sv"],
      ["g", "s"],
      ["g", "th3"],
      ["g", "th"],
      ["g", "t"],
      ["i", "geo:svc"],
      ["i", "geo:th3"],
    ]);
  });

  it("writes a shared prefix once", () => {
    expect(areaTags(["dr5", "dr4"], { ...field, geoRefs: false })).toEqual([
      ["g", "dr5"],
      ["g", "dr"],
      ["g", "d"],
      ["g", "dr4"],
    ]);
  });

  it("drops what isn't a geohash and repeats, and lowercases", () => {
    expect(areaTags(["DR5", "dr5", "", "ai!"], field)).toEqual([
      ["g", "dr5"],
      ["g", "dr"],
      ["g", "d"],
      ["i", "geo:dr5"],
    ]);
  });

  it("writes nothing for no areas", () => {
    expect(areaTags([], field)).toEqual([]);
  });
});

describe("normalArea", () => {
  it("keeps a geohash and refuses the rest", () => {
    expect(normalArea(" Dr5R ")).toBe("dr5r");
    expect(normalArea("ail")).toBeNull();
    expect(normalArea("")).toBeNull();
  });
});
