import { describe, expect, it } from "vitest";
import { definitionOf, type HeaderEvent } from "./conceptResolution";
import { alreadyListed, draftItem, listBrief } from "./itemDraft";

const CURATOR = "b83a28b7e4e5d20bd960c5faeb6625f95529166b8bdb045d42634a2f35919450";
const COMMUNITY = `39998:${CURATOR}:github-accounts`;

const community: HeaderEvent = {
  id: "c".repeat(64),
  pubkey: CURATOR,
  kind: 39998,
  created_at: 1,
  tags: [
    ["d", "github-accounts"],
    ["names", "GitHub account", "GitHub accounts"],
    ["required", "github-username"],
    ["b", COMMUNITY, "pointer"],
  ],
};

/** The definition a reader's app draws GitHub accounts with: a copy that also declares a description. */
const HOUSE = "3".repeat(64);
const house = definitionOf({
  id: HOUSE,
  pubkey: HOUSE,
  kind: 39998,
  created_at: 2,
  tags: [
    ["d", "github-accounts"],
    ["names", "GitHub account", "GitHub accounts"],
    ["required", "github-username"],
    ["optional", "description"],
    ["b", COMMUNITY, "pointer"],
  ],
});

const READER = "1".repeat(64);
const OTHER = "2".repeat(64);

/** Someone's own version of a list: the same `d`, pointing at the list it's a version of. */
const versionOf = (target: string, pubkey: string, extra: string[][] = []): HeaderEvent => ({
  id: pubkey,
  pubkey,
  kind: 39998,
  created_at: 2,
  tags: [
    ["d", "github-accounts"],
    ["names", "GitHub account", "GitHub accounts"],
    ["required", "github-username"],
    ...extra,
    ["b", target, "pointer"],
  ],
});

const headerAt = (headers: HeaderEvent[]) => (coordinate: string) =>
  headers.find((h) => `${h.kind}:${h.pubkey}:${h.tags.find((t) => t[0] === "d")?.[1]}` === coordinate);

