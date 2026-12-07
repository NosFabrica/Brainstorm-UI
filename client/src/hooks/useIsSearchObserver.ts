import { useEffect, useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useActiveAccountDisplay } from "@/hooks/useActiveAccountDisplay";
import { useHasMywot } from "@/hooks/useHasMywot";
import { useTrustProviderList } from "@/hooks/useTrustProviderStatus";
import { isSearchObserverOnRelay } from "@/services/searchObserver";

/**
 * Whether the search relay can rank through the Active Account ("search
 * observer"): a profile comes back through its lens. `false` in Anonymous browsing,
 * without an assistant, while loading, or on error. `useCanSearchMywot` stands
 * the Account's last confirmed answer in for it while loading, so a reload
 * doesn't search through the house first; a first visit still waits for the
 * relay to confirm.
 *
 * A "yes" holds for the session (ranks don't vanish on their own); a "no" is re-asked, so
 * My-WoT turns on as the relay finishes projecting — after a minute, then five, then every
 * fifteen. A projection that hasn't landed in the first few minutes is not landing in the
 * next one, and asking every minute forever was a relay probe per minute per signed-in tab
 * for anyone whose assistant the relay never ranks. A changed or removed 10040 re-asks at once.
 */
const NOT_YET_MS = [60_000, 5 * 60_000, 15 * 60_000];

/** How long a "no" stands, by how many answers this query has had. */
function notYetMs(answers: number): number {
  return NOT_YET_MS[Math.min(Math.max(answers, 1), NOT_YET_MS.length) - 1];
}

export function useIsSearchObserver(): {
  isSearchObserver: boolean;
  isLoading: boolean;
  known: boolean;
  /** When the relay last answered (ms); 0 before it has. */
  checkedAt: number;
} {
  const pubkey = useActiveAccountDisplay()?.pubkey;
  const mywot = useHasMywot();
  const enabled = !!pubkey && !!mywot.taPubkey;
  // The answers counted for the backoff start again from a changed 10040: the relay projects
  // the new list from scratch, so its first "no" stands a minute again, not fifteen.
  const answersBefore = useRef(0);
  // Another account or assistant is another query, counting from zero.
  useEffect(() => {
    answersBefore.current = 0;
  }, [pubkey, mywot.taPubkey]);
  const query = useQuery({
    // taPubkey: gaining an assistant must refetch, since without one the query is disabled.
    queryKey: ["search-observer", pubkey, mywot.taPubkey],
    // eslint-disable-next-line no-restricted-syntax -- relay probe
    queryFn: () => isSearchObserverOnRelay(pubkey!),
    enabled,
    staleTime: (q) => (q.state.data === true ? Infinity : notYetMs(q.state.dataUpdateCount - answersBefore.current)),
    refetchInterval: (q) => (q.state.data === true ? false : notYetMs(q.state.dataUpdateCount - answersBefore.current)),
  });

  // Only a change from a known list: a first list arriving is covered by the "no" polling.
  const queryClient = useQueryClient();
  const listId = useTrustProviderList(enabled ? pubkey : null).event?.id;
  const lastListId = useRef(listId);
  useEffect(() => {
    if (lastListId.current && lastListId.current !== listId) {
      answersBefore.current =
        queryClient.getQueryState(["search-observer", pubkey, mywot.taPubkey])?.dataUpdateCount ?? 0;
      void queryClient.invalidateQueries({ queryKey: ["search-observer", pubkey] });
    }
    lastListId.current = listId;
  }, [listId, pubkey, mywot.taPubkey, queryClient]);

  // No check without an assistant: until `/user/history` answers, this is loading too.
  if (!enabled)
    return {
      isSearchObserver: false,
      isLoading: !!pubkey && mywot.isLoading,
      known: !!pubkey && mywot.known,
      checkedAt: 0,
    };
  return {
    isSearchObserver: query.data === true,
    isLoading: query.isPending,
    /** The relay has answered — `isSearchObserver` is only a default before that. */
    known: query.isSuccess,
    checkedAt: query.dataUpdatedAt,
  };
}
