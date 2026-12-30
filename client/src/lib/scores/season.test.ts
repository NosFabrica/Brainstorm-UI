import { describe, expect, it } from "vitest";
import { SCORED_LEAGUES } from "@/config/scores";
import { ASKED, SEASON, TABLE } from "@/test/openLigaDb";
import { formOf, matchesOf, outcomeFor, seasonOf, tableOf, teamFor, readSeason } from "./season";

const [PL] = SCORED_LEAGUES;
const season = readSeason(SEASON, PL, ASKED)!;
const [LIVERPOOL, ARSENAL] = [370, 2617];
const at = (iso: string) => Date.parse(iso) / 1000;

describe("a season in OpenLigaDB's answer", () => {
  it("is its matches in the order they start, each team by the name people write", () => {
    expect(season.matches).toHaveLength(380);
    expect(season.askedAt).toBe(ASKED);
    const hull = season.matches.find((m) => m.away.id === LIVERPOOL && m.home.name === "Hull City")!;
    expect(hull).toEqual({
      id: hull.id,
      at: at("2026-12-26T17:30:00Z"),
      round: 17,
      home: { id: 8791, name: "Hull City", code: "HUL", item: "hull-city-afc-football-england" },
      away: { id: 370, name: "Liverpool", code: "LIV", item: "liverpool-fc-football-england" },
      score: [1, 1],
      half: [0, 1],
      ground: "MKM Stadium",
    });
  });

  it("shows a team we have no page for by the source's own name", () => {
    const [m] = readSeason([{ ...SEASON[0], team2: { teamId: 99, teamName: "Wrexham AFC" } }], PL, null)!.matches;
    expect(m.away).toEqual({ id: 99, name: "Wrexham AFC", code: "WRE", item: null });
  });

  it("takes a score only once the match is over, and leaves out what it can't read", () => {
    const playing = { ...SEASON[0], matchIsFinished: false };
    const read = readSeason([playing, { ...SEASON[1], matchDateTimeUTC: "soon" }, { matchID: 5 }, null], PL, null)!;
    expect(read.matches).toHaveLength(1);
    expect(read.matches[0].score).toBeNull();
  });

  it("is none when the answer isn't one, or has no match in it", () => {
    for (const answer of [null, {}, "<html>", [{}]]) expect(readSeason(answer, PL, null)).toBeNull();
  });

  it("is one with no matches while the source has none for it yet, as in July", () => {
    expect(readSeason([], PL, ASKED)).toEqual({ league: PL, matches: [], askedAt: ASKED });
  });
});

describe("the season to ask for", () => {
  it("is the one that began last summer until July, then this summer's", () => {
    expect(seasonOf(at("2026-12-30T00:00:00Z"))).toBe(2026);
    expect(seasonOf(at("2027-06-30T23:00:00Z"))).toBe(2026);
    expect(seasonOf(at("2027-07-01T00:00:00Z"))).toBe(2027);
  });
});

describe("a team's matches", () => {
  const { played, waiting, coming } = matchesOf(season, LIVERPOOL, ASKED);

  it("are its results newest first, and what comes next in order", () => {
    expect(played[0].at).toBe(at("2026-12-26T17:30:00Z"));
    expect(played).toHaveLength(17);
    expect(coming[0].home.name).toBe("Aston Villa");
    expect(played.length + coming.length).toBe(38);
    expect(waiting).toEqual([]);
  });

  it("a match that has started without a result is neither", () => {
    const during = matchesOf(season, LIVERPOOL, at("2026-12-30T21:00:00Z"));
    expect(during.waiting.map((m) => m.home.name)).toEqual(["Aston Villa"]);
    expect(during.played[0].home.name).toBe("Hull City");
    expect(during.coming[0].at).toBe(at("2027-01-02T15:00:00Z"));
  });

  it("read as won, drawn or lost from its own side, the last five oldest first", () => {
    expect(formOf(season, LIVERPOOL).map((m) => outcomeFor(m, LIVERPOOL))).toEqual(["W", "L", "D", "W", "D"]);
  });
});

describe("the table", () => {
  it("counted from the results is the source's own, all twenty rows", () => {
    const rows = tableOf(season);
    expect(rows.map((r) => [r.team.id, r.played, r.won, r.drawn, r.lost, r.scored, r.conceded, r.points])).toEqual(
      TABLE,
    );
    expect(rows.map((r) => r.place)).toEqual(TABLE.map((_, i) => i + 1));
  });

  it("is empty before a match has been played", () => {
    const fresh = readSeason(
      SEASON.map((m) => ({ ...m, matchIsFinished: false })),
      PL,
      null,
    )!;
    expect(tableOf(fresh)).toEqual([]);
  });
});

describe("a team by the name a reader follows it by", () => {
  it("is found by the name the Teams field adds, or the club's formal one", () => {
    expect(teamFor("Liverpool")?.team.id).toBe(LIVERPOOL);
    expect(teamFor("arsenal")?.team.id).toBe(ARSENAL);
    expect(teamFor("Brighton and Hove Albion F.C.")?.team.code).toBe("BHA");
    expect(teamFor("AFC Bournemouth")?.league.name).toBe("Premier League");
  });

  it("is none for a team no covered league has, or a name that only starts alike", () => {
    for (const name of ["Benfica", "Manchester", "Liverpool Montevideo", "", "FC"]) expect(teamFor(name)).toBeNull();
  });
});
