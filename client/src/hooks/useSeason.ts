import { useQuery } from "@tanstack/react-query";
import type { ScoredLeague } from "@/config/scores";
import { seasonOf } from "@/lib/scores/season";
import { fetchSeason } from "@/services/scores";

/** As long as our origin keeps an answer (nginx `/openligadb/`). */
const KEPT_MS = 5 * 60_000;

/**
 * A league's season for a page that shows its scores: an HTTP read, so react-query (ADR 0005).
 * Asked again while the page is looked at, so a match that ends shows its result.
 * `now` is when it was last asked, in seconds: what has started and what is next go by it.
 */
export function useSeason(league: ScoredLeague | null) {
  const year = seasonOf(Date.now() / 1000);
  const asked = useQuery({
    queryKey: ["scores", league, year],
    queryFn: async ({ signal }) => {
      const season = await fetchSeason(league!, Date.now() / 1000, signal);
      // Thrown, so an answer already held stays on show.
      if (!season) throw new Error("The scores didn't load.");
      return season;
    },
    enabled: !!league,
    staleTime: KEPT_MS,
    refetchInterval: KEPT_MS,
    refetchOnWindowFocus: true,
  });
  return {
    season: asked.data ?? null,
    now: Math.max(asked.dataUpdatedAt, asked.errorUpdatedAt) / 1000,
    loading: asked.isLoading,
    failed: asked.isError && !asked.data,
    retry: () => void asked.refetch(),
  };
}
