// @vitest-environment jsdom
/**
 * An OpenFumes record's page and card draw what the spec says a reader should
 * see, price and place first: a stale price dimmed with its age, an expired
 * one a dash, a pump that charged something else, the station's map, the
 * people a record passes between by name and face, the report an award was
 * for quoted under it, and the words a record carries.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, screen, within } from "@testing-library/react";
import { nip19, type NostrEvent } from "nostr-tools";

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
// What the relays hold, by id or by address: the page's asks and the cards' lookups read it.
const held = vi.hoisted(() => new Map<string, unknown>());
const refsAsked = vi.hoisted(() => [] as { id?: string; addr?: string; author?: string }[][]);
vi.mock("@/hooks/useRefEvents", () => ({
  useRefEvents: (refs: { id?: string; addr?: string; author?: string }[]) => (
    refsAsked.push(refs),
    {
      get: (r: { id?: string; addr?: string }) => held.get(r.id ?? r.addr ?? ""),
      profiles: new Map(),
      settled: true,
    }
  ),
}));
vi.mock("@/hooks/useAddressedEvents", () => ({
  useAddressedEvents: () => ({ get: (a: string) => held.get(a), settled: true }),
}));
// Leaflet has no place in jsdom: the map says which cell it frames, and how close.
vi.mock("@/components/maps/AreasMap", () => ({
  AreasMap: ({ cells, closest }: { cells: string[]; closest?: number }) => (
    <div data-testid="areas-map" data-cells={cells.join(",")} data-closest={closest} />
  ),
}));
// Whether a claim was paid is its zap receipts' (hooks/useClaimPayment, tested on its own): here, as set.
const paid = vi.hoisted(() => ({
  status: null as "paid" | "unpaid" | null,
  asked: [] as { id: string; pubkey: string; reporter: string | null }[],
}));
vi.mock("@/hooks/useClaimPayment", () => ({
  useClaimPayment: (claim: { id: string; pubkey: string; reporter: string | null }) => {
    paid.asked.push(claim);
    return paid.status;
  },
}));
// The quoted report is drawn by the note card's own code (EmbeddedNoteCard): here, which one it is.
vi.mock("@/components/share/EmbeddedNoteCard", () => ({
  EmbeddedNoteCard: ({ event }: { event: NostrEvent }) => <div data-testid="quoted" data-id={event.id} />,
}));

import { ThingHero } from "./index";
import { ThingCard } from "@/components/search/thingCards";
import { renderWithProviders } from "@/test/utils";

afterEach(() => {
  cleanup();
  held.clear();
  paid.status = null;
  paid.asked = [];
  refsAsked.length = 0;
  vi.restoreAllMocks();
});

/** The page's hero, once its lazily loaded module has drawn it (components/share/things `OpenFumesHero`). */
async function hero(event: NostrEvent) {
  renderWithProviders(<ThingHero event={event} />);
  await screen.findByTestId("thing-page-openfumes");
}

const NOW = Math.floor(Date.now() / 1000);
const DAY = 86_400;
const SCORER = "5".repeat(64);
const ALICE = "a".repeat(64);
const BOB = "b".repeat(64);
const PLEDGE = "c".repeat(64);
let n = 0;
const ev = (kind: number, tags: string[][], created_at = NOW - 600, content = "", pubkey = SCORER): NostrEvent => ({
  id: (++n).toString(16).padStart(64, "0"),
  kind,
  pubkey,
  created_at,
  tags,
  content,
  sig: "",
});

const report = ev(
  1573,
  [
    ["station", "osm:way/42"],
    ["g", "dqcjqc"],
    ["observed_at", String(NOW - 7200)],
    ["price", "regular", "2.899"],
    ["price", "premium", "3.499"],
    ["evidence", "receipt", "regular"],
    ["evidence", "sign", "premium"],
    ["pump", "regular", "3.099"],
    ["alt", "Fuel prices at Corner Market: Regular $2.899, Premium $3.499"],
  ],
  NOW - 600,
  "",
  BOB,
);