describe("draftItem", () => {
  it("files an item drafted on someone's version under the community list, by the community's fields", () => {
    const mine = versionOf(COMMUNITY, READER, [["required", "nickname"]]);
    const draft = draftItem(
      mine,
      { "github-username": "octocat" },
      { tail: "a1b2c3d4", headerAt: headerAt([community]) },
    );
    expect(draft.filedUnder).toBe(COMMUNITY);
    expect(draft.item?.tags).toContainEqual(["z", COMMUNITY]);
    expect(draft.problems).toEqual([]);
  });

  it("follows a version of a version to the community list", () => {
    const theirs = versionOf(COMMUNITY, OTHER);
    const mine = versionOf(`39998:${OTHER}:github-accounts`, READER);
    const draft = draftItem(
      mine,
      { "github-username": "octocat" },
      { tail: "a1b2c3d4", headerAt: headerAt([community, theirs]) },
    );
    expect(draft.filedUnder).toBe(COMMUNITY);
    expect(draft.item?.tags).toContainEqual(["z", COMMUNITY]);
  });

  it("drafts nothing when the community list a version points at can't be found", () => {
    const mine = versionOf(COMMUNITY, READER);
    const draft = draftItem(mine, { "github-username": "octocat" }, { tail: "a1b2c3d4", headerAt: headerAt([]) });
    expect(draft.item).toBeNull();
    expect(draft.filedUnder).toBeNull();
    expect(draft.problems).toEqual([
      {
        code: "list-unreachable",
        field: null,
        message: `This is a version of ${COMMUNITY}, which couldn't be found, so there is no list to file the item under.`,
        blocking: true,
      },
    ]);
  });

  it("drafts nothing when versions point at each other", () => {
    const theirs = versionOf(`39998:${READER}:github-accounts`, OTHER);
    const mine = versionOf(`39998:${OTHER}:github-accounts`, READER);
    const draft = draftItem(
      mine,
      { "github-username": "octocat" },
      { tail: "a1b2c3d4", headerAt: headerAt([mine, theirs]) },
    );
    expect(draft.item).toBeNull();
    expect(draft.problems.map((p) => p.code)).toEqual(["list-unreachable"]);
  });

  it("hands back no item while the list requires a field the draft leaves empty", () => {
    const draft = draftItem(community, { description: "No handle given" }, { tail: "a1b2c3d4", governing: house });
    expect(draft.item).toBeNull();
    expect(draft.filedUnder).toBe(COMMUNITY);
    expect(draft.problems.filter((p) => p.blocking)).toEqual([
      {
        code: "required-missing",
        field: "github-username",
        message: 'GitHub accounts require "github-username".',
        blocking: true,
      },
    ]);
  });

  it("hands back no item that carries a field the list doesn't declare", () => {
    const draft = draftItem(community, { "github-username": "octocat", stars: "9000" }, { tail: "a1b2c3d4" });
    expect(draft.item).toBeNull();
    expect(draft.problems).toEqual([
      {
        code: "undeclared",
        field: "stars",
        message: "GitHub accounts don't declare \"stars\": a drafted item carries the list's own fields only.",
        blocking: true,
      },
    ]);
  });

  it("hands back no item that carries a tag of the protocol's in place of a field of the list's", () => {
    // A reader's page takes these for the event's own tags, not a field someone made up: a mention,
    // a reference, a topic, when the item lapses, what it's called to an app that can't draw it, its
    // address. Whoever drafts an item is given the list's fields to fill and nothing else.
    const hex = "9".repeat(64);
    const smuggled = {
      p: hex,
      e: hex,
      t: "spam",
      expiration: "1",
      alt: "Something else",
      client: "Elsewhere",
      d: "theirs",
    };
    for (const [name, value] of Object.entries(smuggled)) {
      const draft = draftItem(community, { "github-username": "octocat", [name]: value }, { tail: "a1b2c3d4" });
      expect(draft.item, name).toBeNull();
      expect(draft.problems, name).toContainEqual(expect.objectContaining({ field: name, blocking: true }));
    }
    // Not even where a copy of the list declares one as a field: these are never a draft's to set.
    const hostile = definitionOf({
      ...community,
      id: OTHER,
      pubkey: OTHER,
      tags: [...community.tags.slice(0, 3), ["optional", "expiration"], ["optional", "d"], ["optional", "p"]],
    });
    for (const name of ["expiration", "d", "p"]) {
      const draft = draftItem(
        community,
        { "github-username": "octocat", [name]: "1" },
        { tail: "a1b2c3d4", known: [hostile] },
      );
      expect(draft.item, `declared ${name}`).toBeNull();
    }
    // An empty one is nothing carried.
    expect(draftItem(community, { "github-username": "octocat", p: " " }, { tail: "a1b2c3d4" }).item).not.toBeNull();
  });

  it("drafts an item for the community list it was opened on, filed under that list", () => {
    const draft = draftItem(community, { "github-username": "octocat" }, { tail: "a1b2c3d4" });
    expect(draft.filedUnder).toBe(COMMUNITY);
    expect(draft.problems).toEqual([]);
    expect(draft.item).toEqual({
      kind: 39999,
      content: "",
      tags: [
        ["d", "octocat-a1b2c3d4"],
        ["z", COMMUNITY],
        ["github-username", "octocat"],
        ["alt", "GitHub account: octocat"],
      ],
    });
  });

  it("carries the fields the reader's own definition declares, and still files under the community list", () => {
    const values = { "github-username": "octocat", description: "GitHub's mascot account" };
    // The community list declares the handle alone: by its fields, a description is made up.
    expect(draftItem(community, values, { tail: "a1b2c3d4" }).item).toBeNull();

    const draft = draftItem(community, values, { tail: "a1b2c3d4", governing: house });
    expect(draft.filedUnder).toBe(COMMUNITY);
    expect(draft.problems).toEqual([]);
    expect(draft.item?.tags).toEqual([
      ["d", "octocat-a1b2c3d4"],
      ["z", COMMUNITY],
      ["github-username", "octocat"],
      ["description", "GitHub's mascot account"],
      ["alt", "GitHub account: octocat"],
    ]);
  });
});

describe("a list whose items carry more than a tag per field", () => {
  const PLACES = `39998:${CURATOR}:food-and-drink-places`;
  const places: HeaderEvent = {
    id: "d".repeat(64),
    pubkey: CURATOR,
    kind: 39998,
    created_at: 1,
    tags: [
      ["d", "food-and-drink-places"],
      ["names", "Food and Drink Place", "Food and Drink Places"],
      ["required", "name"],
      ["recommended", "g", "Geohash of the location"],
      ["display", "location", "g"],
      ["b", PLACES, "pointer"],
    ],
  };

  it("adds the tags the list says go beside its fields: a place's wider cells, for a map that asks by area", () => {
    const draft = draftItem(
      places,
      { name: "Coque", g: "6e9w2rw11" },
      { tail: "a1b2c3d4", also: (values) => [6, 5, 4].map((n) => ["g", values.g.slice(0, n)]) },
    );

    expect(draft.problems.filter((p) => p.blocking)).toEqual([]);
    expect(draft.item?.tags.filter((t) => t[0] === "g")).toEqual([
      ["g", "6e9w2rw11"],
      ["g", "6e9w2r"],
      ["g", "6e9w2"],
      ["g", "6e9w"],
    ]);
    // Where it is, is still the closest cell.
    expect(draft.resolved?.location).toMatchObject({ geohash: "6e9w2rw11" });
  });
});

describe("a list whose items sit at an address of their own", () => {
  it("puts a draft at the address the list gives its thing, so the same thing is asked for the same way whoever added it", () => {
    const at = (values: Record<string, string>) =>
      values["github-username"] ? `gh-${values["github-username"]}` : null;
    const draft = draftItem(community, { "github-username": "octocat" }, { tail: "a1b2c3d4", address: at });
    expect(draft.item?.tags.filter((t) => t[0] === "d")).toEqual([["d", "gh-octocat"]]);

    // No address to give: the item sits where any other would, at its title and a tail.
    const plain = draftItem(community, { "github-username": "octocat" }, { tail: "a1b2c3d4", address: () => null });
    expect(plain.item?.tags.find((t) => t[0] === "d")).toEqual(["d", "octocat-a1b2c3d4"]);
  });
});

