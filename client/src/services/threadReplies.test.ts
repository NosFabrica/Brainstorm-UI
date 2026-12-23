import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MinimalEvent } from "@/lib/noteRefs";

const relay = vi.hoisted(() => ({ held: [] as unknown[], asked: [] as string[][], of: [] as string[][] }));
vi.mock("@/services/nostr", async () => ({
  ...(await import("@/test/fakeNostr")).nostrReadDefaults,
  fetchEventsByFilter: async (f: { "#e": string[] }, relays: string[]) => {
    relay.of.push(relays);
    relay.asked.push(f["#e"]);
    return (relay.held as MinimalEvent[]).filter((e) => e.tags.some((t) => t[0] === "e" && f["#e"].includes(t[1])));
  },
  fetchEventsByIds: async (ids: string[]) => (relay.held as MinimalEvent[]).filter((e) => ids.includes(e.id)),
  fetchFromSearchRelayByFilters: async () => [],
}));

import { PROFILE_RELAYS, SEARCH_RELAY } from "@/lib/relays";
import { askBelow } from "./threadReplies";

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
