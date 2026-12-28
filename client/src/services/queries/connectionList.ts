/**
 * The people a profile's lists show (`/p/:id/followers` and its siblings), as
 * query options shared by the page and by whatever fetches it ahead of a visit
 * (services/linkData): a prefetch under any other key is a request the page
 * then makes again.
 */
import { infiniteQueryOptions, type InfiniteData, type QueryClient } from "@tanstack/react-query";
import { activeAccount } from "@/accounts/signing";
import { activeHasSession } from "@/accounts/session";
import { getActivePerspective } from "@/hooks/useActivePerspective";
import { hasOwnScores } from "@/lib/ownScores";
import { apiClient } from "@/services/api";
import type { GraphEntry } from "@/services/graphHelpers";
import { topFollowersKey, type TopFollowers } from "@/services/queries/userReads";

/** The address's last word, what it asks for, and whether only verified accounts count. */
export const CONNECTION_LISTS = {
  followers: { kind: "followed_by", verifiedOnly: true },
  following: { kind: "following", verifiedOnly: false },
  muters: { kind: "muted_by", verifiedOnly: true },
  reporters: { kind: "reported_by", verifiedOnly: true },
} as const;
export type ConnectionListType = keyof typeof CONNECTION_LISTS;
export const isConnectionList = (type: string): type is ConnectionListType => Object.hasOwn(CONNECTION_LISTS, type);

export type ConnectionTierFilter = "all" | "high" | "medium_high" | "medium" | "medium_low";
export interface ConnectionView {
  /** The reader's own scores rather than the house's. */
  myPov: boolean;
  tier: ConnectionTierFilter;
  order: "desc" | "asc";
}
export interface ConnectionPage {
  items: GraphEntry[];
  next_cursor: string | null;
}

const PAGE = 20;

/** One page of the list; `limit` is the reader's page unless a search reads it whole. */
export async function fetchConnectionPage(
  pubkey: string,
  type: ConnectionListType,
  { myPov, tier, order }: ConnectionView,
  cursor?: string,
  limit = PAGE,
): Promise<ConnectionPage> {
  const { kind, verifiedOnly } = CONNECTION_LISTS[type];
  const res = await apiClient.getUserConnections(pubkey, kind, {
    limit,
    cursor,
    order,
    tier: tier === "all" ? undefined : tier,
    verified_only: verifiedOnly,
    house: !myPov,
  });
  return {
    items: (res?.data?.items ?? []) as GraphEntry[],
    next_cursor: (res?.data?.next_cursor ?? null) as string | null,
  };
}

export function connectionListOptions(
  pubkey: string,
  type: ConnectionListType,
  { myPov, tier, order }: ConnectionView,
) {
  return infiniteQueryOptions({
    // Whose scores is the fifth part: a preset change re-asks the reader's own by it (useTrustPresetSync).
    queryKey: ["share-conn", pubkey, CONNECTION_LISTS[type].kind, type, myPov, tier, order] as const,
    queryFn: ({ pageParam }) => fetchConnectionPage(pubkey, type, { myPov, tier, order }, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.next_cursor ?? undefined,
    staleTime: 5 * 60_000,
    retry: false,
  });
}

/**
 * The top of someone's followers as their profile already has it (its "Followed
 * by" row), to show while the list itself is asked for. Only where the list
 * would open on those very people: verified followers, the most trusted first,
 * unfiltered, by the same scores.
 */
export function followersFromProfile(
  queryClient: QueryClient,
  pubkey: string,
  type: ConnectionListType,
  { myPov, tier, order }: ConnectionView,
): InfiniteData<ConnectionPage, string | undefined> | undefined {
  if (type !== "followers" || tier !== "all" || order !== "desc") return undefined;
  const key = topFollowersKey(pubkey, myPov ? "viewer" : "house");
  const items = queryClient.getQueryData<TopFollowers>(key)?.items;
  return items?.length ? { pages: [{ items, next_cursor: null }], pageParams: [undefined] } : undefined;
}

/** How the page opens for whoever is here now: the choice it makes with hooks, read outside React. */
export function openingView(): ConnectionView {
  const myPov = activeHasSession() && hasOwnScores(activeAccount()?.pubkey) && getActivePerspective() === "mywot";
  return { myPov, tier: "all", order: "desc" };
}
