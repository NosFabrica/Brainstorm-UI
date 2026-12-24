// @vitest-environment jsdom
/**
 * The Network page's controls read in a reader's words and one trust language:
 * group pills say which way a relationship runs, the trust filters wear the
 * shared tier colours, and a line under the title says whose scores these are —
 * and the toggle on it changes which perspective the connections are asked for.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { TooltipProvider } from "@/components/ui/tooltip";
import { renderWithProviders } from "@/test/utils";
import { TRUST_TIER_COLORS } from "@/services/trustThreshold";

const ME = "f".repeat(64);
vi.mock("@/components/AppHeader", () => ({ AppHeader: () => null }));
vi.mock("@/components/Footer", () => ({ Footer: () => null }));
vi.mock("@/components/GlossBackground", () => ({ GlossBackground: () => null }));
vi.mock("@/components/DeferredSession", () => ({ DeferredSessionNotice: () => null }));
vi.mock("@/components/CalculatingNotice", () => ({ CalculatingNotice: () => null }));
vi.mock("@/hooks/useActiveAccountDisplay", () => ({ useActiveAccountDisplay: () => ({ pubkey: ME }) }));
vi.mock("@/hooks/useHasSession", () => ({ useHasSession: () => true }));
vi.mock("@/hooks/useTrustPresetSync", () => ({ useTrustPresetSync: () => ({ preset: "default", isLoading: false }) }));
vi.mock("@/hooks/useTierGranularity", () => ({ useTierGranularity: () => ["simple", () => {}] }));
vi.mock("@/hooks/useScoreDisplayMode", () => ({ useScoreDisplayMode: () => ["word", () => {}] }));
vi.mock("@/hooks/useSocialActions", () => ({
  useSocialActions: () => ({
    isFollowing: () => false,
    isMuted: () => false,
    listsLoading: false,
    follow: vi.fn(),
    unfollow: vi.fn(),
    mute: vi.fn(),
    unmute: vi.fn(),
  }),
}));
vi.mock("@/services/nostr", () => ({ fetchProfiles: async () => {}, eventStore: { getReplaceable: () => undefined } }));
vi.mock("@/services/api", () => ({
  apiClient: {
    getGrapeRankResult: async () => ({
      data: {
        internal_publication_status: "success",
        // tier → hops → count: 150 within three hops, 6 of them flagged.
        count_values: {
          high: { "1": 44 },
          low: { "2": 100 },
          low_and_reported_by_2_or_more_trusted_pubkeys: { "3": 6 },
        },
      },
    }),
    getUserByPubkey: async () => ({ data: null }),
    getUserStats: async () => ({ data: null }),
  },
  isAuthRedirecting: () => false,
}));

// The perspective store the account menu's toggle also writes: the test flips it.
let perspective: "mywot" | "nosfabrica" = "mywot";
const setPerspective = vi.fn((next: "mywot" | "nosfabrica") => {
  perspective = next;
});
vi.mock("@/hooks/useActivePerspective", () => ({
  useActivePerspective: () => [perspective, setPerspective],
  hasStoredPerspective: () => true,
}));
vi.mock("@/components/score/TrustScorePov", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  TrustScoreModal: () => null,
}));

// What the page asks the connections for, call by call.
const connectionsAsked = vi.fn();
// The rows a section answers with; by default none. Each perspective scores them its own way.
const PEER = "e".repeat(64);
const rows = vi.hoisted(() => ({ on: false, more: false, failed: false }));
const nextPageAsked = vi.fn();
const overview = vi.hoisted(() => ({ loading: false }));
// What each row was drawn with.
const cardTrust = vi.hoisted(() => new Map<string, unknown>());
vi.mock("@/components/network/NetworkProfileCard", () => ({
  NetworkProfileCard: ({ pk, trustScore }: { pk: string; trustScore?: number | null }) => {
    cardTrust.set(pk, trustScore);
    return <span data-testid={`card-${pk.slice(0, 8)}`}>{String(trustScore)}</span>;
  },
}));
vi.mock("@/hooks/useSelf", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  useSelfFlaggedCount: () => undefined,
  useSelfOverview: () => ({
    data: { data: { counts: { followed_by: 2, following: 1 } } },
    isLoading: overview.loading,
  }),
  useSelfStats: () => ({ data: undefined, isLoading: false }),
  useSelfConnections: (_pk: string, kind: string, opts: { enabled?: boolean; house?: boolean }) => {
    if (opts?.enabled) connectionsAsked(kind, opts.house);
    const items =
      rows.on && kind === "followed_by" && opts?.enabled ? [{ pubkey: PEER, influence: opts.house ? 0.1 : 0.9 }] : [];
    return {
      data: { pages: [{ data: { items, total: rows.more ? 500 : items.length } }] },
      isFetching: false,
      isLoading: false,
      isFetchingNextPage: false,
      isFetchNextPageError: rows.failed,
      fetchNextPage: () => nextPageAsked(),
      hasNextPage: rows.more,
    };
  },
}));

import NetworkPage from "./NetworkPage";
import { accountKey } from "@/lib/accountStorage";

function show() {
  return renderWithProviders(
    <TooltipProvider>
      <Router hook={memoryLocation({ path: "/network" }).hook}>
        <NetworkPage />
      </Router>
    </TooltipProvider>,
  );
}

beforeEach(() => {
  perspective = "mywot";
  Object.assign(rows, { on: false, more: false, failed: false });
  overview.loading = false;
  window.history.replaceState(null, "", "/network");
  cardTrust.clear();
  connectionsAsked.mockClear();
  nextPageAsked.mockClear();
  localStorage.setItem(accountKey("brainstorm_calc_completed", ME), "true");
});

describe("NetworkPage reach strip", () => {
  // The dashboard's "Your Network" card moved here: reach and health sit
  // above the filters, read from the same run the page already loads.
  it("shows the run's reach and health as a line under the title, above the filters", async () => {
    show();
    const strip = await screen.findByTestId("network-reach-strip");
    const perspective = screen.getByTestId("network-perspective");
    const filters = screen.getByTestId("card-network-filters");
    expect(perspective.compareDocumentPosition(strip) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(strip.compareDocumentPosition(filters) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(screen.getByTestId("card-network-filters")).queryByTestId("network-reach-strip")).toBeNull();
    expect(within(strip).getByTestId("network-reach-count")).toHaveTextContent("150");
    expect(within(strip).getByTestId("network-health-legend")).toHaveTextContent("Flagged 4%");
  });

  it("the page is titled for its reader, not as an explorer of data", async () => {
    show();
    const [header] = await screen.findAllByTestId("section-network-header");
    expect(header).toHaveTextContent("Your Network");
    expect(header).not.toHaveTextContent("Network Explorer");
  });
});

describe("NetworkPage controls", () => {
  it("group pills say which way the relationship runs", async () => {
    show();
    const graph = await screen.findByTestId("row-group-filters-graph");
    expect(within(graph).getByTestId("button-filter-followed_by")).toHaveTextContent("Follows you");
    expect(within(graph).getByTestId("button-filter-following")).toHaveTextContent("You follow");
    expect(within(graph).getByTestId("button-filter-muted_by")).toHaveTextContent("Muted you");
    expect(within(graph).getByTestId("button-filter-reporting")).toHaveTextContent("You reported");
  });

  it("the trust filters read Verified · Unknown · Flagged in the shared tier colours, with no drawn rings", async () => {
    show();
    const row = await screen.findByTestId("row-trust-filters");
    const labels = within(row)
      .getAllByRole("button")
      .map((b) => b.textContent?.trim());
    expect(labels).toEqual(["All", "Verified", "Unknown", "Flagged"]);
    expect(row.querySelector("svg circle")).toBeNull();
    // jsdom reports colours as rgb(); compare in that form.
    const rgb = (hex: string) => {
      const n = parseInt(hex.slice(1), 16);
      return `rgb(${n >> 16}, ${(n >> 8) & 255}, ${n & 255})`;
    };
    const dotOf = (key: string) =>
      (within(row).getByTestId(`button-trust-filter-${key}`).querySelector("span[aria-hidden]") as HTMLElement).style
        .backgroundColor;
    expect(dotOf("verified")).toBe(rgb(TRUST_TIER_COLORS.trusted));
    expect(dotOf("flagged")).toBe(rgb(TRUST_TIER_COLORS.flagged));
  });

  it("says whose scores these are — the switch itself lives in the account menu, not here", async () => {
    show();
    const line = await screen.findByTestId("network-perspective");
    expect(line).toHaveTextContent("Scores from your perspective · Default preset");
    expect(within(line).queryByTestId("pov-toggle")).toBeNull();
    expect(connectionsAsked).toHaveBeenCalledWith("followed_by", false);
  });

  it("follows the perspective chosen in the menu: Brainstorm's means the house view is asked for", async () => {
    perspective = "nosfabrica";
    show();
    const line = await screen.findByTestId("network-perspective");
    expect(line).toHaveTextContent("Scores from Brainstorm's perspective");
    expect(connectionsAsked).toHaveBeenCalledWith("followed_by", true);
  });
});

describe("NetworkPage scores", () => {
  it("shows each row the perspective's own score, and the other's after a switch", async () => {
    rows.on = true;
    const view = show();
    await screen.findByTestId(`card-${PEER.slice(0, 8)}`);
    expect(cardTrust.get(PEER)).toBe(0.9);

    perspective = "nosfabrica";
    view.rerender(
      <TooltipProvider>
        <Router hook={memoryLocation({ path: "/network" }).hook}>
          <NetworkPage />
        </Router>
      </TooltipProvider>,
    );
    await waitFor(() => expect(connectionsAsked).toHaveBeenCalledWith("followed_by", true));
    await waitFor(() => expect(cardTrust.get(PEER)).toBe(0.1));
  });
});

describe("NetworkPage opening", () => {
  it("shows the rows as soon as they are here, though the counts above are still on their way", async () => {
    rows.on = true;
    overview.loading = true;
    show();
    expect(await screen.findByTestId(`card-${PEER.slice(0, 8)}`)).toBeInTheDocument();
  });

  it.each([false, true])(
    "comes back to a page whose rows are still to load as loading, not blank (failed: %s)",
    async (failed) => {
      Object.assign(rows, { on: true, more: true, failed });
      window.history.replaceState({ bsPage: { page: 4 } }, "", "/network");
      show();
      await screen.findByTestId("card-network-filters");
      // One that couldn't be loaded isn't waited for.
      expect(screen.queryAllByTestId("grid-network-skeleton")).toHaveLength(failed ? 0 : 1);
    },
  );

  it("doesn't ask again and again for a page that fails", async () => {
    Object.assign(rows, { on: true, more: true, failed: true });
    const tree = () => (
      <TooltipProvider>
        <Router hook={memoryLocation({ path: "/network" }).hook}>
          <NetworkPage />
        </Router>
      </TooltipProvider>
    );
    const view = renderWithProviders(tree());
    await waitFor(() => expect(nextPageAsked).toHaveBeenCalled());
    // Each answer, a failure too, draws the page with a new query result.
    for (let i = 0; i < 5; i++) view.rerender(tree());
    expect(nextPageAsked).toHaveBeenCalledTimes(1);
  });

  it("comes back to the group it was left on, and opens a new visit on the first", async () => {
    const first = show();
    fireEvent.click(await screen.findByTestId("button-filter-muted_by"));
    await waitFor(() => expect(window.history.state?.bsPage?.group).toBe("muted_by"));
    first.unmount();

    connectionsAsked.mockClear();
    const again = show();
    await waitFor(() => expect(connectionsAsked).toHaveBeenCalledWith("muted_by", false));
    expect(connectionsAsked).not.toHaveBeenCalledWith("followed_by", false);
    again.unmount();

    connectionsAsked.mockClear();
    window.history.pushState(null, "", "/network");
    show();
    await waitFor(() => expect(connectionsAsked).toHaveBeenCalledWith("followed_by", false));
    expect(connectionsAsked).not.toHaveBeenCalledWith("muted_by", false);
  });
});
