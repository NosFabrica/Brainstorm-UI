// @vitest-environment jsdom
/** The thread says "Calculating your network" only when a run was actually queued. */
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const ME = "a".repeat(64);
const trigger = vi.fn(async (..._a: unknown[]): Promise<{ status: string }> => ({ status: "queued" }));

vi.mock("@/hooks/useHasSession", () => ({ useHasSession: () => true }));
vi.mock("@/hooks/useActiveAccountDisplay", () => ({ useActiveAccountDisplay: () => ({ pubkey: ME }) }));
vi.mock("@/hooks/useVerifiedNoFollows", () => ({ useVerifiedNoFollows: () => "has-follows" }));
vi.mock("@/hooks/useHasMywot", () => ({ useHasMywot: () => ({ hasMywot: false }) }));
vi.mock("@/hooks/useIsSearchObserver", () => ({ useIsSearchObserver: () => ({ isSearchObserver: false }) }));
vi.mock("@/hooks/useActivePerspective", () => ({ useActivePerspective: () => ["house", () => {}] }));
vi.mock("@/services/trustAnchor", () => ({ triggerScoringAndAnchor: (...a: unknown[]) => trigger(...a) }));
vi.mock("@/services/api", () => ({
  apiClient: new Proxy({}, { get: (_target, name) => async () => (name === "getTrustSignals" ? new Map() : null) }),
}));
vi.mock("@/services/nostr", async () => ({
  ...(await import("@/test/fakeNostr")).nostrReadDefaults,
  fetchEventsByFilter: async () => [],
  fetchFromSearchRelayByFilters: async () => [],
  fetchProfileMap: async () => new Map(),
}));
vi.mock("@/services/search", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/services/search")>()),
  fetchCommentsByAddress: async () => [
    {
      id: "c".repeat(64),
      kind: 1111,
      pubkey: "c".repeat(64),
      created_at: 1_700_000_000,
      content: "A reply",
      sig: "",
      tags: [["E", "e".repeat(64)]],
    },
  ],
}));

import { EventThread } from "./EventThread";

async function confirmCalculate() {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <EventThread eventId={"e".repeat(64)} authorNpub="npub1author" relayHints={[]} />
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByTestId("thread-calc-wot"));
  fireEvent.click(await screen.findByTestId("button-thread-calc-confirm"));
}

describe("calculating from a thread", () => {
  it("a queued run shows Calculating", async () => {
    await confirmCalculate();
    await waitFor(() => expect(screen.getByTestId("thread-filter-unlock")).toHaveTextContent(/Calculating/));
  });

  it("a run that didn't start shows no Calculating", async () => {
    trigger.mockResolvedValue({ status: "tooRecent" });
    await confirmCalculate();
    await waitFor(() => expect(trigger).toHaveBeenCalled());
    await Promise.resolve();
    expect(screen.getByTestId("thread-filter-unlock")).not.toHaveTextContent(/Calculating/);
  });
});
