// @vitest-environment jsdom
/** What is asked for behind a link being reached for: the very reads its page makes, and never a conversation's. */
import { beforeEach, expect, it, vi } from "vitest";
import { nip19 } from "nostr-tools";

const PK = "a".repeat(64);
const NPUB = nip19.npubEncode(PK);
const api = vi.hoisted(() => ({
  getUserConnections: vi.fn(async () => ({ data: { items: [], next_cursor: null, total: 0 } })),
  getUserStats: vi.fn(async () => ({ data: null })),
}));
const warmProfile = vi.hoisted(() => vi.fn());
const session = vi.hoisted(() => ({ on: false }));
vi.mock("@/services/api", () => ({ apiClient: api }));
vi.mock("@/services/trustSignals", () => ({
  lookupTrustSignals: async () => ({ influence: 0.5, flagged: false }),
  hasSettledTrustSignals: () => true,
}));
vi.mock("@/hooks/useLiveProfile", () => ({ warmProfile }));
vi.mock("@/accounts/session", () => ({ activeHasSession: () => session.on }));
vi.mock("@/accounts/signing", () => ({ activeAccount: () => (session.on ? { pubkey: "b".repeat(64) } : undefined) }));
vi.mock("@/hooks/useActivePerspective", () => ({ getActivePerspective: () => "mywot" }));
vi.mock("@/lib/ownScores", () => ({ hasOwnScores: () => true }));

import { queryClient } from "@/lib/queryClient";
import { connectionListOptions } from "@/services/queries/connectionList";
import { prefetchSharePage } from "@/services/queries/sharePage";
import { warmLinkData } from "./linkData";

beforeEach(() => {
  queryClient.clear();
  vi.clearAllMocks();
  session.on = false;
});

it("asks for a person's profile once, though the row's own hover asked for it too", async () => {
  prefetchSharePage(queryClient, PK);
  warmLinkData(`/p/${NPUB}`);
  await vi.waitFor(() => expect(queryClient.isFetching()).toBe(0));
  expect(warmProfile).toHaveBeenCalledWith(PK, []);
  expect(api.getUserStats).toHaveBeenCalledOnce();
  expect(api.getUserConnections).toHaveBeenCalledOnce();
});

it("asks for the first page of a list under the key the page reads", async () => {
  warmLinkData(`/p/${NPUB}/followers`);
  await vi.waitFor(() => expect(queryClient.isFetching()).toBe(0));
  expect(api.getUserConnections).toHaveBeenCalledExactlyOnceWith(
    PK,
    "followed_by",
    expect.objectContaining({ limit: 20, order: "desc", tier: undefined, verified_only: true, house: true }),
  );
  const { queryKey } = connectionListOptions(PK, "followers", { myPov: false, tier: "all", order: "desc" });
  expect(queryClient.getQueryData(queryKey)?.pages).toHaveLength(1);
});

it("asks through the reader's own scores where the page would", async () => {
  session.on = true;
  warmLinkData(`/p/${NPUB}/following`);
  await vi.waitFor(() => expect(queryClient.isFetching()).toBe(0));
  expect(api.getUserConnections).toHaveBeenCalledExactlyOnceWith(
    PK,
    "following",
    expect.objectContaining({ house: false, verified_only: false }),
  );
});

it.each(["/messages/abc", "/t/trams", `/p/${NPUB}/hops`, `/p/${NPUB}/muters`, "/p/not-a-person", "/e/note1abc"])(
  "asks for nothing behind %s",
  (path) => {
    warmLinkData(path);
    expect(queryClient.isFetching()).toBe(0);
    expect(warmProfile).not.toHaveBeenCalled();
  },
);
