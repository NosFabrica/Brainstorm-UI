import { useCallback, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useScoringStatus } from "@/hooks/useScoringStatus";
import { hasOwnScores } from "@/lib/ownScores";
import { readerScoresOptions } from "@/services/readerScores";

/**
 * People's scores from the reader's own web of trust, the house's until they have one
 * (services/readerScores). undefined while loading; null when unrated, flagged, or not to be had.
 */
export function useReaderScores(me: string, pubkeys: readonly string[]): (pk: string) => number | null | undefined {
  const { isReady, isLoading } = useScoringStatus();
  const own = isReady || hasOwnScores(me);
  // On a new device, whether they have their own is only known once the server has said.
  const known = own || !isLoading;
  const key = [...pubkeys].sort().join(",");
  const asked = useMemo(() => (known && key ? key.split(",") : []), [known, key]);
  const { data, isError, isPlaceholderData } = useQuery(readerScoresOptions(me, own, asked));
  return useCallback(
    (pk: string) => {
      const score = asked.length ? data?.get(pk) : undefined;
      // Nobody is kept out of sight because the server couldn't be reached.
      return score === undefined && isError && !isPlaceholderData ? null : score;
    },
    [asked, data, isError, isPlaceholderData],
  );
}
