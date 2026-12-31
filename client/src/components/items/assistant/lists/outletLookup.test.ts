/** What the assistant knows of News Outlets: an outlet is its site, found on Wikidata by its name or by that site. */
import { beforeEach, describe, expect, it, vi } from "vitest";

const { searchThings, readThings, namesOf, logoOf, fetchUnfurl } = vi.hoisted(() => ({
  searchThings: vi.fn(),
  readThings: vi.fn(),
  namesOf: vi.fn(),
  logoOf: vi.fn(),
  fetchUnfurl: vi.fn(),
}));
vi.mock("@/services/wikidata", () => ({ searchThings, readThings, namesOf, logoOf }));
vi.mock("@/services/unfurl", () => ({ fetchUnfurl }));
const { loadItemsAt, searchListItems } = vi.hoisted(() => ({ loadItemsAt: vi.fn(), searchListItems: vi.fn() }));
vi.mock("@/services/dictionary", () => ({ loadItemsAt, searchListItems }));

import { findOutlet, outletAddress, outletChoice, resolveOutlet, sameOutlet } from "./outletLookup";

const NAMES: Record<string, string> = {
  Q45: "Portugal",
  Q29: "Spain",
  Q5146: "Portuguese",
  Q1: "daily newspaper",
  Q2: "online newspaper",
  Q3: "river",
};
type Facts = Record<string, string[]>;
const record = (id: string, name: string, facts: Facts = {}, over: object = {}) => ({
  id,
  name,
  description: "Portuguese daily newspaper",
  aliases: [] as string[],
  facts: (p: string) =>
    ({ P31: ["Q1"], P856: [`https://www.${id.toLowerCase()}.example/`], P17: ["Q45"], P407: ["Q5146"], ...facts })[p] ??
    [],
  ...over,
});
/** Wikidata, holding these. */
const holds = (...records: ReturnType<typeof record>[]) => {
  searchThings.mockResolvedValue(records.map(({ id, description }) => ({ id, description })));
  readThings.mockImplementation(async (ids: string[]) => records.filter((r) => ids.includes(r.id)));
};

beforeEach(() => {
  vi.clearAllMocks();
  namesOf.mockImplementation(async (ids: string[]) => new Map(ids.map((id) => [id, NAMES[id]])));
  logoOf.mockResolvedValue("https://logo.example/a.svg");
  fetchUnfurl.mockResolvedValue(null);
});

