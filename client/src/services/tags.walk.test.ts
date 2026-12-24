import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** Walking a relay's whole assertion history (services/tags/read `walkTagEvents`). */

const VIEWER = "a".repeat(64);
const HUB = "wss://hub.example/";
const MINE = "wss://mine.example/";

type Ev = { id: string; kind: number; pubkey: string; created_at: number; tags: string[][]; content: string };
const ev = (id: number, created_at: number): Ev => ({
  id: id.toString(16).padStart(64, "0"),
  kind: 39999,
  pubkey: VIEWER,
  created_at,
  tags: [],
  content: "",
});

const h = vi.hoisted(() => ({
  held: {} as Record<string, unknown[]>,
  asked: [] as Array<{ relay: string; until?: number; limit: number }>,
  account: null as { pubkey: string } | null,
  /** Pages of a relay that go unanswered, by how many it has been asked. */
  silentAt: {} as Record<string, (n: number) => boolean>,
  /** Pages that end without an EOSE, after this many events. */
  cutAt: {} as Record<string, (n: number) => number | undefined>,
  /** The most a relay gives at once, whatever is asked. */
  cap: Infinity,
}));

// Reads that must be answered go through the same fake relay (services/tags/answered).
vi.mock("@/services/tags/answered", async () => ({
  fetchAnswered: (await import("@/services/nostr")).fetchEventsByFilter,
}));
vi.mock("@/services/nostr", () => ({
  // One relay, answering as strfry does: newest first, `until` included, `limit` at most.
  fetchEventsByFilter: async (f: { until?: number; limit: number }, [relay]: string[]) => {
    h.asked.push({ relay, until: f.until, limit: f.limit });
    const nth = h.asked.filter((a) => a.relay === relay).length;
    if (h.silentAt[relay]?.(nth)) throw new Error("No relay answered");
    const page = ((h.held[relay] ?? []) as Ev[])
      .filter((e) => f.until === undefined || e.created_at <= f.until)
      .sort((x, y) => y.created_at - x.created_at)
      .slice(0, Math.min(f.limit, h.cap));
    const cut = h.cutAt[relay]?.(nth);
    if (cut !== undefined) throw Object.assign(new Error("Cut short"), { came: page.slice(0, cut) });
    return page;
  },
}));
vi.mock("@/accounts/signing", () => ({ activeAccount: () => h.account }));
vi.mock("@/lib/relayRouting", async (original) => ({
  ...(await original<typeof import("@/lib/relayRouting")>()),
  readRelaysFor: async (_viewer: string, base: string[]) => [...base, MINE],
}));
vi.mock("@/config/tagging", async (original) => ({
  ...(await original<typeof import("@/config/tagging")>()),
  tagRelays: () => [HUB],
}));

import { fetchAllTagEvents, walkTagEvents } from "./tags/read";

const FILTER = { kinds: [39999] };
let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  h.held = {};
  h.asked = [];
  h.account = null;
  h.silentAt = {};
  h.cutAt = {};
  h.cap = Infinity;
  warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

describe("walkTagEvents", () => {
  it("reads a corpus well past the eight pages it used to stop at", async () => {
    h.held[HUB] = Array.from({ length: 205 }, (_, i) => ev(i + 1, 10_000 - i));
    const { events, whole } = await walkTagEvents(FILTER, { pageSize: 10 });
    expect(events).toHaveLength(205);
    expect(whole).toBe(true);
    expect(warn).not.toHaveBeenCalled();
  });

  it("says so in the console when it stops at the cap, and that it isn't the whole of it", async () => {
    h.held[HUB] = Array.from({ length: 100 }, (_, i) => ev(i + 1, 10_000 - i));
    const { events, whole } = await walkTagEvents(FILTER, { pageSize: 10, maxRounds: 3 });
    expect(events.length).toBeLessThan(100);
    expect(whole).toBe(false);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0])).toContain(HUB);
  });

  it("loses nothing when a page ends in the middle of a second", async () => {
    // Four events of one second straddle the first page's edge.
    h.held[HUB] = [...Array.from({ length: 8 }, (_, i) => ev(i + 1, 900 - i)), ...Array.from({ length: 4 }, (_, i) => ev(i + 20, 800)), ev(40, 700)]; // prettier-ignore
    expect(await fetchAllTagEvents(FILTER, { pageSize: 10 })).toHaveLength(13);
  });

  it("does not spin on a relay whose window never moves", async () => {
    h.held[HUB] = Array.from({ length: 30 }, (_, i) => ev(i + 1, 500));
    await fetchAllTagEvents(FILTER, { pageSize: 10 });
    expect(h.asked.length).toBeLessThan(5);
  });

  it("walks each relay on its own: an old tagging on the reader's relay skips nothing of the hub's", async () => {
    h.account = { pubkey: VIEWER };
    h.held[HUB] = Array.from({ length: 50 }, (_, i) => ev(i + 1, 10_000 - i));
    h.held[MINE] = [ev(99, 5)];
    expect(await fetchAllTagEvents(FILTER, { pageSize: 10 })).toHaveLength(51);
  });

  it("asks an unanswered page once more, and carries on", async () => {
    h.held[HUB] = Array.from({ length: 50 }, (_, i) => ev(i + 1, 10_000 - i));
    h.silentAt[HUB] = (n) => n === 3;
    const { events, whole } = await walkTagEvents(FILTER, { pageSize: 10 });
    expect(events).toHaveLength(50);
    expect(whole).toBe(true);
  });

  it("keeps what it has when the hub goes quiet, and says it isn't the whole of it", async () => {
    h.held[HUB] = Array.from({ length: 50 }, (_, i) => ev(i + 1, 10_000 - i));
    h.silentAt[HUB] = (n) => n >= 3;
    const { events, whole } = await walkTagEvents(FILTER, { pageSize: 10 });
    expect(events.length).toBeGreaterThan(10);
    expect(events.length).toBeLessThan(50);
    expect(whole).toBe(false);
  });

  it("reads on past a relay's own cap, below the page asked for, where a burst fills one of its pages", async () => {
    h.cap = 5;
    h.held[HUB] = [...Array.from({ length: 5 }, (_, i) => ev(i + 1, 900)), ...Array.from({ length: 12 }, (_, i) => ev(i + 20, 800 - i))]; // prettier-ignore
    const { events, whole } = await walkTagEvents(FILTER, { pageSize: 10 });
    expect(events).toHaveLength(17);
    expect(whole).toBe(true);
  });

  it("goes on from where a page was cut short, asking for less at a time", async () => {
    h.held[HUB] = Array.from({ length: 1500 }, (_, i) => ev(i + 1, 10_000 - i));
    h.cutAt[HUB] = (n) => (n === 1 ? 700 : undefined);
    const { events, whole } = await walkTagEvents(FILTER);
    expect(events).toHaveLength(1500);
    expect(whole).toBe(true);
    expect(h.asked[1]).toMatchObject({ until: 10_000 - 699 });
    expect(h.asked[1].limit).toBeLessThan(h.asked[0].limit);
  });

  it("isn't the whole of it when a page brings only what was already here and is cut there", async () => {
    h.held[HUB] = Array.from({ length: 30 }, (_, i) => ev(i + 1, 10_000 - i));
    h.cutAt[HUB] = (n) => (n >= 2 ? 1 : undefined);
    const { events, whole } = await walkTagEvents(FILTER, { pageSize: 10 });
    expect(events).toHaveLength(10);
    expect(whole).toBe(false);
  });
});
