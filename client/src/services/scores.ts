/**
 * Results and fixtures from OpenLigaDB, for a team's page and the Observer's "Your teams".
 *
 * Asked of our own origin (`GET /openligadb/<league>/<season>`), which nginx proxies and keeps
 * five minutes for everybody, never of OpenLigaDB from the person's browser: the link-preview
 * rule (services/unfurl), and the source's own wish. In development Vite proxies the same path.
 * A whole league is asked for, so not even our origin is told which team it was for.
 */
import type { ScoredLeague } from "@/config/scores";
import { readSeason, seasonOf, teamFor, type CoveredTeam, type Season, type TeamScores } from "@/lib/scores/season";

/** How long a page or a print waits for scores before it goes on without. */
const TIMEOUT_MS = 8000;

/** `league`'s season at `now` (seconds); null when the source doesn't answer, or not with one. */
export async function fetchSeason(league: ScoredLeague, now: number, signal?: AbortSignal): Promise<Season | null> {
  const controller = new AbortController();
  const stop = () => controller.abort();
  const timer = setTimeout(stop, TIMEOUT_MS);
  signal?.addEventListener("abort", stop, { once: true });
  try {
    if (signal?.aborted) return null;
    const res = await fetch(`/openligadb/${league.source}/${seasonOf(now)}`, {
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const asked = Date.parse(res.headers.get("X-Asked-At") ?? "") / 1000;
    return readSeason(await res.json(), league, Number.isFinite(asked) ? asked : null);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", stop);
  }
}

/** The seasons of the covered teams among `names`, in the order they are followed. */
export async function scoresFor(names: readonly string[], now: number, signal?: AbortSignal): Promise<TeamScores[]> {
  const followed = names.map(teamFor).filter((t): t is CoveredTeam => t !== null);
  const seasons = new Map(
    [...new Set(followed.map((t) => t.league))].map((league) => [league, fetchSeason(league, now, signal)]),
  );
  const scores = await Promise.all(followed.map(async (t) => ({ ...t, season: await seasons.get(t.league)! })));
  return scores.filter((s): s is TeamScores => s.season !== null);
}