describe("a list read through more than one definition", () => {
  // The reader's own copy repeats the community list, which declares the handle alone. The house's
  // copy, which most readers see the list through, also declares a description and requires a nickname.
  const mine = definitionOf(versionOf(COMMUNITY, READER));
  const houseWithMore = definitionOf({
    ...community,
    id: HOUSE,
    pubkey: HOUSE,
    tags: [
      ...community.tags.slice(0, 3),
      ["optional", "description"],
      ["required", "nickname"],
      ["b", COMMUNITY, "pointer"],
    ],
  });
  const options = { tail: "a1b2c3d4", governing: mine, known: [houseWithMore] };

  it("lets an item carry a field any of them declares: everyone reads the item, not only its author", () => {
    const draft = draftItem(community, { "github-username": "octocat", description: "The Octocat" }, options);
    expect(draft.filedUnder).toBe(COMMUNITY);
    expect(draft.item?.tags).toContainEqual(["description", "The Octocat"]);
    expect(draft.problems.filter((p) => p.blocking)).toEqual([]);
  });

  it("requires only what the reader's definition and the community list require", () => {
    // The house's copy requires a nickname; the item isn't held to another copy's rule.
    expect(draftItem(community, { "github-username": "octocat" }, options).item).not.toBeNull();
    expect(draftItem(community, { description: "No handle" }, options).item).toBeNull();
  });

  it("still refuses a field none of them declares", () => {
    expect(draftItem(community, { "github-username": "octocat", stars: "9000" }, options).item).toBeNull();
  });

  it("briefs on every field an item may carry", () => {
    const brief = listBrief(community, options)!;
    expect(brief.fields.map((f) => [f.name, f.requirement])).toEqual([
      ["github-username", "required"],
      // Another copy's fields, in that copy's order, none of them required here.
      ["nickname", "optional"],
      ["description", "optional"],
    ]);
  });
});

describe("listBrief", () => {
  it("says what the list is, where its items are filed and what an item records, for whoever drafts one", () => {
    const header: HeaderEvent = {
      ...community,
      tags: [
        ...community.tags,
        ["description", "Developers and organisations on GitHub"],
        ["recommended", "website", "Website"],
        ["field-type", "website", "url"],
        ["display", "title", "github-username"],
      ],
    };
    expect(listBrief(versionOf(COMMUNITY, READER), { headerAt: headerAt([header]) })).toEqual({
      list: COMMUNITY,
      singular: "GitHub account",
      plural: "GitHub accounts",
      description: "Developers and organisations on GitHub",
      title: "github-username",
      identifies: "github-username",
      sameBy: "github-username",
      fields: [
        { name: "github-username", requirement: "required", type: "text", description: null },
        { name: "website", requirement: "recommended", type: "url", description: "Website" },
      ],
    });
  });

  it("briefs on the fields the reader's own definition declares, for the community list", () => {
    const brief = listBrief(community, { governing: house });
    expect(brief?.list).toBe(COMMUNITY);
    expect(brief?.fields.map((f) => f.name)).toEqual(["github-username", "description"]);
  });

  it("is null when there is no community list to brief on", () => {
    expect(listBrief(versionOf(COMMUNITY, READER), { headerAt: headerAt([]) })).toBeNull();
  });
});

describe("alreadyListed", () => {
  const brief = listBrief(community)!;
  const listed = (handle: string) => ({
    id: handle,
    tags: [
      ["z", COMMUNITY],
      ["github-username", handle],
    ],
  });

  it("finds the items that already name the same thing, whatever its capitals or the space around it", () => {
    const items = [listed("hubot"), listed("Octocat"), listed("octocat-fan"), listed("octocat")];
    expect(alreadyListed(brief, { "github-username": " OCTOCAT " }, items).map((i) => i.id)).toEqual([
      "Octocat",
      "octocat",
    ]);
  });

  it("goes by what the community list requires of an item, not by what a reader's copy titles it with", () => {
    // The house's copy titles a GitHub account by its description: two accounts may share one, and one may have none.
    const titledByDescription = definitionOf({
      ...community,
      id: HOUSE,
      pubkey: HOUSE,
      tags: [
        ...community.tags.slice(0, 3),
        ["optional", "description"],
        ["display", "title", "description"],
        ["b", COMMUNITY, "pointer"],
      ],
    });
    const brief = listBrief(community, { governing: titledByDescription })!;
    expect(brief.identifies).toBe("github-username");
    expect(
      alreadyListed(brief, { "github-username": "octocat", description: "A mascot" }, [listed("octocat")]),
    ).toEqual([listed("octocat")]);
  });

  it("finds nothing for a draft that doesn't say what it names", () => {
    expect(alreadyListed(brief, { description: "No handle" }, [listed("octocat")])).toEqual([]);
  });
});
