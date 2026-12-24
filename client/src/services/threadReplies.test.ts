import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MinimalEvent } from "@/lib/noteRefs";

const relay = vi.hoisted(() => ({
  held: [] as unknown[],
  asked: [] as string[][],
  of: [] as string[][],
  sent: [] as unknown[][],
}));
vi.mock("@/services/nostr", async () => ({
  ...(await import("@/test/fakeNostr")).nostrReadDefaults,
  fetchEventsByFilter: async (filters: Array<{ "#e": string[] }>, relays: string[]) => {
    relay.of.push(relays);
    relay.sent.push(filters);
    const f = { "#e": filters.flatMap((one) => one["#e"] ?? []) };
    relay.asked.push(f["#e"]);
    return (relay.held as MinimalEvent[]).filter((e) => e.tags.some((t) => t[0] === "e" && f["#e"].includes(t[1])));
  },
  fetchEventsByIds: async (ids: string[]) => (relay.held as MinimalEvent[]).filter((e) => ids.includes(e.id)),
  fetchFromSearchRelayByFilters: async () => [],
}));
vi.mock("@/services/search", () => ({ fetchCommentsByAddress: async () => [] }));

import { PROFILE_RELAYS, SEARCH_RELAY } from "@/lib/relays";
import { __resetAsks, askAnswer } from "@/lib/askOnce";
import { askBelow, askReplies, askRepliesEarly, REPLIES_WINDOW, repliesKey } from "./threadReplies";

const hex = (c: string) => c.repeat(64);
const PAGE = hex("e");
const comment = (c: string, to: string, more: Partial<MinimalEvent> = {}): MinimalEvent => ({
  id: hex(c),
  kind: 1111,
  pubkey: hex("b"),
  created_at: 1,
  content: c,
  tags: [["e", to]],
  ...more,
});
const found = async (onPage: MinimalEvent[]) => (await askBelow(PAGE, onPage, [])).map((e) => e.content);

beforeEach(() => {
  relay.held = [];
  relay.asked = [];
  relay.of = [];
  relay.sent = [];
});

describe("askBelow", () => {
  it("follows the replies level by level, asking about each comment once", async () => {
    relay.held = [comment("2", hex("1")), comment("3", hex("2")), comment("4", hex("3"))];
    expect(await found([comment("1", PAGE)])).toEqual(["2", "3", "4"]);
    expect(relay.asked).toEqual([[hex("1")], [hex("2")], [hex("3")], [hex("4")]]);
  });

  it("leaves out what only mentions a comment", async () => {
    relay.held = [comment("2", hex("1"), { kind: 1, tags: [["e", hex("1"), "", "mention"]] })];
    expect(await found([comment("1", PAGE)])).toEqual([]);
  });

  it("asks by id for a comment that was answered but didn't come", async () => {
    relay.held = [comment("2", PAGE)];
    const orphan = comment("1", hex("2"), { tags: [["E", PAGE], ["e", hex("2")]] }); // prettier-ignore
    expect(await found([orphan])).toEqual(["2"]);
  });

  it("asks the search relay on its own, not among the others too", async () => {
    await askBelow(PAGE, [comment("1", PAGE)], PROFILE_RELAYS);
    expect(PROFILE_RELAYS).toContain(SEARCH_RELAY);
    expect(relay.of).toEqual([PROFILE_RELAYS.filter((url) => url !== SEARCH_RELAY)]);
  });
});

describe("a page's own replies", () => {
  const COORD = `30023:${hex("b")}:post`;

  it("are one REQ, each way of naming the page a filter with its own limit", async () => {
    await askReplies(PAGE, COORD, ["wss://one.example"]);
    expect(relay.sent).toHaveLength(1);
    expect(relay.sent[0]).toEqual([
      { "#e": [PAGE], kinds: [1, 1111, 1244], limit: 150 },
      { "#E": [PAGE], kinds: [1111, 1244], limit: 150 },
      { "#A": [COORD], kinds: [1111, 1244], limit: 150 },
      { "#a": [COORD], kinds: [1111, 1244], limit: 150 },
    ]);
  });

  it("asked for early, by its id, are then asked for by its address alone", async () => {
    __resetAsks();
    relay.held = [comment("1", PAGE)];
    askRepliesEarly(PAGE, []);
    const replies = await askReplies(PAGE, COORD, PROFILE_RELAYS);
    expect(replies.map((e) => e.content)).toEqual(["1"]);
    expect(relay.sent.map((filters) => filters.flatMap((f) => Object.keys(f as object)[0]))).toEqual([
      ["#e", "#E"],
      ["#A", "#a"],
    ]);
  });

  it("asked for early are the ask the thread joins", async () => {
    __resetAsks();
    relay.held = [comment("1", PAGE)];
    askRepliesEarly(PAGE, ["wss://hint.example"]);
    const thread = vi.fn(async () => []);
    const answer = await askAnswer(repliesKey(PAGE), REPLIES_WINDOW, thread);
    expect(answer).toHaveLength(1);
    expect(thread).not.toHaveBeenCalled();
    expect(relay.of[0]).toContain("wss://hint.example");
  });
});
