/**
 * What the reader's own web of trust says of people, for what is sorted by it (their notifications).
 * Until they have scores of their own, Brainstorm's house scores stand in: the rings on every list
 * read those always (services/trustSignals), these only then.
 */
import { queryOptions } from "@tanstack/react-query";
import { apiClient } from "@/services/api";

export const READER_SCORES_BASE = "/user/trustSignals/reader";
/** The most the server is asked about at once. */
const MAX_BATCH = 500;

/** A Verification Score 0–1 each; null for someone unrated, or flagged, whose score counts for nothing. */
export async function readerScores(pubkeys: readonly string[], own: boolean): Promise<Map<string, number | null>> {
  const scores = new Map<string, number | null>();
  const batches: string[][] = [];
  for (let i = 0; i < pubkeys.length; i += MAX_BATCH) batches.push(pubkeys.slice(i, i + MAX_BATCH));
  await Promise.all(
    batches.map(async (batch) => {
      const found = await (own ? apiClient.getMyTrustSignals(batch) : apiClient.getTrustSignals(batch));
      if (!found) throw new Error("Couldn't load the trust scores.");
      for (const pk of batch) {
        const said = found.get(pk);
        scores.set(pk, said && !said.flagged ? said.influence : null);
      }
    }),
  );
  return scores;
}

/** `pubkeys` sorted by the caller, so the same people are one ask. */
export function readerScoresOptions(me: string, own: boolean, pubkeys: readonly string[]) {
  return queryOptions({
    queryKey: [READER_SCORES_BASE, me, own, pubkeys] as const,
    queryFn: () => readerScores(pubkeys, own),
    enabled: !!me && pubkeys.length > 0,
    staleTime: 5 * 60_000,
    retry: 1,
    // Not reached: asked again while someone waits on it.
    refetchInterval: (query) => (query.state.status === "error" ? 60_000 : false),
    // One more person to ask about doesn't unsettle those already placed.
    placeholderData: (before, query) => (query?.queryKey[1] === me && query.queryKey[2] === own ? before : undefined),
  });
}
