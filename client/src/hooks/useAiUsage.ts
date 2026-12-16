import { useQuery } from "@tanstack/react-query";
import { useHasSession } from "@/hooks/useHasSession";
// Imported directly, not through the `@/services/api` barrel: only lazy pages
// (Settings, the front page) need it, and the barrel ships in the entry chunk (LAZY_ONLY).
import { aiUsageApi } from "@/services/api/aiUsage";
import { normalizeAiUsage, type AiUsage } from "@/lib/aiUsage";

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