const station = ev(31573, [
  ["d", "osm:node/123456789"],
  ["g", "dngy5k3"],
  ["price", "regular", "2.899", "credit", "confirmed", String(NOW - 3600), report.id, "receipt"],
  ["price", "diesel", "3.459", "cash", "reported", String(NOW - 5 * DAY), report.id],
  ["price", "premium", "3.999", "credit", "reported", String(NOW - 20 * DAY), report.id],
  ["pump", "regular", "3.899", "credit", "3.099", String(NOW - DAY), "2"],
  // A warning last seen more than 7 days ago no longer counts.
  ["pump", "premium", "4.499", "credit", "3.999", String(NOW - 9 * DAY), "1"],
]);

describe("a station's prices", () => {
  it("leads with where and the prices: the confirmed one marked, a stale one dimmed with its age, an expired one a dash", async () => {
    await hero(station);
    expect(screen.getByTestId("thing-page-title")).toHaveTextContent("Gas prices near Cincinnati");
    expect(screen.getByTestId("openfumes-meta")).toHaveTextContent("Updated 1h ago");
    const rows = within(screen.getByTestId("openfumes-page-prices")).getAllByRole("listitem");
    expect(rows.map((r) => r.getAttribute("data-freshness"))).toEqual(["fresh", "expired", "stale"]);
    expect(rows[0]).toHaveTextContent("Regular");
    expect(rows[0]).toHaveTextContent("Confirmed");
    expect(rows[0]).toHaveTextContent("Read from a receipt");
    expect(rows[0]).toHaveTextContent("$2.899");
    expect(rows[1]).toHaveTextContent("Premium");
    expect(rows[1]).toHaveTextContent("—");
    expect(rows[1]).not.toHaveTextContent("$3.999");
    expect(rows[2]).toHaveTextContent("cash");
    expect(rows[2]).toHaveTextContent("5d ago");
    expect(rows[2].className).toContain("opacity-60");
  });

  it("warns of the pump seen this week only, and maps the station's cell with OpenStreetMap under it", async () => {
    await hero(station);
    const pump = screen.getByTestId("openfumes-page-pump");
    expect(pump).toHaveTextContent("Regular pump showed $3.899, charged $3.099 · 2 reports");
    expect(pump).not.toHaveTextContent("Premium");
    expect(screen.getByTestId("areas-map")).toHaveAttribute("data-cells", "dngy5k3");
    expect(screen.getByTestId("areas-map")).toHaveAttribute("data-closest", "16");
    expect(screen.getByTestId("openfumes-osm-link")).toHaveAttribute(
      "href",
      "https://www.openstreetmap.org/node/123456789",
    );
    // No raw ids anywhere.
    expect(screen.getByTestId("thing-page-openfumes")).not.toHaveTextContent("osm:");
  });

  it("is a card with the same list, folded and quieter, and the station a corner link out of it", async () => {
    renderWithProviders(<ThingCard event={station} author={null} />);
    // The card loads the first time an OpenFumes record shows (LazyOpenFumesCard).
    expect(await screen.findByTestId(`thing-title-${station.id}`)).toHaveTextContent("Gas prices near Cincinnati");
    const prices = screen.getByTestId(`openfumes-prices-${station.id}`);
    expect(prices).toHaveTextContent("$2.899");
    // What backs a price is the page's to say.
    expect(prices).not.toHaveTextContent("receipt");
    expect(screen.getByTestId(`openfumes-pump-${station.id}`)).toHaveTextContent("pump showed $3.899");
    expect(screen.getByTestId(`thing-link-${station.id}`)).toHaveAttribute(
      "href",
      "https://www.openstreetmap.org/node/123456789",
    );
  });
});