describe("resolveOutlet", () => {
  it("drafts the outlet of that name as its record has it, as the list's own items are written", async () => {
    holds(
      record("Q10", "O Elétrico", { P154: ["a.svg"] }, { aliases: ["The Tram", "eletrico.example", "O Elétrico"] }),
    );
    expect(await resolveOutlet({ name: "o eletrico" })).toEqual({
      found: "one",
      values: {
        name: "O Elétrico",
        website: "https://www.q10.example",
        description: "Portuguese daily newspaper",
        type: "Newspaper",
        country: "Portugal",
        language: "pt",
        "known-as": "The Tram",
        image: "https://logo.example/a.svg",
      },
    });
  });

  it("reads only the records that say they carry news", async () => {
    holds(record("Q10", "Público"));
    searchThings.mockResolvedValue([
      { id: "Q90", description: "album by a singer" },
      { id: "Q91", description: null },
      { id: "Q10", description: "Portuguese daily newspaper" },
    ]);
    await resolveOutlet({ name: "Público" });
    expect(readThings).toHaveBeenCalledWith(["Q10"]);
  });

  it("asks which when two outlets share the name, told apart by country, unless that was said", async () => {
    const spanish = record(
      "Q11",
      "Público",
      { P17: ["Q29"], P31: ["Q2"] },
      { description: "Spanish online newspaper" },
    );
    holds(record("Q10", "Público"), spanish);
    const which = await resolveOutlet({ name: "Público" });
    expect(which).toMatchObject({ found: "several", choices: [{ country: "Portugal" }, { country: "Spain" }] });
    expect(which.found === "several" && which.choices.map(outletChoice)).toEqual([
      "Público · Portugal",
      "Público · Spain",
    ]);
    expect(await resolveOutlet({ name: "Público", country: "Spain" })).toMatchObject({
      values: { website: "https://www.q11.example", type: "News site" },
    });
  });

  it("knows the outlet picked from the choices by its site, without asking again", async () => {
    holds(record("Q10", "Público"), record("Q11", "Público", { P17: ["Q29"] }));
    await resolveOutlet({ name: "Público" });
    searchThings.mockClear();
    expect(await resolveOutlet({ name: "Público", website: "https://www.q11.example" })).toMatchObject({
      found: "one",
      values: { country: "Spain" },
    });
    expect(searchThings).not.toHaveBeenCalled();
  });

  it("takes a paper and its own website's record for one outlet: the paper", async () => {
    const site = { P856: ["https://www.tram.example"] };
    holds(record("Q20", "Tram", { ...site, P31: ["Q2"] }), record("Q21", "Tram", site));
    expect(await resolveOutlet({ name: "Tram" })).toMatchObject({ found: "one", values: { type: "Newspaper" } });
  });

  it("leaves out one that has closed, one with no site, and what is no outlet", async () => {
    holds(
      record("Q10", "Tram", { P576: ["1974"] }),
      record("Q11", "Tram", { P856: ["http://tram.onion"] }),
      record("Q13", "Tram", { P856: ["http://hemeroteca.library.example/issn/1"] }),
      record("Q12", "Tram", { P31: ["Q3"] }, { description: "river in Portugal, known to the press" }),
    );
    expect(await resolveOutlet({ name: "Tram" })).toMatchObject({ found: "none", why: expect.stringMatching(/Tram/) });
  });

  it("says nothing of a country or a language its record is in two minds about", async () => {
    holds(record("Q10", "Tram", { P17: ["Q45", "Q29"], P407: ["Q5146", "Q1860"] }));
    const { values } = (await resolveOutlet({ name: "Tram" })) as { values: Record<string, string> };
    expect(values).not.toHaveProperty("country");
    expect(values).not.toHaveProperty("language");
  });

  it("finds an outlet by its site, by what the site calls itself", async () => {
    holds(record("Q10", "Tram", { P856: ["https://tram.example/"] }), record("Q11", "Tram"));
    fetchUnfurl.mockResolvedValue({ title: "Latest news", siteName: "Tram" });
    expect(await resolveOutlet({ website: "http://www.tram.example/world?utm_source=x" })).toMatchObject({
      found: "one",
      values: { name: "Tram", website: "https://tram.example" },
    });
    expect(searchThings).toHaveBeenCalledWith("Tram");
  });

  it("finds an outlet by its site's address where the site calls itself nothing else", async () => {
    const tram = record("Q10", "Tram", { P856: ["https://calls.example/"] });
    holds(tram);
    searchThings.mockImplementation(async (words: string) =>
      words === "calls.example" ? [{ id: "Q10", description: tram.description }] : [],
    );
    fetchUnfurl.mockResolvedValue({ title: "Latest news and opinion", siteName: "calls.example" });
    expect(await resolveOutlet({ website: "https://www.calls.example/world" })).toMatchObject({
      found: "one",
      values: { name: "Tram", type: "Newspaper" },
    });
  });

  it("drafts a site Wikidata doesn't know from the site itself, and says so", async () => {
    holds();
    fetchUnfurl.mockResolvedValue({ title: "Tram | All of it", siteName: "Tram", description: "News of the night." });
    expect(await resolveOutlet({ name: "https://night.example/" })).toMatchObject({
      found: "one",
      values: { name: "Tram", website: "https://night.example", description: "News of the night." },
      note: expect.stringMatching(/Wikidata/),
    });
    fetchUnfurl.mockResolvedValue(null);
    expect(await resolveOutlet({ website: "https://night.example" })).toMatchObject({
      found: "none",
      why: expect.stringMatching(/name/),
    });
  });

  it("drafts nothing where nothing was found, and says a failed ask is not that", async () => {
    holds();
    expect(await resolveOutlet({ name: "No Such Paper" })).toMatchObject({ why: expect.stringMatching(/website/) });
    searchThings.mockResolvedValue(null);
    expect(await resolveOutlet({ name: "Tram" })).toMatchObject({ why: expect.stringMatching(/reached/) });
    expect(await resolveOutlet({})).toMatchObject({ found: "none" });
    fetchUnfurl.mockResolvedValue({ title: "Trams of the night", siteName: null });
    expect(await resolveOutlet({ website: "https://busy.example" })).toMatchObject({
      why: expect.stringMatching(/reached/),
    });
  });
});

describe("an outlet on the list", () => {
  const item = (id: string, tags: Record<string, string>) => ({ id, tags: Object.entries(tags) });
  const values = { name: "Tram", website: "https://www.tram.example", country: "Portugal" };

  it("is the same outlet by its site, or by its name where it is from", () => {
    expect(sameOutlet(values, item("a", { name: "The Tram", website: "http://tram.example/" }))).toBe(true);
    expect(sameOutlet(values, item("a", { name: "tram", website: "https://x.example", country: "Portugal" }))).toBe(
      true,
    );
    expect(sameOutlet(values, item("a", { name: "Tram", website: "https://x.example", country: "Spain" }))).toBe(false);
    expect(sameOutlet(values, item("a", { name: "Tram", website: "https://x.example" }))).toBe(false);
  });

  it("sits where the list's own items do, at its site's name, and is asked for there and by name", async () => {
    expect(outletAddress(values)).toBe("tram-example");
    expect(outletAddress({ website: "https://www.bbc.example/news/" })).toBe("bbc-example-news");
    expect(outletAddress({ name: "Tram" })).toBeNull();
    loadItemsAt.mockResolvedValue([item("a", {})]);
    searchListItems.mockResolvedValue([item("a", {}), item("b", {})]);
    expect((await findOutlet(["h"], values)).map((one) => one.id)).toEqual(["a", "b"]);
    expect(loadItemsAt).toHaveBeenCalledWith(["h"], ["tram-example"]);
    expect(searchListItems).toHaveBeenCalledWith(["h"], ["Tram"]);
  });
});
