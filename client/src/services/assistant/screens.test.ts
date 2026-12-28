/** What a screen's program may read (./screens): public events, by a filter that is checked and capped. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NostrEvent } from "nostr-tools";

const relays = vi.hoisted(() => ({ requestAllWithReach: vi.fn() }));
const frame = vi.hoisted(() => ({ runInFrame: vi.fn() }));
const own = vi.hoisted(() => ({ requestAllWithReach: vi.fn(), planOutboxReads: vi.fn() }));
vi.mock("@/lib/requestAllWithReach", () => ({ requestAllWithReach: own.requestAllWithReach }));
vi.mock("@/lib/relayRouting", async (original) => ({
  ...(await original<object>()),
  planOutboxReads: own.planOutboxReads,
}));
const search = vi.hoisted(() => ({ runAssistantSearch: vi.fn() }));
vi.mock("./search", async (original) => ({ ...(await original<object>()), ...search }));
vi.mock("./screenFrame", () => frame);
vi.mock("@/lib/relayRequest", async (original) => ({ ...(await original<object>()), ...relays }));

import { forgetSettled } from "@/lib/askOnce";
import { filterOf, readsFor, runScreen } from "./screens";

const ME = "e".repeat(64);
const event = (over: Partial<NostrEvent> = {}): NostrEvent => ({
  id: "1".repeat(64),
  pubkey: ME,
  created_at: 5,
  kind: 1,
  tags: [],
  content: "hi",
  sig: "s",
  ...over,
});

describe("a program's filter", () => {
  it("is capped, and holds what a relay takes", () => {
    expect(filterOf({ kinds: [1], since: 1.5, limit: 9999, "#t": ["a", 2] })).toEqual({
      kinds: [1],
      since: 1,
      limit: 1000,
      "#t": ["a"],
    });
  });

  it("takes one where a list goes", () => {
    expect(filterOf({ kinds: 1, "#t": "cats", limit: 5 })).toEqual({ kinds: [1], "#t": ["cats"], limit: 5 });
    expect(() => filterOf({ kinds: 4 })).toThrow("Private messages");
  });

  it("refuses private messages, whole kinds left out, and what is no part of one", () => {
    for (const kind of [4, 13, 14, 1059]) expect(() => filterOf({ kinds: [1, kind] })).toThrow("Private messages");
    expect(() => filterOf({ authors: [ME] })).toThrow("Give kinds");
    expect(() => filterOf({ kinds: [1], search: "include:spam" })).toThrow('no "search"');
    expect(() => filterOf({ kinds: [1], relays: ["wss://evil.example"] })).toThrow('no "relays"');
    expect(() => filterOf(null)).toThrow("one filter");
  });
});

describe("a program's reads", () => {
  beforeEach(() => {
    forgetSettled();
    relays.requestAllWithReach.mockReset();
  });

  describe("of when people last posted", () => {
    const [LOUD, SOFT, AWAY, GONE, LOST] = ["a", "b", "c", "d", "9"].map((c) => c.repeat(64));
    const answered = { asked: [], answered: ["x"] };

    it("asks again for those a loud few hid, then at their own relays, before anyone is quiet", async () => {
      // The newest page is all the loudest of whoever is asked for.
      relays.requestAllWithReach.mockImplementation(async (_: string[], { authors }: { authors: string[] }) => ({
        events: [LOUD, SOFT].filter((pk) => authors.includes(pk)).slice(0, 1).map((pubkey) => event({ pubkey })), // prettier-ignore
        reach: answered,
      }));
      const [HOME, DOWN] = ["wss://home.example/", "wss://down.example/"];
      own.planOutboxReads.mockResolvedValue({
        relays: [HOME, DOWN],
        outboxes: { [HOME]: [{ pubkey: AWAY }, { pubkey: GONE }], [DOWN]: [{ pubkey: GONE }, { pubkey: LOST }] },
      });
      const asked: string[][] = [];
      own.requestAllWithReach.mockImplementation(
        async (at: string[], filterAt: (r: string) => { authors: string[] }) => {
          asked.push(...at.map((r) => filterAt(r).authors));
          return { events: [event({ pubkey: AWAY, created_at: 7 })], complete: [HOME] };
        },
      );
      const last = await readsFor(ME, new Map()).lastPosts([LOUD, SOFT, AWAY, GONE, LOST], { days: 365 });
      // Gone is quiet: one of their relays said it has nothing. Lost's one relay never answered.
      expect(last).toEqual({ [LOUD]: 5, [SOFT]: 5, [AWAY]: 7, [LOST]: "unknown" });
      expect(asked).toEqual([
        [AWAY, GONE],
        [GONE, LOST],
      ]);
    });

    it("fails where no relay answered, rather than call everyone quiet", async () => {
      relays.requestAllWithReach.mockResolvedValue({ events: [], reach: { asked: ["x"], answered: [] } });
      await expect(readsFor(ME, new Map()).lastPosts([LOUD], {})).rejects.toThrow("didn't answer");
    });
  });

  it("keep what they gave, to be shown by id, less what is private or dated in the future", async () => {
    relays.requestAllWithReach.mockResolvedValue({
      events: [
        event({
          tags: [
            ["t", "Cats"],
            ["t", "cats"],
          ],
        }),
        event({ id: "2".repeat(64), kind: 4, created_at: 9 }),
        event({ id: "3".repeat(64), created_at: 4e9 }),
      ],
      reach: { asked: [], answered: ["x"] },
    });
    const held = new Map<string, NostrEvent>();
    const read = await readsFor(ME, held).events({ ids: ["1".repeat(64), "2".repeat(64)] });
    expect(read).toEqual([expect.objectContaining({ id: "1".repeat(64), isReply: false, topics: ["cats"] })]);
    expect(read[0]).not.toHaveProperty("sig");
    expect([...held.keys()]).toEqual(["1".repeat(64)]);
  });

  it("ask the relays once for the same thing asked again, and for nothing where nothing is named", async () => {
    relays.requestAllWithReach.mockResolvedValue({ events: [], reach: { asked: [], answered: ["x"] } });
    const reads = readsFor(ME, new Map());
    await reads.events({ kinds: [1] });
    await reads.events({ kinds: [1] });
    expect(await reads.events({ kinds: [1], authors: [] })).toEqual([]);
    expect(relays.requestAllWithReach).toHaveBeenCalledTimes(1);
  });

  it("don't pass silence off as nothing found", async () => {
    relays.requestAllWithReach.mockResolvedValue({ events: [], reach: { asked: ["x"], answered: [] } });
    const reads = readsFor(ME, new Map());
    await expect(reads.events({ kinds: [1] })).rejects.toThrow("no relay answered");
    // Nor keep it as the answer: asked again, the relays are.
    relays.requestAllWithReach.mockResolvedValue({ events: [event()], reach: { asked: ["x"], answered: ["x"] } });
    expect(await reads.events({ kinds: [1] })).toHaveLength(1);
  });

  it("ask for more authors than go in one filter in parts, and give the newest of them all", async () => {
    const authors = Array.from({ length: 2300 }, (_, i) => i.toString(16).padStart(64, "0"));
    let n = 0;
    relays.requestAllWithReach.mockImplementation(async () => ({
      events: [1, 2].map((at) => event({ id: `${++n}`.padStart(64, "0"), created_at: at * 10 + n })),
      reach: { asked: ["x"], answered: ["x"] },
    }));
    const read = await readsFor(ME, new Map()).events({ kinds: [1], authors, limit: 3 });
    expect(relays.requestAllWithReach.mock.calls.map(([, f]) => [f.authors.length, f.limit])).toEqual([
      [1000, 3],
      [1000, 3],
      [300, 3],
    ]);
    expect(read.map((e) => e.created_at)).toEqual([26, 24, 22]);
  });
});

describe("a program's search", () => {
  it("spread, is some of every part of its hours, each once", async () => {
    forgetSettled();
    search.runAssistantSearch.mockResolvedValue({ found: [{ event: event() }], more: true });
    expect(await readsFor(ME, new Map()).search("cats", { sort: "spread", hours: 12, limit: 300 })).toHaveLength(1);
    const asks = search.runAssistantSearch.mock.calls.map(([ask]) => ask);
    expect(asks.map((a) => [a.endHours, a.hours])).toEqual([
      [0, 2],
      [2, 4],
      [4, 6],
      [6, 8],
      [8, 10],
      [10, 12],
    ]);
    expect(asks[0]).toMatchObject({ query: "cats sort:recent", limit: 50 });
  });
});

describe("a run that has ended", () => {
  it("sends none of the reads still waiting their turn", async () => {
    let release = () => {};
    relays.requestAllWithReach.mockReset();
    relays.requestAllWithReach.mockImplementation(
      () =>
        new Promise((done) => {
          const was = release;
          release = () => (was(), done({ events: [], reach: { asked: ["x"], answered: ["x"] } }));
        }),
    );
    frame.runInFrame.mockImplementation(
      async (_: string, { answer }: { answer: (n: string, a: unknown[]) => Promise<unknown> }) => {
        for (let i = 1; i <= 10; i++) answer("events", [{ kinds: [1], since: i }]).catch(() => {});
        await new Promise((r) => setTimeout(r));
        throw new Error("boom");
      },
    );
    await expect(runScreen({ code: "", values: {} }, ME)).rejects.toThrow("boom");
    expect(relays.requestAllWithReach).toHaveBeenCalledTimes(4);
    release();
    await new Promise((r) => setTimeout(r, 5));
    expect(relays.requestAllWithReach).toHaveBeenCalledTimes(4);
  });
});
