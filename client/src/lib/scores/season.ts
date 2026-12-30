/**
 * A league's season read from OpenLigaDB's answer (services/scores asks for it): its matches,
 * and what can be said from them of a team and of the table. Pure.
 *
 * The answer is typed in by volunteers and covers the league alone: a cup match is not in it,
 * so whatever shows this says "in the league". Its crests are left out: its licence doesn't
 * cover them.
 */
import { SCORED_LEAGUES, type ScoredLeague, type ScoredTeam } from "@/config/scores";
import { words } from "@/lib/frontPage/teamSuggestions";

export interface MatchTeam {
  /** The source's number for it. */
  id: number;
  name: string;
  code: string;
  /** The `d` of its item on our Sports Teams list; null for a team we have none for. */
  item: string | null;
}

/** Home, then away. */
export type Goals = [number, number];

export interface Match {
  id: number;
  /** When it starts, in seconds. */
  at: number;
  round: number | null;
  home: MatchTeam;
  away: MatchTeam;
  /** At full time; null until the source says the match is over. */
  score: Goals | null;
  half: Goals | null;
  ground: string | null;
}

export interface Season {
  league: ScoredLeague;
  /** In the order they start. */
  matches: Match[];
  /** When the source was asked, in seconds; null when that isn't known. */
  askedAt: number | null;
}

const HALF_TIME = 1;
const FULL_TIME = 2;

type Raw = Record<string, unknown>;
const record = (value: unknown): Raw => (typeof value === "object" && value !== null ? (value as Raw) : {});
const whole = (value: unknown): number | null => (Number.isInteger(value) ? (value as number) : null);
const text = (value: unknown): string | null => (typeof value === "string" && value.trim() ? value.trim() : null);

function readTeam(value: unknown, league: ScoredLeague): MatchTeam | null {
  const raw = record(value);
  const id = whole(raw.teamId);
  if (id === null) return null;
  const known = league.teams.find((t) => t.id === id);
  if (known) return { id, name: known.name, code: known.code, item: known.item };
  const name = text(raw.teamName);
  return name === null ? null : { id, name, code: name.replace(/\P{L}/gu, "").slice(0, 3).toUpperCase(), item: null };
}

function readGoals(results: unknown, type: number): Goals | null {
  const found = Array.isArray(results) ? results.map(record).find((r) => r.resultTypeID === type) : undefined;
  const home = whole(found?.pointsTeam1);
  const away = whole(found?.pointsTeam2);
  return home === null || away === null ? null : [home, away];
}

function readMatch(value: unknown, league: ScoredLeague): Match | null {
  const raw = record(value);
  const id = whole(raw.matchID);
  const at = Date.parse(text(raw.matchDateTimeUTC) ?? "") / 1000;
  const home = readTeam(raw.team1, league);
  const away = readTeam(raw.team2, league);
  if (id === null || !Number.isFinite(at) || !home || !away) return null;
  const over = raw.matchIsFinished === true;
  return {
    id,
    at,
    round: whole(record(raw.group).groupOrderID),
    home,
    away,
    score: over ? readGoals(raw.matchResults, FULL_TIME) : null,
    half: over ? readGoals(raw.matchResults, HALF_TIME) : null,
    ground: text(record(raw.location).locationStadium),
  };
}

/**
 * The season in the source's answer; null when it isn't one, or none of it can be read. One with
 * no matches is a season nobody has typed in yet, as a new one is in July.
 */
export function readSeason(answer: unknown, league: ScoredLeague, askedAt: number | null): Season | null {
  if (!Array.isArray(answer)) return null;
  const matches = answer.map((m) => readMatch(m, league)).filter((m): m is Match => m !== null);
  return matches.length === 0 && answer.length > 0
    ? null
    : { league, matches: matches.sort((a, b) => a.at - b.at || a.id - b.id), askedAt };
}

/** The season to ask for at `now` (seconds), by the year it begins: a new one from July. */
export function seasonOf(now: number): number {
  const date = new Date(now * 1000);
  return date.getUTCFullYear() - (date.getUTCMonth() < 6 ? 1 : 0);
}

export interface TeamMatches {
  /** With a result, newest first. */
  played: Match[];
  /** Started and without a result: being played, put off, or not typed in yet. Newest first. */
  waiting: Match[];
  /** Still to start, soonest first. */
  coming: Match[];
}