describe("a gas price report", () => {
  it("says when, in its reporter's words, what backs each price and a pump that showed more than the receipt charged", async () => {
    await hero(report);
    expect(screen.getByTestId("thing-page-title")).toHaveTextContent("Gas prices near Washington");
    expect(screen.getByTestId("openfumes-meta")).toHaveTextContent("Seen 2h ago");
    expect(screen.getByTestId("openfumes-summary")).toHaveTextContent("Fuel prices at Corner Market");
    const prices = screen.getByTestId("openfumes-page-prices");
    expect(prices).toHaveTextContent("Read from a receipt");
    expect(prices).toHaveTextContent("Read from a price sign");
    expect(screen.getByTestId("openfumes-page-pump")).toHaveTextContent("Regular pump showed $3.099, charged $2.899");
    expect(screen.getByTestId("areas-map")).toHaveAttribute("data-cells", "dqcjqc");
    expect(screen.getByTestId("openfumes-osm-link")).toHaveAttribute("href", "https://www.openstreetmap.org/way/42");
  });

  it("says a pump charged the cash price when the receipt was for it, and draws a repeated price line once", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const cash = ev(1573, [
      ["station", "osm:way/42"],
      ["price", "regular", "2.899", "cash"],
      ["price", "regular", "2.899", "cash"],
      ["price", "regular", "2.999"],
      ["price", "regular", "2.999"],
      ["evidence", "receipt", "regular"],
      ["pump", "regular", "3.099"],
      ["pump", "regular", "3.099"],
    ]);
    await hero(cash);
    const pump = within(screen.getByTestId("openfumes-page-pump")).getAllByRole("listitem");
    expect(pump.map((l) => l.textContent)).toEqual([
      "Regular pump showed $3.099, charged $2.999",
      "Regular cash pump showed $3.099, charged $2.899",
    ]);
    expect(within(screen.getByTestId("openfumes-page-prices")).getAllByRole("listitem")).toHaveLength(2);
    expect(errors.mock.calls.filter((c) => String(c[0]).includes("same key"))).toEqual([]);
  });

  it("warns of no pump the reporter only typed or photographed a price for", async () => {
    await hero(
      ev(1573, [
        ["price", "regular", "2.899"],
        ["price", "premium", "3.499"],
        ["evidence", "photo", "premium"],
        ["pump", "regular", "3.899"],
        ["pump", "premium", "3.999"],
      ]),
    );
    expect(screen.queryByTestId("openfumes-page-pump")).toBeNull();
  });

  it("with no cell, the station on OpenStreetMap stands in for the map", async () => {
    const bare = ev(1573, [
      ["station", "osm:way/42"],
      ["price", "regular", "2.899"],
    ]);
    await hero(bare);
    expect(screen.getByTestId("thing-page-title")).toHaveTextContent("Gas prices");
    expect(screen.queryByTestId("areas-map")).toBeNull();
    expect(screen.getByTestId("openfumes-osm-link")).toHaveTextContent("The station on OpenStreetMap");
  });
});

