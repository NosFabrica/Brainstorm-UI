/** A recorded season of OpenLigaDB's (lib/__fixtures__/openligadb-pl-2026.json), in the shape the service answers with. */
import recorded from "@/lib/__fixtures__/openligadb-pl-2026.json";

type Row = [
  number,
  string,
  number,
  number,
  number,
  number | null,
  number | null,
  number | null,
  number | null,
  string | null,
];
const names = new Map(recorded.teams as [number, string][]);
const team = (teamId: number) => ({ teamId, teamName: names.get(teamId), shortName: "", teamIconUrl: "" });
const result = (resultTypeID: number, pointsTeam1: number | null, pointsTeam2: number | null) =>
  pointsTeam1 === null ? [] : [{ resultTypeID, pointsTeam1, pointsTeam2 }];

/** When it was asked. */
export const ASKED = Date.parse("2026-12-30T03:09:00Z") / 1000;

export const SEASON = (recorded.matches as Row[]).map(([matchID, at, round, home, away, h, a, hh, ha, ground]) => ({
  matchID,
  matchDateTimeUTC: at,
  group: { groupOrderID: round },
  team1: team(home),
  team2: team(away),
  matchIsFinished: h !== null,
  matchResults: [...result(1, hh, ha), ...result(2, h, a)],
  location: ground ? { locationStadium: ground } : null,
}));

/** The service's own table of it: team, played, won, drawn, lost, scored, let in, points. */
export const TABLE = recorded.table as number[][];
