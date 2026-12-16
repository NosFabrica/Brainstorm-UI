// @vitest-environment jsdom
/**
 * The Growth tab: who's new and who's engaged in the dashboard's range, for
 * the team's glance and for outreach — from the year's run records, the
 * house lens's scores and nothing more.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { nip19 } from "nostr-tools";

const A = "a".repeat(64);
const B = "b".repeat(64);
const C = "c".repeat(64);
const D = "d".repeat(64);
const OBSERVER = "0".repeat(64);
const copied = vi.hoisted(() => vi.fn(async () => true));
vi.mock("@/lib/clipboard", () => ({ dialogOf: () => null, copyToClipboard: copied }));
vi.mock("@/services/trustSource", () => ({ resolveHouseObserver: async () => OBSERVER }));
// The house lens's ranks, as the store holds them (hooks/useLensRanks).
vi.mock("@/hooks/useLensRanks", () => ({
  useAuthorRanks: () => ({
    ranks: new Map([
      [A, 42],
      [C, 10],
    ]),
    source: "house",
    pending: false,
  }),
}));

import { GrowthCard } from "./GrowthCard";

const NOW = Date.now();
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const at = (ms: number) => new Date(ms).toISOString();
const run = (pubkey: string, ms: number, trigger_source = "manual") => ({
  pubkey,
  created_at: at(ms),
  updated_at: at(ms),
  status: "success",
  trigger_source,
});
const records = [
  run(A, NOW - 2 * HOUR), // new today
  run(B, NOW - 40 * DAY),
  run(B, NOW - 3 * HOUR, "scheduled"), // scheduled only
  run(C, NOW - 5 * DAY),
  run(C, NOW - 4 * HOUR), // self-triggered today
  run(D, NOW - 30 * DAY), // dormant
  run(OBSERVER, NOW - HOUR, "periodic"),
];

const opened = vi.fn();
function renderCard(range: "24h" | "7d" = "24h") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <GrowthCard
        records={records}
        range={range}
        isLoading={false}
        profiles={
          new Map([
            [A, { name: "Riverdev" }],
            [C, { name: "Lakebuilder" }],
          ])
        }
        tiers={
          new Map([
            [A, "Free"],
            [B, "Priority"],
            [C, "Free"],
            [D, "Priority"],
          ])
        }
        signupClients={
          new Map([
            [A, "nostria.app"],
            [B, "Brainstorm"],
            [C, null],
          ])
        }
        onOpenPerson={opened}
      />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  copied.mockClear();
  opened.mockClear();
});

describe("GrowthCard", () => {
  it("counts the segments, the system observer aside, without icons", async () => {
    renderCard();
    await waitFor(() => expect(screen.getByTestId("growth-segment-fresh")).toHaveTextContent("1"));
    expect(screen.getByTestId("growth-segment-selfTriggered")).toHaveTextContent("1");
    expect(screen.getByTestId("growth-segment-scheduledOnly")).toHaveTextContent("1");
    expect(screen.getByTestId("growth-segment-dormant")).toHaveTextContent("1");
    expect(screen.getByTestId("growth-segments").querySelector("svg")).toBeNull();
    expect(screen.queryByText(nip19.npubEncode(OBSERVER).slice(0, 12), { exact: false })).toBeNull();
  });

  it("splits the new people by the client they signed up from", async () => {
    renderCard("7d");
    const split = await screen.findByTestId("growth-new-by-client");
    await waitFor(() => expect(split).toHaveTextContent("nostria.app 1"));
    expect(split).toHaveTextContent("Unidentified app 1");
    expect(split).not.toHaveTextContent("Brainstorm");
  });

  it("opens on the new people, named with their house score, and copies them as npubs", async () => {
    renderCard();
    const list = await screen.findByTestId("growth-list");
    await waitFor(() => expect(within(list).getByText("Riverdev")).toBeInTheDocument());
    await waitFor(() => expect(within(list).getByTestId(`growth-score-${A}`)).toHaveTextContent("42"));

    fireEvent.click(screen.getByTestId("button-copy-npubs"));
    await waitFor(() => expect(copied).toHaveBeenCalledWith(nip19.npubEncode(A), expect.anything()));
  });

  it("switches segments, telling self and scheduled runs apart", async () => {
    renderCard();
    fireEvent.click(await screen.findByTestId("growth-segment-scheduledOnly"));
    const list = screen.getByTestId("growth-list");
    await waitFor(() => expect(within(list).getByTestId(`growth-runs-${B}`)).toHaveTextContent(/0 self/));
    expect(within(list).getByTestId(`growth-runs-${B}`)).toHaveTextContent(/1 sched/);

    fireEvent.click(screen.getByTestId("growth-segment-dormant"));
    await waitFor(() => expect(within(list).getByTestId(`growth-runs-${D}`)).toBeInTheDocument());
    fireEvent.click(screen.getByTestId("button-copy-npubs"));
    await waitFor(() => expect(copied).toHaveBeenLastCalledWith(nip19.npubEncode(D), expect.anything()));
  });

  it("narrows the shown segment by name or npub, and copies what's left", async () => {
    renderCard("7d"); // New: A and C
    const list = await screen.findByTestId("growth-list");
    await waitFor(() => expect(within(list).getAllByTestId(/^growth-runs-/)).toHaveLength(2));

    fireEvent.change(screen.getByTestId("input-growth-search"), { target: { value: "lake" } });
    await waitFor(() => expect(within(list).getAllByTestId(/^growth-runs-/)).toHaveLength(1));
    expect(within(list).getByText("Lakebuilder")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("button-copy-npubs"));
    await waitFor(() => expect(copied).toHaveBeenLastCalledWith(nip19.npubEncode(C), expect.anything()));

    fireEvent.change(screen.getByTestId("input-growth-search"), {
      target: { value: nip19.npubEncode(A).slice(0, 20) },
    });
    await waitFor(() => expect(within(list).getByText("Riverdev")).toBeInTheDocument());
  });

  it("crosses a segment with tier and with Brainstorm's score", async () => {
    renderCard("7d"); // New: A (Free, 42) and C (Free, 10); Dormant: D (Priority, unscored)
    const rows = () => within(screen.getByTestId("growth-list")).queryAllByTestId(/^growth-runs-/);
    await waitFor(() => expect(screen.getByTestId(`growth-score-${A}`)).toHaveTextContent("42"));

    fireEvent.change(screen.getByTestId("select-growth-tier"), { target: { value: "Priority" } });
    await waitFor(() => expect(rows()).toHaveLength(0));
    fireEvent.click(screen.getByTestId("growth-segment-dormant"));
    await waitFor(() => expect(screen.getByTestId(`growth-runs-${D}`)).toBeInTheDocument());

    fireEvent.change(screen.getByTestId("select-growth-tier"), { target: { value: "" } });
    fireEvent.change(screen.getByTestId("select-growth-scored"), { target: { value: "unscored" } });
    await waitFor(() => expect(screen.getByTestId(`growth-runs-${D}`)).toBeInTheDocument());
    fireEvent.click(screen.getByTestId("growth-segment-fresh"));
    await waitFor(() => expect(rows()).toHaveLength(0));
  });

  it("sorts by a column on click, newest last run by default", async () => {
    renderCard("7d"); // New: C ran 4h ago, A 2h ago
    const list = await screen.findByTestId("growth-list");
    const order = () =>
      within(list)
        .getAllByTestId(/^growth-runs-/)
        .map((el) => el.getAttribute("data-testid"));
    await waitFor(() => expect(order()).toEqual([`growth-runs-${A}`, `growth-runs-${C}`]));

    fireEvent.click(screen.getByTestId("sort-growth-score"));
    await waitFor(() => expect(order()).toEqual([`growth-runs-${A}`, `growth-runs-${C}`]));
    fireEvent.click(screen.getByTestId("sort-growth-score"));
    await waitFor(() => expect(order()).toEqual([`growth-runs-${C}`, `growth-runs-${A}`]));
    fireEvent.click(screen.getByTestId("sort-growth-first-run"));
    await waitFor(() => expect(order()).toEqual([`growth-runs-${A}`, `growth-runs-${C}`]));
  });

  it("opens a person on click", async () => {
    renderCard();
    const list = await screen.findByTestId("growth-list");
    fireEvent.click(await within(list).findByText("Riverdev"));
    expect(opened).toHaveBeenCalledWith(A);
  });

  it("says how long a dormant person has been quiet, and whether they ever came back", async () => {
    renderCard("7d"); // Dormant: D, one run 30 days ago, nothing since
    fireEvent.click(await screen.findByTestId("growth-segment-dormant"));
    const row = await screen.findByTestId(`growth-runs-${D}`);
    expect(row.closest("tr")).toHaveTextContent(/quiet 30d/i);
    expect(row.closest("tr")).toHaveTextContent(/never came back/i);
    expect(screen.getByTestId("growth-meaning")).toHaveTextContent(/not since/i);
  });

  it("offers each person a menu: copy, open, and the outreach that's coming", async () => {
    renderCard();
    const list = await screen.findByTestId("growth-list");
    await userEvent.click(within(list).getByTestId(`growth-menu-${A}`));
    expect(opened).not.toHaveBeenCalled();

    const menu = await screen.findByRole("menu");
    for (const soon of ["Support DM", "Product update", "Priority offer", "Win-back"]) {
      const item = within(menu).getByText(soon).closest("[role=menuitem]")!;
      expect(item).toHaveAttribute("aria-disabled", "true");
      expect(item).toHaveTextContent(/soon/i);
    }
    await userEvent.click(within(menu).getByTestId("growth-action-copy"));
    await waitFor(() => expect(copied).toHaveBeenLastCalledWith(nip19.npubEncode(A), expect.anything()));

    await userEvent.click(within(list).getByTestId(`growth-menu-${A}`));
    await userEvent.click(await screen.findByTestId("growth-action-open"));
    expect(opened).toHaveBeenCalledWith(A);
  });
});