describe("an award: points for a report, a bounty a report won", () => {
  const points = ev(1574, [
    ["p", BOB],
    ["e", report.id],
    ["station", "osm:node/123456789"],
    ["fuel", "regular"],
    ["points", "20"],
    ["reason", "price_change"],
  ]);

  it("points: why, who got them by name and face, where the station is, and the report quoted under them", async () => {
    held.set(`31573:${SCORER}:osm:node/123456789`, station);
    held.set(report.id, report);
    await hero(points);
    expect(screen.getByTestId("thing-page-title")).toHaveTextContent("+20 points");
    expect(screen.getByTestId("openfumes-meta")).toHaveTextContent("New price reported · Regular");
    expect(screen.getByTestId("openfumes-reporter")).toHaveAttribute("href", expect.stringMatching(/^\/p\/npub1/));
    // The scorer's price list for the station has the cell the award does not.
    expect(screen.getByTestId("areas-map")).toHaveAttribute("data-cells", "dngy5k3");
    expect(within(screen.getByTestId("openfumes-report")).getByTestId("quoted")).toHaveAttribute("data-id", report.id);
    // The report by its author (their outbox), the price list by its address (the scorer's).
    expect(refsAsked.at(-1)).toEqual([{ id: report.id, author: BOB }, { addr: `31573:${SCORER}:osm:node/123456789` }]);
  });

  it("points: the report's cell when the scorer's price list is not in hand", async () => {
    held.set(report.id, report);
    await hero(points);
    expect(screen.getByTestId("areas-map")).toHaveAttribute("data-cells", "dqcjqc");
  });

  const claimOf = (tags: string[][] = [["p", BOB, "", "reporter"]]) =>
    ev(
      1576,
      [
        ["e", PLEDGE, "", "pledge"],
        ["e", report.id, "", "report"],
        ["p", ALICE, "", "pledger"],
        ...tags,
        ["station", "osm:node/123456789"],
        ["amount", "500"],
      ],
      NOW - 15 * DAY,
    );

  it("a claim: from the pledger to the reporter, unpaid once its receipts were asked for and none came, with its pledge and the winning report", async () => {
    held.set(report.id, report);
    paid.status = "unpaid";
    const claim = claimOf();
    await hero(claim);
    expect(screen.getByTestId("thing-page-title")).toHaveTextContent("500 sats bounty earned");
    expect(screen.getByTestId("openfumes-paid")).toHaveTextContent("Unpaid after 14 days");
    // Its receipts are routed to the inboxes of the reporter it pays and the scorer that signed it.
    expect(paid.asked).toContainEqual(expect.objectContaining({ id: claim.id, pubkey: SCORER, reporter: BOB }));
    // The winning report is the reporter's own event: asked of their outbox too.
    expect(refsAsked.flat()).toContainEqual({ id: report.id, author: BOB });
    expect(screen.getByTestId("activity-from")).toHaveAttribute("href", expect.stringMatching(/^\/p\/npub1/));
    expect(screen.getByTestId("activity-from")).toHaveTextContent("Pledged by");
    expect(screen.getByTestId("activity-to")).toHaveTextContent("Won by");
    expect(screen.getByText("their pledge").getAttribute("href")).toMatch(/^\/e\/nevent1/);
    expect(within(screen.getByTestId("openfumes-report")).getByTestId("quoted")).toHaveAttribute("data-id", report.id);
  });

  it("a claim 15 days old is not called unpaid by its age alone: a receipt says paid, no answer says nothing", async () => {
    paid.status = "paid";
    await hero(claimOf());
    expect(screen.getByTestId("openfumes-paid")).toHaveTextContent("Paid");
    expect(screen.queryByText("Unpaid after 14 days")).toBeNull();
    cleanup();
    paid.status = null;
    await hero(claimOf());
    expect(screen.queryByTestId("openfumes-paid")).toBeNull();
    expect(screen.queryByText(/Unpaid/)).toBeNull();
    // The line starts with what it has, not a dot.
    expect(screen.getByTestId("openfumes-meta").textContent).toMatch(/^Paid by the pledger/);
  });

  it("a claim's card says paid by its receipts, and names the pledger when the reporter is missing", async () => {
    paid.status = "paid";
    const claim = claimOf([]);
    renderWithProviders(<ThingCard event={claim} author={null} />);
    expect(await screen.findByTestId(`openfumes-paid-${claim.id}`)).toHaveTextContent("Paid");
    const people = screen.getByTestId(`openfumes-people-${claim.id}`);
    expect(people).toHaveTextContent("Pledged by");
    expect(people).toHaveTextContent("npub1");
  });

  it("a claim's card says nothing of paying while its receipts are unknown, however old it is", async () => {
    const claim = claimOf();
    renderWithProviders(<ThingCard event={claim} author={null} />);
    expect(await screen.findByTestId(`thing-card-${claim.id}`)).toHaveTextContent("500 sats bounty earned");
    expect(screen.queryByTestId(`openfumes-paid-${claim.id}`)).toBeNull();
    expect(screen.getByTestId(`thing-card-${claim.id}`)).not.toHaveTextContent("Unpaid");
  });

  it("a card names who got them by face and name, without a link of its own: the card is the link", async () => {
    held.set(`31573:${SCORER}:osm:node/123456789`, station);
    renderWithProviders(<ThingCard event={points} author={null} />);
    expect(await screen.findByTestId(`thing-card-${points.id}`)).toHaveTextContent("+20 points");
    expect(screen.getByText("New price reported · Regular")).toBeInTheDocument();
    const people = screen.getByTestId(`openfumes-people-${points.id}`);
    expect(people).toHaveTextContent("To");
    expect(people).toHaveTextContent("npub1");
    expect(people.querySelector("a")).toBeNull();
    // Where, from the scorer's price list for the station.
    expect(screen.getByTestId(`thing-card-${points.id}`)).toHaveTextContent("Near Cincinnati");
  });
});

