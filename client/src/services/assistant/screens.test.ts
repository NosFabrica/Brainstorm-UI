/** What a screen's program may read (./screens): public events, by a filter that is checked and capped. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NostrEvent } from "nostr-tools";

const relays = vi.hoisted(() => ({ requestAllWithReach: vi.fn() }));
vi.mock("@/lib/relayRequest", async (original) => ({ ...(await original<object>()), ...relays }));

import { forgetSettled } from "@/lib/askOnce";
import { filterOf, readsFor } from "./screens";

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
    await expect(readsFor(ME, new Map()).events({ kinds: [1] })).rejects.toThrow("no relay answered");
  });
});
