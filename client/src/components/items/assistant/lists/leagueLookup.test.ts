/** What the assistant knows of Sports Leagues: a competition is its name, its sport and its country. */
import { beforeEach, describe, expect, it, vi } from "vitest";

const { searchThings, readThings, namesOf, logoOf } = vi.hoisted(() => ({
  searchThings: vi.fn(),
  readThings: vi.fn(),
  namesOf: vi.fn(),
  logoOf: vi.fn(),
}));
vi.mock("@/services/wikidata", () => ({ searchThings, readThings, namesOf, logoOf }));
const { loadItemsAt, searchListItems } = vi.hoisted(() => ({ loadItemsAt: vi.fn(), searchListItems: vi.fn() }));
vi.mock("@/services/dictionary", () => ({ loadItemsAt, searchListItems }));

import { leagueAddress, resolveLeague, sameLeague } from "./leagueLookup";

const NAMES: Record<string, string> = {
  Q1: "association football league",
  Q2: "sports season",
  Q3: "football cup",
  Q4: "football competition",
  Q10: "association football",
  Q11: "basketball",
  Q20: "Portugal",
  Q21: "United Kingdom",
  Q22: "Canada",
};
type Facts = Record<string, string[]>;
const record = (id: string, name: string, description: string | null, facts: Facts = {}, aliases: string[] = []) => ({
  id,
  name,
  description,
  aliases,
  spot: null,
  facts: (p: string) => ({ P31: ["Q1"], P641: ["Q10"], P17: ["Q20"], ...facts })[p] ?? [],
});
const holds = (...records: ReturnType<typeof record>[]) => {
  searchThings.mockResolvedValue(records.map(({ id, description }) => ({ id, description })));
  readThings.mockImplementation(async (ids: string[]) => records.filter((r) => ids.includes(r.id)));
};

beforeEach(() => {
  vi.clearAllMocks();
  namesOf.mockImplementation(async (ids: string[]) => new Map(ids.map((id) => [id, NAMES[id]])));
  logoOf.mockResolvedValue("https://logo.example/a.svg");
});

describe("resolveLeague", () => {
  it("drafts the league of that name, or of its initials, as the list's own items are written", async () => {
    const facts = { P856: ["https://liga.example/en/news", "https://liga.example/"], P154: ["a.svg"] };
    holds(record("Q90", "Liga Lusa", "top division in Portuguese football", facts, ["LL"]));
    expect(await resolveLeague({ name: "ll" })).toEqual({
      found: "one",
      values: {
        name: "Liga Lusa",
        description: "Top division in Portuguese football",
        sport: "Football",
        country: "Portugal",
        format: "League",
        "known-as": "LL",
        image: "https://logo.example/a.svg",
        website: "https://liga.example",
      },
    });
  });

  it("passes over a season, an award and one that has ended", async () => {
    holds(
      record("Q90", "Liga Lusa", "football league in Portugal"),
      record("Q91", "2017 Liga Lusa season", "2017 season of the league"),
      record("Q92", "Liga Lusa", "former football league", { P576: ["1980"] }),
      record("Q93", "Liga Lusa", "football league", { P31: ["Q2"] }),
    );
    expect(await resolveLeague({ name: "Liga Lusa" })).toMatchObject({ found: "one", values: { name: "Liga Lusa" } });
    expect(readThings.mock.calls[0][0]).not.toContain("Q91");
  });

  it("says a British football league is of the nation its record names", async () => {
    holds(record("Q90", "Premier League", "English men's football league", { P17: ["Q21"] }));
    expect(await resolveLeague({ name: "Premier League" })).toMatchObject({ values: { country: "England" } });
  });

  it("asks which where two share a name, and takes the sport and country said as the answer", async () => {
    holds(
      record("Q90", "Premier League", "football league"),
      record("Q91", "Premier League", "basketball league", { P641: ["Q11"], P17: ["Q22"] }),
    );
    expect(await resolveLeague({ name: "Premier League" })).toEqual({
      found: "several",
      choices: [
        { name: "Premier League", sport: "Football", country: "Portugal" },
        { name: "Premier League", sport: "Basketball", country: "Canada" },
      ],
    });
    expect(await resolveLeague({ name: "Premier League", sport: "basketball" })).toMatchObject({
      found: "one",
      values: { sport: "Basketball", country: "Canada" },
    });
    expect(await resolveLeague({ name: "Premier League", sport: "soccer" })).toMatchObject({
      values: { sport: "Football" },
    });
  });

  it("leaves out the country of one held across several, and calls a cup a cup", async () => {
    holds(record("Q90", "Atlantic Cup", "football cup", { P17: ["Q20", "Q22"], P31: ["Q3"] }));
    const found = await resolveLeague({ name: "Atlantic Cup" });
    expect(found).toMatchObject({ values: { format: "Cup" } });
    expect(found.found === "one" && found.values).not.toHaveProperty("country");
  });

  it("goes by what the record says it is before what its name says", async () => {
    holds(record("Q90", "Lusa Champions League", "European football tournament", { P31: ["Q4"] }));
    expect(await resolveLeague({ name: "Lusa Champions League" })).toMatchObject({ values: { format: "Tournament" } });
  });

  it("drafts one nobody has a record of only from its name, sport, country and website, and says so", async () => {
    holds();
    expect(await resolveLeague({ name: "Riverside Sunday League" })).toMatchObject({
      found: "none",
      why: expect.stringMatching(/sport, country and website/),
    });
    const said = {
      name: "Riverside Sunday League",
      sport: "soccer",
      country: "Portugal",
      website: "https://riverside.example",
    };
    expect(await resolveLeague(said)).toEqual({
      found: "one",
      values: { ...said, sport: "Football" },
      note: expect.stringMatching(/no record/),
    });
  });

  it("says Wikidata couldn't be reached, and never that there is no such league", async () => {
    searchThings.mockResolvedValue(null);
    expect(await resolveLeague({ name: "Liga Lusa" })).toMatchObject({
      why: expect.stringMatching(/couldn't be reached/),
    });
  });
});

describe("a league's place on the list", () => {
  const values = { name: "Campeonato Série A", sport: "Football", country: "Brazil" };
  it("sits at its name, sport and country, as the list's own items do", () => {
    expect(leagueAddress(values)).toBe("campeonato-serie-a-football-brazil");
    expect(leagueAddress({ name: "" })).toBeNull();
  });

  it("is the same by those three, and by a name either goes by", () => {
    const item = (tags: Record<string, string>) => ({ tags: Object.entries(tags) });
    expect(sameLeague(values, item({ name: "Campeonato Serie A", sport: "Football", country: "Brazil" }))).toBe(true);
    expect(sameLeague(values, item({ name: "Campeonato Serie A", sport: "Football", country: "Italy" }))).toBe(false);
    expect(sameLeague(values, item({ name: "Campeonato Serie A", sport: "Futsal", country: "Brazil" }))).toBe(false);
    // One held in several countries may be filed under one of them.
    expect(
      sameLeague(
        { name: "NBA", sport: "Basketball" },
        item({ name: "National", "known-as": "NBA", sport: "Basketball", country: "United States" }),
      ),
    ).toBe(true);
  });
});
