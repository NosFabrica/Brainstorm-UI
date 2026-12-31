import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useHasSession } from "@/hooks/useHasSession";
// Imported directly, not through the `@/services/api` barrel: only lazy pages
// (Settings, the front page) need it, and the barrel ships in the entry chunk (LAZY_ONLY).
import { aiUsageApi } from "@/services/api/aiUsage";
import { normalizeAiActivity, normalizeAiUsage, type AiActivity, type AiUsage } from "@/lib/aiUsage";

/**
 * The signed-in reader's AI usage, for the meter in Settings › Billing and the front page's schedule.
 *
 * `usage` is null both while nothing is known and when this server has no AI
 * gateway (`available: false`, its 404): the meter is then not shown at all.
 * Gated on `useHasSession()`, like the subscription read, so it never fires for
 * someone without a Session.
 */
export function useAiUsage(): {
  usage: AiUsage | null;
  /** False once the server said it has no AI gateway. */
  available: boolean;
  isLoading: boolean;
  /** The read failed and there is no earlier answer to show. */
  isError: boolean;
  /** A read is out, a first one or one asked for again. */
  isFetching: boolean;
  refetch: () => void;
} {
  const signedIn = useHasSession();
  const query = useQuery({
    queryKey: ["/user/aiUsage"],
    queryFn: async () => {
      const raw = await aiUsageApi.getAiUsage();
      return raw === null ? null : normalizeAiUsage(raw);
    },
    enabled: signedIn,
    // Usage moves with each print the Observer makes, so a minute is fresh
    // enough; the focus refetch catches someone coming back to the tab.
    staleTime: 60_000,
    refetchOnWindowFocus: true,
    retry: 1,
  });
  return {
    usage: query.data ?? null,
    available: query.data !== null,
    isLoading: signedIn && query.isPending,
    isError: signedIn && query.isError && query.data === undefined,
    isFetching: signedIn && query.isFetching,
    refetch: () => void query.refetch(),
  };
}

/**
 * What the reader's tokens were spent on lately, newest first. Asked for only where the server says
 * what they were spent on at all (`on`: the usage has a split). `lines` is empty while nothing is
 * known, on a server that keeps no such list, and when the read failed: the split stands without it.
 */
export function useAiActivity(on: boolean): {
  lines: AiActivity[];
  hasOlder: boolean;
  isFetchingOlder: boolean;
  fetchOlder: () => void;
} {
  const signedIn = useHasSession();
  const query = useInfiniteQuery({
    queryKey: ["/user/aiUsage/activity"],
    queryFn: ({ pageParam }) => aiUsageApi.getAiActivity(pageParam),
    initialPageParam: 1,
    getNextPageParam: (last) => last?.older ?? undefined,
    select: (data) => normalizeAiActivity(data.pages.flatMap((page) => page?.lines ?? [])),
    enabled: signedIn && on,
    staleTime: 60_000,
    retry: 1,
  });
  return {
    lines: query.data ?? [],
    hasOlder: query.hasNextPage,
    isFetchingOlder: query.isFetchingNextPage,
    fetchOlder: () => void query.fetchNextPage(),
  };
}
