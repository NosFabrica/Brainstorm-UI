import { useQuery, useInfiniteQuery, keepPreviousData } from "@tanstack/react-query";
import { apiClient } from "@/services/api";
import { useHasSession } from "@/hooks/useHasSession";
import { flaggedCountOptions, historyOptions, overviewOptions, statsOptions } from "@/services/queries/userReads";

type ConnectionKind = "followed_by" | "following" | "muted_by" | "muting" | "reported_by" | "reporting" | "flagged";

/** The most the server gives at once: a reader back on a far page is caught up in the fewest asks. */
const PAGE_LIMIT = 200;

/**
 * `house`: Brainstorm's perspective (an unauthenticated read) rather than the reader's own.
 * The same entry as anyone else's overview of this person (services/queries/userReads).
 */
export function useSelfOverview(pubkey: string | undefined, opts?: { house?: boolean }) {
  return useQuery({ ...overviewOptions(pubkey ?? "", opts?.house ? "house" : "viewer"), enabled: !!pubkey });
}

/** How many people around the reader are flagged; undefined until it is known (slow on a large account). */
export function useSelfFlaggedCount(pubkey: string | undefined, opts?: { house?: boolean; enabled?: boolean }) {
  return useQuery({
    ...flaggedCountOptions(pubkey ?? "", opts?.house ? "house" : "viewer"),
    enabled: !!pubkey && (opts?.enabled ?? true),
  }).data;
}

export function useSelfHistory(pubkey: string | undefined) {
  const hasSession = useHasSession();

  return useQuery({
    ...historyOptions(pubkey),
    // `/user/history` is auth-required; an Account can be active with no
    // Session, and firing anyway means authenticatedFetch → 401 → storage wipe
    // + hard-redirect to "/". Require a real session token.
    enabled: !!pubkey && hasSession,
  });
}

export function useSelfStats(pubkey: string | undefined, opts?: { house?: boolean }) {
  return useQuery({ ...statsOptions(pubkey ?? "", opts?.house ? "house" : "viewer"), enabled: !!pubkey });
}

// Backend tier names match the GR result writer's count_values keys.
type Tier = "high" | "medium_high" | "medium" | "medium_low" | "low" | "low_and_reported_by_2_or_more_trusted_pubkeys";

export function useSelfConnections(
  pubkey: string | undefined,
  kind: ConnectionKind,
  opts?: {
    enabled?: boolean;
    order?: "asc" | "desc";
    tier?: Tier;
    verifiedOnly?: boolean;
    withTotal?: boolean;
    /** Brainstorm's perspective (an unauthenticated read) rather than the reader's own. */
    house?: boolean;
  },
) {
  const order: "asc" | "desc" = opts?.order ?? "desc";
  const house = opts?.house ?? false;
  const tier = opts?.tier;
  const verifiedOnly = opts?.verifiedOnly ?? false;
  const withTotal = opts?.withTotal ?? false;
  const query = useInfiniteQuery({
    queryKey: ["/user/connections", pubkey, kind, order, tier ?? null, verifiedOnly, withTotal, house],
    queryFn: ({ pageParam }) =>
      apiClient.getUserConnections(pubkey!, kind, {
        limit: PAGE_LIMIT,
        cursor: pageParam as string | undefined,
        order,
        tier,
        verified_only: verifiedOnly,
        // `total` is only needed once for the pager — request it on the first
        // page only; cursor pages reuse pages[0].data.total.
        with_total: withTotal && !pageParam,
        house,
      }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage: ConnectionsPage) => lastPage?.data?.next_cursor ?? undefined,
    enabled: !!pubkey && (opts?.enabled ?? false),
    staleTime: 60_000,
    // Filter values live in the queryKey, so changing a filter spawns a new
    // query. Without this, `data` goes undefined and the list flashes empty
    // ("No matches found") until the request returns. keepPreviousData holds
    // the prior filter's results on screen during the refetch; `isPlaceholderData`
    // lets the UI dim them. See NetworkPage list-render gate.
    placeholderData: keepPreviousData,
  });

  return query;
}

export type ConnectionItem = {
  pubkey: string;
  influence: number | null;
  trusted_reporters: number | null;
  /** The bucket the server tiered this row into, under the observer's preset. */
  tier: Tier | null;
};

type ConnectionsPage = { data?: { items?: ConnectionItem[]; next_cursor?: string | null } };

export function flattenConnections(pages: ConnectionsPage[] | undefined): ConnectionItem[] {
  if (!pages) return [];
  const out: ConnectionItem[] = [];
  for (const page of pages) {
    const items = page?.data?.items ?? [];
    for (const it of items) out.push(it);
  }
  return out;
}