describe("a bounty, a key move and a charging price", () => {
  it("a bounty: its sats and fuel, when it ends, its words and its note with Translate's place beside them", async () => {
    const pledge = ev(
      1575,
      [
        ["station", "osm:node/123456789"],
        ["g", "dngy5k"],
        ["fuel", "diesel"],
        ["amount", "500"],
        ["expires_at", String(NOW + 4 * DAY + 60)],
        ["alt", "500 sats for the first diesel price at Corner Market"],
      ],
      NOW - 600,
      "Nobody has priced diesel here in weeks",
      ALICE,
    );
    await hero(pledge);
    expect(screen.getByTestId("thing-page-title")).toHaveTextContent("500 sats for the next diesel price");
    expect(screen.getByTestId("openfumes-expiry")).toHaveTextContent("Expires in 4 days");
    expect(screen.getByTestId("openfumes-summary")).toHaveTextContent("at Corner Market");
    expect(screen.getByTestId("thing-page-description")).toHaveTextContent("Nobody has priced diesel here in weeks");
    expect(screen.getByTestId("areas-map")).toHaveAttribute("data-cells", "dngy5k");
  });

  it("a key move: the old key to the new one, by name", async () => {
    const move = ev(1578, [["p", ALICE, "", "from"]], NOW - 600, "", BOB);
    await hero(move);
    expect(screen.getByTestId("thing-page-title")).toHaveTextContent("Taking over an OpenFumes account");
    // ALICE moves to BOB, who signed this half.
    expect(screen.getByTestId("activity-from")).toHaveAttribute("href", `/p/${nip19.npubEncode(ALICE)}`);
    expect(screen.getByTestId("activity-to")).toHaveAttribute("href", `/p/${nip19.npubEncode(BOB)}`);
    expect(screen.getByTestId("activity-from")).toHaveTextContent("Old key");
    expect(screen.getByTestId("activity-to")).toHaveTextContent("New key");
  });

  it("a charging price: the price as its title, the site in its reporter's words, and a map with no raw id", async () => {
    const charging = ev(
      1579,
      [
        ["charger", "afdc:123456"],
        ["g", "dqcjr0"],
        ["observed_at", String(NOW - 3 * 3600)],
        ["speed", "fast"],
        ["cost", "kwh", "0.480"],
        ["cost", "session", "1.000"],
        ["alt", "Fast charging at City Garage: $0.48 per kWh plus $1.00 to start"],
      ],
      NOW - 600,
      "",
      BOB,
    );
    await hero(charging);
    expect(screen.getByTestId("thing-page-title")).toHaveTextContent("$0.48 per kWh");
    expect(screen.getByTestId("openfumes-meta")).toHaveTextContent("Fast charger · $1.00 to start · Seen 3h ago");
    expect(screen.getByTestId("openfumes-summary")).toHaveTextContent("City Garage");
    expect(screen.getByTestId("areas-map")).toHaveAttribute("data-cells", "dqcjr0");
    expect(screen.queryByTestId("openfumes-osm-link")).toBeNull();
    expect(screen.getByTestId("thing-page-openfumes")).not.toHaveTextContent("afdc");
  });
});
