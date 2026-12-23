/** The searches on the person's dashboard as the chat reads them: counted as their dashboard counts them. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NostrEvent } from "nostr-tools";

const ME = "c".repeat(64);
const state = vi.hoisted(() => ({ all: [] as object[], locked: false, looked: [] as string[], marked: 0 }));
const NOW = Math.floor(Date.now() / 1000);
const post = (n: number, ago: number, by: string): NostrEvent => ({
  id: String(n).padStart(64, "0"),
  pubkey: by.repeat(64),
  kind: 1,
  content: `Post ${n}`,
  tags: [],
  created_at: NOW - ago,
  sig: "s",
});
vi.mock("@/services/savedSearches", () => ({
  lookAtSearches: async (me: string) => void state.looked.push(me),
  savedSearches: () => state.all,
  searchesLocked: () => state.locked,
  markLooked: () => void state.marked++,
}));
vi.mock("@/services/socialActions", async (original) => ({
  ...(await original<object>()),
  fetchContactList: async () => ({ tags: [["p", "a".repeat(64)]] }),
}));
vi.mock("@/services/nostr", async (original) => ({
  ...(await original<object>()),
  fetchProfileMap: async () => new Map([["a".repeat(64), { name: "Ana" }]]),
}));
vi.mock("./search", () => ({
  streamToEnd: async (query: string) => {
    if (query.startsWith("down")) throw new Error("no answer");
    const events = [post(1, 10, "a"), post(2, 20, "b"), post(3, 30, "c"), post(4, 500, "a")];
    return { hits: events.map((event) => ({ event, author: null, rank: null })), more: false };
  },
}));
import { readKept } from "./keptSearches";

const saved = (query: string) => ({ query, tab: "all", at: 1, looked: NOW - 100 });
beforeEach(() => Object.assign(state, { all: [], locked: false, looked: [], marked: 0 }));

describe("reading the dashboard's searches for the chat", () => {
  it("counts what is new since they last looked, leaving out their own, and counts none as looked at", async () => {
    state.all = [saved("honey"), saved("honey reach:follows"), saved("down")];
    const { searches } = await readKept(ME, "mywot");
    expect(state.looked).toEqual([ME]);
    expect(searches.map((s) => s.fresh)).toEqual([2, 1, null]);
    expect(searches[0].newest[0]).toMatchObject({ author: "Ana", event: { content: "Post 1" } });
    expect(state.marked).toBe(0);
  });
  it("says where they are locked", async () => {
    state.locked = true;
    expect(await readKept(ME, "mywot")).toEqual({ locked: true, searches: [] });
  });
});
