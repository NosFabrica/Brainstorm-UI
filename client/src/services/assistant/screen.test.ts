/** Reading what is on the person's screen (./screen): asked of no relay here. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NostrEvent } from "nostr-tools";

const h = vi.hoisted(() => ({
  replies: vi.fn(),
  search: vi.fn(),
  load: vi.fn(),
  trust: {} as Record<string, number>,
}));
vi.mock("@/services/threadReplies", async (original) => ({
  ...(await original<typeof import("@/services/threadReplies")>()),
  askReplies: (...args: unknown[]) => h.replies(...args),
}));
vi.mock("@/services/assistant/search", () => ({ runAssistantSearch: (...args: unknown[]) => h.search(...args) }));
vi.mock("@/services/eventPageLoad", () => ({ loadEventForPage: (...args: unknown[]) => h.load(...args) }));
vi.mock("@/services/nostr", () => ({ fetchProfileMap: async () => new Map([["b".repeat(64), { name: "Bo" }]]) }));
vi.mock("@/services/trustSignals", () => ({
  lookupTrustSignals: async (pk: string) => ({ influence: h.trust[pk[0]] ?? null, flagged: false }),
}));

import { __resetAsks } from "@/lib/askOnce";
import { readScreen } from "./screen";

const note = (id: string, who = "b", at = 1, tags: string[][] = [], kind = 1): NostrEvent => ({
  id: id.repeat(64).slice(0, 64),
  pubkey: who.repeat(64),
  kind,
  created_at: at,
  content: `words of ${id}`,
  tags,
  sig: "s",
});
const lens = { me: "f".repeat(64), pov: "nosfabrica" as const };

beforeEach(() => {
  __resetAsks();
  h.trust = {};
  h.replies.mockReset().mockResolvedValue([]);
  h.search.mockReset().mockResolvedValue({ found: [], more: false });
  h.load.mockReset().mockResolvedValue([]);
});

describe("reading what is on screen", () => {
  it("a post: the replies in the order they were written, named, and what it answers", async () => {
    const root = note("9");
    const post = note("1", "a", 5, [["e", root.id, "", "root"]]);
    h.load.mockImplementation(async ({ id }: { id: string }) => (id === root.id ? [root] : []));
    h.replies.mockResolvedValue([note("3", "c", 9), note("2", "b", 7), post]);
    const read = await readScreen({ kind: "post", on: { event: post, author: "Ana" } }, lens);
    expect(read.found.map((f) => f.event.id[0])).toEqual(["2", "3"]);
    expect(read.found[0].author).toBe("Bo");
    expect(read.total).toBe(2);
    expect(read.above?.map((f) => f.event.id[0])).toEqual(["9"]);
  });

  it("of a long conversation, those of the people most trusted, and says how many there are", async () => {
    h.trust = { c: 0.9 };
    h.replies.mockResolvedValue(
      Array.from({ length: 60 }, (_, i) => ({
        ...note("0", i === 55 ? "c" : "d", i),
        id: String(i).padStart(64, "0"),
      })),
    );
    const read = await readScreen({ kind: "post", on: { event: note("1", "a"), author: "Ana" } }, lens);
    expect(read.total).toBe(60);
    expect(read.found).toHaveLength(40);
    expect(read.found.some((f) => f.event.pubkey[0] === "c")).toBe(true);
  });

  it("an article by its address, as its page asks for its comments", async () => {
    const article = note("1", "a", 1, [["d", "trams"]], 30023);
    await readScreen({ kind: "post", on: { event: article, author: "Ana" } }, lens);
    expect(h.replies.mock.calls[0][1]).toBe(`30023:${"a".repeat(64)}:trams`);
  });

  it("a person, a topic and a search, through the perspective their Search page uses", async () => {
    await readScreen({ kind: "person", pubkey: "a".repeat(64), name: "Ana" }, lens);
    expect(h.search.mock.lastCall![0]).toMatchObject({ query: expect.stringMatching(/^from:npub1\w+ sort:recent$/), tab: "notes" }); // prettier-ignore
    await readScreen({ kind: "topic", tag: "trams" }, lens);
    expect(h.search.mock.lastCall![0]).toMatchObject({ query: "#trams sort:recent", tab: "notes" });
    await readScreen({ kind: "search", query: "night trams", tab: "articles" }, lens);
    expect(h.search.mock.lastCall![0]).toMatchObject({ query: "night trams", tab: "articles" });
    expect(h.search.mock.lastCall![1]).toEqual({ pov: "nosfabrica", userPubkey: lens.me });
    // The page's own Top tab is a mix the relay is asked for as everything.
    await readScreen({ kind: "search", query: "trams", tab: "top" }, lens);
    expect(h.search.mock.lastCall![0]).toMatchObject({ tab: "all" });
  });
});
