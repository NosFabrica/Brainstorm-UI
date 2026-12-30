/** What the assistant knows of Sports Teams: which of a name's teams is meant, and the league it plays in. */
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

import { conceptOfView } from "@/config/dictionary";
import { parseCoordinate } from "@/lib/dlistFields";
import { resolveTeam, sameTeam, takeLeague } from "./teamLookup";

const LEAGUES = conceptOfView("league")!;
const CURATOR = parseCoordinate(LEAGUES)!.pubkey;
const NAMES: Record<string, string> = {
  Q1: "association football club",
  Q2: "multi-sports club",
  Q3: "baseball team",
  Q10: "association football",
  Q11: "basketball",
  Q12: "baseball",
  Q20: "Portugal",
  Q21: "Brazil",
  Q30: "Liga Lusa",
  Q31: "Night League",
  Q40: "Lisbon",
};
type Facts = Record<string, string[]>;
const record = (id: string, name: string, description: string | null, facts: Facts = {}, aliases: string[] = []) => ({
  id,
  name,
  description,
  aliases,
  spot: null as { lat: number; lon: number } | null,
  facts: (p: string) => ({ P31: ["Q1"], P641: ["Q10"], P17: ["Q20"], ...facts })[p] ?? [],
});
const ground = { ...record("Q50", "Estádio do Cais", "stadium"), spot: { lat: 38.7527, lon: -9.1847 } };
const holds = (...records: ReturnType<typeof record>[]) => {
  searchThings.mockResolvedValue(records.map(({ id, description }) => ({ id, description })));
  readThings.mockImplementation(async (ids: string[]) => [...records, ground].filter((r) => ids.includes(r.id)));
};
const league = (name: string, sport: string, pubkey = CURATOR) => ({
  id: name + pubkey[0],
  pubkey,
  kind: 39999,
  tags: [
    ["d", "liga-lusa-football-portugal"],
    ["name", name],
    ["sport", sport],
  ],
});

beforeEach(() => {
  vi.clearAllMocks();
  namesOf.mockImplementation(async (ids: string[]) => new Map(ids.map((id) => [id, NAMES[id]])));
  logoOf.mockResolvedValue(null);
  searchListItems.mockResolvedValue([league("Liga Lusa", "Football", "9".repeat(64)), league("Liga Lusa", "Football")]);
});

