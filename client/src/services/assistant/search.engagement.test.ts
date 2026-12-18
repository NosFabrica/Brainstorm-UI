/**
 * Reading the talk about a trending search's posts (services/assistant/search `readEngagement`):
 * Brainstorm's relay asked once, the public ones a chunk at a time, nobody answering not taken for
 * nobody talking, and only the people in the reader's web of trust counting.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NostrEvent } from "nostr-tools";

type Filter = {
  kinds: number[];
  authors?: string[];
  "#e"?: string[];
  "#a"?: string[];
  "#d"?: string[];
  limit?: number;
};
type Answer = { events: unknown[]; reach: { asked: string[]; answered: string[] } };
const h = vi.hoisted(() => ({
  read: vi.fn<(asked: string[], filter: Filter, ms: number) => Promise<Answer>>(),
  source: vi.fn(),
  house: vi.fn(),
}));
vi.mock("@/lib/relayRequest", () => ({ requestAllWithReach: h.read }));
vi.mock("@/services/trustSource", () => ({ resolveTrustSource: h.source, resolveHouseObserver: h.house }));
vi.mock("@/services/nostr", () => ({ fetchProfileMap: async () => new Map() }));
vi.mock("@/services/search", () => ({ searchStream: vi.fn() }));

import { readEngagement } from "./search";
import { SEARCH_RELAY } from "@/lib/relays";

const ME = "a".repeat(64);
const HOUSE = "h".repeat(64);
const TA = "t".repeat(64);
const SCORER = { taPubkey: TA, relay: "wss://scores.example/" };
const note = (i: number, pubkey = "b".repeat(64), over: Partial<NostrEvent> = {}): NostrEvent => ({
  id: String(i).padStart(64, "0"),
  pubkey,
  kind: 1,
  created_at: 1,
  content: "",
  tags: [],
  sig: "",
  ...over,
});
const rank = (pubkey: string, value: number) => ({
  kind: 30382,
  pubkey: TA,
  created_at: 1,
  tags: [
    ["d", pubkey],
    ["rank", String(value)],
  ],
});

/** The relays as the test has them: what each read is answered with, by what it asks. */
function relays(answer: (relays: string[], filter: Filter) => { events: unknown[]; answered: boolean }) {
  h.read.mockImplementation(async (asked: string[], filter: Filter) => {
    const { events, answered } = answer(asked, filter);
    return { events, reach: { asked, answered: answered ? asked : [] } };
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  h.house.mockResolvedValue(HOUSE);
  h.source.mockImplementation(async (pk: string) => (pk === HOUSE ? SCORER : null));
});

describe("reading the talk about a trending search's posts", () => {
  const posts = Array.from({ length: 250 }, (_, i) => note(i + 1));

  it("asks Brainstorm's relay once for every post, and the public relays a hundred at a time", async () => {
    relays(() => ({ events: [], answered: true }));
    await readEngagement(posts, { pov: "nosfabrica" });
    const talk = h.read.mock.calls.filter(([, f]) => f["#e"]);
    const ours = talk.filter(([asked]) => asked.includes(SEARCH_RELAY));
    expect(ours).toHaveLength(1);
    expect(ours[0][0]).toEqual([SEARCH_RELAY]);
    expect(ours[0][1]["#e"]).toHaveLength(250);
    const elsewhere = talk.filter(([asked]) => !asked.includes(SEARCH_RELAY));
    expect(elsewhere.map(([, f]) => f["#e"]!.length)).toEqual([100, 100, 50]);
  });

  it("asks an article's talk by its address too", async () => {
    relays(() => ({ events: [], answered: true }));
    const article = note(900, "c".repeat(64), { kind: 30023, tags: [["d", "essay"]] });
    await readEngagement([article], { pov: "nosfabrica" });
    const byAddress = h.read.mock.calls.filter(([, f]) => f["#a"]);
    expect(byAddress.map(([, f]) => f["#a"])).toEqual([
      [`30023:${"c".repeat(64)}:essay`],
      [`30023:${"c".repeat(64)}:essay`],
    ]);
  });

  it("says the relays didn't answer, rather than that nobody talked, when none of them did", async () => {
    relays(() => ({ events: [], answered: false }));
    await expect(readEngagement(posts, { pov: "nosfabrica" })).rejects.toThrow(/didn't answer/);
  });

  it("counts only the people the scorer ranks in the web of trust, through the perspective searched", async () => {
    const trusted = "1".repeat(64);
    const stranger = "2".repeat(64);
    relays((_asked, f) =>
      f.kinds.includes(30382)
        ? { events: [rank(trusted, 40), rank(stranger, 0)], answered: true }
        : {
            events: [note(500, trusted, { kind: 7, tags: [["e", posts[0].id]] }), note(501, stranger, { kind: 7 })],
            answered: true,
          },
    );
    h.source.mockImplementation(async (pk: string) => (pk === ME ? SCORER : null));
    const read = await readEngagement(posts.slice(0, 1), { pov: "mywot", userPubkey: ME });
    expect(h.source).toHaveBeenCalledWith(ME);
    const asked = h.read.mock.calls.find(([, f]) => f.kinds.includes(30382));
    expect(asked?.[0]).toEqual([SCORER.relay]);
    expect(asked?.[1]).toMatchObject({ authors: [TA] });
    expect(read.counts(trusted)).toBe(true);
    expect(read.counts(stranger)).toBe(false);
    // Their own talk counts, ranked or not.
    expect(read.counts(ME)).toBe(true);
  });

  it("takes ranks a relay sent but was slow to finish, rather than call the trust unread", async () => {
    const trusted = "1".repeat(64);
    relays((_asked, f) =>
      f.kinds.includes(30382)
        ? { events: [rank(trusted, 40)], answered: false }
        : { events: [note(500, trusted, { kind: 7, tags: [["e", posts[0].id]] })], answered: true },
    );
    const read = await readEngagement(posts.slice(0, 1), { pov: "nosfabrica" });
    expect(read.counts(trusted)).toBe(true);
  });

  it("says whose trust counts couldn't be read, rather than count everyone or no one", async () => {
    relays((_asked, f) =>
      f.kinds.includes(30382)
        ? { events: [], answered: false }
        : { events: [note(500, "1".repeat(64), { kind: 7, tags: [["e", posts[0].id]] })], answered: true },
    );
    await expect(readEngagement(posts.slice(0, 1), { pov: "nosfabrica" })).rejects.toThrow(/trust/);
    h.house.mockResolvedValue(null);
    await expect(readEngagement(posts.slice(0, 1), { pov: "nosfabrica" })).rejects.toThrow(/trust/);
  });
});
