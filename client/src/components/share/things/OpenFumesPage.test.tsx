// @vitest-environment jsdom
/**
 * An OpenFumes record's page and card draw what the spec says a reader should
 * see: a stale price dimmed with its age, an expired one a dash, a pump that
 * charged something else, the station on OpenStreetMap, and the people a claim
 * or a key move passes between.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, screen, within } from "@testing-library/react";
import type { NostrEvent } from "nostr-tools";

vi.mock("@/hooks/useAuthorScores", () => ({ useAuthorScores: () => () => null }));
vi.mock("@/services/nostr", async () => ({
  ...(await import("@/test/fakeNostr")).nostrReadDefaults,
  fetchProfileMap: vi.fn(() => Promise.resolve(new Map())),
}));
vi.mock("@/lib/eventStore", async () => ({
  isDeleted: () => false,
  deletions$: { subscribe: () => ({ unsubscribe: () => {} }) },
  eventStore: {
    ...(await import("@/test/fakeEventStore")).eventStoreDefaults,
    getReplaceable: () => undefined,
    getEvent: () => undefined,
    add: (e: NostrEvent) => e,
  },
}));
// Leaflet has no place in jsdom: the map says which cell it frames, and how close.
vi.mock("@/components/maps/AreasMap", () => ({
  AreasMap: ({ cells, closest }: { cells: string[]; closest?: number }) => (
    <div data-testid="areas-map" data-cells={cells.join(",")} data-closest={closest} />
  ),
}));

import { ThingHero } from "./index";
import { ThingCard } from "@/components/search/thingCards";
import { renderWithProviders } from "@/test/utils";

afterEach(cleanup);

const NOW = Math.floor(Date.now() / 1000);
const DAY = 86_400;
const SCORER = "5".repeat(64);
const ALICE = "a".repeat(64);
const BOB = "b".repeat(64);
const REPORT = "e".repeat(64);
const PLEDGE = "c".repeat(64);
let n = 0;
const ev = (kind: number, tags: string[][], created_at = NOW - 600): NostrEvent => ({
  id: (++n).toString(16).padStart(64, "0"),
  kind,
  pubkey: SCORER,
  created_at,
  tags,
  content: "",
  sig: "",
});

const station = ev(31573, [
  ["d", "osm:node/123456789"],
  ["g", "dngy5k3"],
  ["price", "regular", "2.899", "credit", "confirmed", String(NOW - 3600), REPORT, "receipt"],
  ["price", "diesel", "3.459", "cash", "reported", String(NOW - 5 * DAY), REPORT],
  ["price", "premium", "3.999", "credit", "reported", String(NOW - 20 * DAY), REPORT],
  ["pump", "regular", "3.899", "credit", "3.099", String(NOW - DAY), "2"],
  // A warning last seen more than 7 days ago no longer counts.
  ["pump", "premium", "4.499", "credit", "3.999", String(NOW - 9 * DAY), "1"],
]);

describe("a station's prices", () => {
  it("marks the confirmed price, dims a stale one with its age and dashes an expired one", () => {
    renderWithProviders(<ThingHero event={station} />);
    const rows = within(screen.getByTestId("openfumes-page-prices")).getAllByRole("listitem");
    expect(rows.map((r) => r.getAttribute("data-freshness"))).toEqual(["fresh", "expired", "stale"]);
    expect(rows[0]).toHaveTextContent("Regular");
    expect(rows[0]).toHaveTextContent("Confirmed");
    expect(rows[0]).toHaveTextContent("Receipt");
    expect(rows[0]).toHaveTextContent("$2.899");
    expect(rows[1]).toHaveTextContent("Premium");
    expect(rows[1]).toHaveTextContent("—");
    expect(rows[1]).not.toHaveTextContent("$3.999");
    expect(rows[2]).toHaveTextContent("Cash");
    expect(rows[2]).toHaveTextContent("5d ago");
    expect(rows[2].className).toContain("opacity-60");
  });

  it("warns of the pump seen this week only, and opens the station on OpenStreetMap and a close map", () => {
    renderWithProviders(<ThingHero event={station} />);
    const pump = screen.getByTestId("openfumes-page-pump");
    expect(pump).toHaveTextContent("Regular: the pump showed $3.899, charged $3.099 · 2 reports");
    expect(pump).not.toHaveTextContent("Premium");
    expect(screen.getByTestId("openfumes-osm-link")).toHaveAttribute(
      "href",
      "https://www.openstreetmap.org/node/123456789",
    );
    expect(screen.getByTestId("areas-map")).toHaveAttribute("data-cells", "dngy5k3");
    expect(screen.getByTestId("areas-map")).toHaveAttribute("data-closest", "16");
  });

  it("is a card with the same list, folded, and the station a corner link out of it", () => {
    renderWithProviders(<ThingCard event={station} author={null} />);
    expect(screen.getByTestId(`openfumes-prices-${station.id}`)).toHaveTextContent("$2.899");
    expect(screen.getByTestId(`openfumes-pump-${station.id}`)).toHaveTextContent("Pump mismatch");
    expect(screen.getByTestId(`thing-link-${station.id}`)).toHaveAttribute(
      "href",
      "https://www.openstreetmap.org/node/123456789",
    );
  });
});

describe("a gas price report", () => {
  it("says what backs each price and a pump that showed more than the receipt charged", () => {
    const report = ev(1573, [
      ["station", "osm:way/42"],
      ["observed_at", String(NOW - 7200)],
      ["price", "regular", "2.899"],
      ["price", "premium", "3.499"],
      ["evidence", "receipt", "regular"],
      ["evidence", "sign", "premium"],
      ["pump", "regular", "3.099"],
    ]);
    renderWithProviders(<ThingHero event={report} />);
    const prices = screen.getByTestId("openfumes-page-prices");
    expect(prices).toHaveTextContent("Receipt");
    expect(prices).toHaveTextContent("Price sign");
    expect(screen.getByTestId("openfumes-page-pump")).toHaveTextContent(
      "Regular: the pump showed $3.099, charged $2.899",
    );
    expect(screen.getByText("Seen")).toBeInTheDocument();
    expect(screen.getByTestId("openfumes-osm-link")).toHaveAttribute("href", "https://www.openstreetmap.org/way/42");
    // No `g`, no map.
    expect(screen.queryByTestId("areas-map")).toBeNull();
  });
});

describe("the people a record names", () => {
  it("a claim: from the pledger to the reporter, unpaid after 14 days, with its pledge and report", () => {
    const claim = ev(
      1576,
      [
        ["e", PLEDGE, "", "pledge"],
        ["e", REPORT, "", "report"],
        ["p", ALICE, "", "pledger"],
        ["p", BOB, "", "reporter"],
        ["amount", "500"],
      ],
      NOW - 15 * DAY,
    );
    renderWithProviders(<ThingHero event={claim} />);
    expect(screen.getByTestId("thing-page-title")).toHaveTextContent("500 sats bounty earned");
    expect(screen.getByText("Unpaid after 14 days")).toBeInTheDocument();
    expect(within(screen.getByTestId("openfumes-pledger")).getByTestId("mention-chip")).toHaveAttribute(
      "href",
      expect.stringMatching(/^\/p\/npub1/),
    );
    expect(within(screen.getByTestId("openfumes-claim-reporter")).getByTestId("mention-chip")).toBeInTheDocument();
    expect(screen.getByText("The pledge").getAttribute("href")).toMatch(/^\/e\/nevent1/);
    expect(screen.getByText("The winning report").getAttribute("href")).toMatch(/^\/e\/nevent1/);
  });

  it("a key move: which way, and the other key", () => {
    const move = ev(1578, [["p", ALICE, "", "from"]]);
    renderWithProviders(<ThingHero event={move} />);
    expect(screen.getByTestId("thing-page-title")).toHaveTextContent("Taking over an OpenFumes account");
    expect(screen.getByTestId("openfumes-move-other")).toHaveTextContent("From");
  });

  it("a card names them without a link of its own: the card is the link", () => {
    const points = ev(1574, [
      ["p", ALICE],
      ["points", "20"],
      ["reason", "price_change"],
    ]);
    renderWithProviders(<ThingCard event={points} author={null} />);
    expect(screen.getByTestId(`thing-card-${points.id}`)).toHaveTextContent("+20 points");
    expect(screen.getByText("New price reported")).toBeInTheDocument();
    expect(screen.queryByTestId("mention-chip")).toBeNull();
    expect(screen.getByTestId("mention-name")).toBeInTheDocument();
  });
});