describe("resolveTeam", () => {
  const facts = { P118: ["Q30"], P115: ["Q50"], P159: ["Q40"], P856: ["https://cais.example"] };

  it("drafts the team with its league's item, its ground and where that is", async () => {
    holds(record("Q90", "S.C. Cais", "football club in Lisbon", facts, ["Cais", "SC Cais", "Os Barcos"]));
    expect(await resolveTeam({ name: "cais", league: "liga lusa" })).toEqual({
      found: "one",
      values: {
        name: "S.C. Cais",
        description: "Football club in Lisbon",
        sport: "Football",
        country: "Portugal",
        league: `39999:${CURATOR}:liga-lusa-football-portugal`,
        city: "Lisbon",
        venue: "Estádio do Cais",
        g: "eyckqyxyu",
        "common-name": "Cais",
        "known-as": "Os Barcos",
        website: "https://cais.example",
      },
    });
    expect(searchListItems).toHaveBeenCalledWith([LEAGUES], ["Liga", "Lusa"]);
  });

  it("asks which of the teams that share a name", async () => {
    holds(
      record("Q90", "S.C. Cais", "football club in Lisbon", {}, ["Cais"]),
      record("Q91", "Lisbon Cais", "baseball team", { P31: ["Q3"], P641: ["Q12"] }, ["Cais"]),
      record("Q92", "Cais Football Reserves", "football club", {}),
    );
    expect(await resolveTeam({ name: "Cais" })).toEqual({
      found: "several",
      choices: [
        { name: "S.C. Cais", sport: "Football", country: "Portugal" },
        { name: "Lisbon Cais", sport: "Baseball", country: "Portugal" },
      ],
    });
  });

  it("takes the site most of its addresses are on, not another country's page of it", async () => {
    const P856 = [
      "http://www.cais.cn/news",
      "https://www.cais.example/en/football/first-team",
      "https://www.cais.example/fr/football/equipe-premiere",
    ];
    holds(record("Q90", "S.C. Cais", "football club in Lisbon", { P856 }));
    expect(await resolveTeam({ name: "S.C. Cais" })).toMatchObject({
      values: { website: "https://www.cais.example/en/football/first-team" },
    });
  });

  it("asks, where a small club's record has the very name a bigger one is known by", async () => {
    const small = record("Q91", "Cais", "Brazilian football club", { P17: ["Q21"] });
    const big = record("Q90", "Cais Futebol Clube", "football club in Lisbon", facts);
    holds(small, big);
    expect(await resolveTeam({ name: "Cais" })).toMatchObject({
      found: "several",
      choices: [{ country: "Brazil" }, { name: "Cais Futebol Clube", country: "Portugal" }],
    });
    expect(await resolveTeam({ name: "Cais", sport: "Football", country: "Brazil" })).toMatchObject({
      values: { country: "Brazil" },
    });
  });

  it("settles on the one picked, where another of its sport and country also goes by its name", async () => {
    const women = record("Q91", "S.C. Cais (women)", "women's football club", {}, ["S.C. Cais", "Cais"]);
    holds(record("Q90", "S.C. Cais", "football club in Lisbon", facts, ["Cais"]), women);
    expect(await resolveTeam({ name: "Cais" })).toMatchObject({ found: "several" });
    expect(await resolveTeam({ name: "S.C. Cais", sport: "Football", country: "Portugal" })).toMatchObject({
      found: "one",
      values: { name: "S.C. Cais" },
    });
  });

  it("keeps a club of many sports beside another country's club of its name", async () => {
    const many = record("Q90", "Cais Juniors", "multi-sports club in Lisbon", { P31: ["Q2"], P641: ["Q10", "Q11"] });
    const other = record("Q91", "Cais Juniors", "football club in Brazil", { P17: ["Q21"] });
    holds(other, many);
    expect(await resolveTeam({ name: "Cais Juniors" })).toMatchObject({
      choices: [{ country: "Brazil" }, { country: "Portugal" }],
    });
    // One whose sports its record leaves out is known by what it is.
    holds(
      record("Q92", "Cais CF", "multi-sport club", { P31: ["Q2"], P641: [] }),
      record("Q93", "Cais", "football club"),
    );
    expect(await resolveTeam({ name: "Cais" })).toMatchObject({ found: "one", values: { name: "Cais" } });
  });

  it("offers no team that is gone where only its one line says so", async () => {
    holds(
      record("Q90", "S.C. Cais", "football club in Lisbon", {}, ["Cais"]),
      record("Q91", "Port Cais", "1987-2002 football team in Lisbon", {}, ["Cais"]),
      record("Q92", "Cais", "defunct football club", {}, ["Cais"]),
    );
    expect(await resolveTeam({ name: "Cais" })).toMatchObject({ found: "one", values: { name: "S.C. Cais" } });
  });

  it("means a club's own team before the club of many sports, and asks which sport where that is all there is", async () => {
    const club = record("Q91", "S.C. Cais", "Portuguese multi-sports club", { P31: ["Q2"], P641: ["Q10", "Q11"] });
    holds(club, record("Q90", "S.C. Cais", "football club in Lisbon", facts));
    expect(await resolveTeam({ name: "S.C. Cais" })).toMatchObject({ values: { venue: "Estádio do Cais" } });
    holds(club);
    expect(await resolveTeam({ name: "S.C. Cais" })).toMatchObject({
      found: "none",
      why: expect.stringMatching(/football, basketball/),
    });
    expect(await resolveTeam({ name: "S.C. Cais", sport: "Basketball" })).toMatchObject({
      values: { sport: "Basketball" },
    });
  });

  it("says when its league isn't listed, and never files the league's name where an address goes", async () => {
    holds(record("Q90", "S.C. Cais", "football club in Lisbon", { P118: ["Q31"] }));
    const found = await resolveTeam({ name: "S.C. Cais", league: "Night League" });
    expect(found).toMatchObject({ found: "one", note: expect.stringMatching(/Night League isn't on Sports Leagues/) });
    expect(found.found === "one" && found.values).not.toHaveProperty("league");
  });

  it("drafts it all the same when the leagues couldn't be read, without a word of its league being missing", async () => {
    searchListItems.mockRejectedValue(new Error("no relay"));
    holds(record("Q90", "S.C. Cais", "football club in Lisbon", facts));
    const found = await resolveTeam({ name: "S.C. Cais" });
    expect(found).toMatchObject({ found: "one", note: expect.stringMatching(/couldn't be read/) });
  });
});

describe("takeLeague", () => {
  const draft = {
    values: { name: "S.C. Cais", sport: "Football" },
    note: "Night League isn't on Sports Leagues yet: it can be added there too.",
  };
  const night = { name: "Night League", sport: "Football", "known-as": "NL" };

  it("links to a league published in the same conversation, and says to publish one that is a draft first", () => {
    expect(takeLeague(draft, [{ values: night, at: null }])).toEqual({
      values: draft.values,
      note: "Night League isn't on Sports Leagues yet: publish its draft first, and this will link to it.",
    });
    expect(takeLeague(draft, [{ values: night, at: "39999:abc:night" }])).toEqual({
      values: { ...draft.values, league: "39999:abc:night" },
      note: undefined,
    });
    expect(takeLeague(draft, [{ values: { name: "Liga Lusa" }, at: "39999:abc:lusa" }])).toBe(draft);
  });
});

describe("sameTeam", () => {
  it("knows a team by the name people use for it too", () => {
    const tags = Object.entries({ name: "S.C. Cais", "common-name": "Cais", sport: "Football", country: "Portugal" });
    expect(sameTeam({ name: "Cais", sport: "Football", country: "Portugal" }, { tags })).toBe(true);
    expect(sameTeam({ name: "Cais", sport: "Baseball", country: "Portugal" }, { tags })).toBe(false);
  });
});
