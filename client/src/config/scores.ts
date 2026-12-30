/**
 * The leagues whose results and fixtures the app shows (lib/scores), from scores.config.json:
 * which of OpenLigaDB's leagues each is, and which item of our own lists each of its teams is.
 */
import raw from "./scores.config.json";

export interface ScoredTeam {
  /** The source's number for it. */
  id: number;
  /** The `d` of its item on our Sports Teams list. */
  item: string;
  /** The name people write. */
  name: string;
  /** Three letters, where a crest would be. */
  code: string;
}

export interface ScoredLeague {
  /** What the source calls it in an address. */
  source: string;
  name: string;
  /** The `d` of its item on our Sports Leagues list. */
  item: string;
  teams: ScoredTeam[];
}

export const SCORED_LEAGUES: readonly ScoredLeague[] = raw.leagues;