export function matchesOf(season: Season, team: number, now: number): TeamMatches {
  const own = season.matches.filter((m) => m.home.id === team || m.away.id === team);
  return {
    played: own.filter((m) => m.score).reverse(),
    waiting: own.filter((m) => !m.score && m.at <= now).reverse(),
    coming: own.filter((m) => !m.score && m.at > now),
  };
}

/** The other side of a team's match, and whether the team is at home. */
export function against(match: Match, team: number): { other: MatchTeam; atHome: boolean } {
  const atHome = match.home.id === team;
  return { other: atHome ? match.away : match.home, atHome };
}

export type Outcome = "W" | "D" | "L";

/** How a played match went for `team`; null for one without a result. */
export function outcomeFor(match: Match, team: number): Outcome | null {
  if (!match.score) return null;
  const [home, away] = match.score;
  const by = match.home.id === team ? home - away : away - home;
  return by > 0 ? "W" : by < 0 ? "L" : "D";
}

/** A team's last five results, oldest first. */
export const formOf = (season: Season, team: number): Match[] =>
  season.matches.filter((m) => m.score && (m.home.id === team || m.away.id === team)).slice(-5);

export interface TableRow {
  place: number;
  team: MatchTeam;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  scored: number;
  conceded: number;
  points: number;
}

/**
 * The table, counted from the results: points, then goal difference, then goals. Points a
 * league took off a club are not in the source, so not in this. Empty before the first result.
 */
export function tableOf(season: Season): TableRow[] {
  const rows = new Map<number, TableRow>();
  const count = (team: MatchTeam, scored: number, conceded: number) => {
    const row = rows.get(team.id)!;
    row.played++;
    row.scored += scored;
    row.conceded += conceded;
    if (scored > conceded) row.won++;
    else if (scored < conceded) row.lost++;
    else row.drawn++;
    row.points = row.won * 3 + row.drawn;
  };
  for (const { home, away } of season.matches) {
    for (const team of [home, away]) {
      if (rows.has(team.id)) continue;
      rows.set(team.id, { place: 0, team, played: 0, won: 0, drawn: 0, lost: 0, scored: 0, conceded: 0, points: 0 });
    }
  }
  let any = false;
  for (const { home, away, score } of season.matches) {
    if (!score) continue;
    any = true;
    count(home, score[0], score[1]);
    count(away, score[1], score[0]);
  }
  if (!any) return [];
  return [...rows.values()]
    .sort(
      (a, b) =>
        b.points - a.points ||
        b.scored - b.conceded - (a.scored - a.conceded) ||
        b.scored - a.scored ||
        a.team.name.localeCompare(b.team.name),
    )
    .map((row, i) => ({ ...row, place: i + 1 }));
}

export interface CoveredTeam {
  league: ScoredLeague;
  team: ScoredTeam;
}

/** A team a reader follows, with its league's season. */
export interface TeamScores extends CoveredTeam {
  season: Season;
}

const teams: CoveredTeam[] = SCORED_LEAGUES.flatMap((league) => league.teams.map((team) => ({ league, team })));

/** A club's name without what only its formal one carries: "AFC Bournemouth", "Brighton and Hove Albion F.C.". */
const bare = (name: string) =>
  words(name)
    .filter((w) => !["fc", "afc", "and"].includes(w))
    .join(" ");

/** The covered team a reader follows by `name`, or null. */
export function teamFor(name: string): CoveredTeam | null {
  const asked = bare(name);
  return (asked && teams.find((t) => bare(t.team.name) === asked)) || null;
}

/** The covered team whose item on our Sports Teams list has this `d`, or null. */
export const teamOfItem = (item: string): CoveredTeam | null => teams.find((t) => t.team.item === item) ?? null;

/** "5th": where a team stands. */
export const ordinal = (n: number): string =>
  `${n}${["th", "st", "nd", "rd"][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] ?? "th"}`;

/** Whose the scores are, and the licence they come under: said wherever any is shown. */
export const SOURCE = { name: "OpenLigaDB", href: "https://www.openligadb.de/" };
export const LICENCE = { name: "ODbL", href: "https://opendatacommons.org/licenses/odbl/1-0/" };
