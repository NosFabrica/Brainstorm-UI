// @vitest-environment node
/** What an answer is written from: the conversation above it, what others said, and how the person writes. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NostrEvent } from "nostr-tools";

const relay = vi.hoisted(() => ({
  events: [] as unknown[],
  muted: [] as string[],
  never: false,
  asked: [] as string[],
}));
const matching = (want: (e: NostrEvent) => boolean) => (relay.events as NostrEvent[]).filter(want);
vi.mock("@/services/eventPageLoad", () => ({
  loadEventForPage: async ({ id }: { id: string }) =>
    relay.never ? new Promise(() => {}) : matching((e) => e.id === id),
  loadAddressForPage: async (a: { pubkey: string; identifier: string }) =>
    matching((e) => e.pubkey === a.pubkey && e.tags.some((t) => t[0] === "d" && t[1] === a.identifier)),
}));
type Asked = { authors?: string[]; kinds?: number[] };
const read = (f: Asked) => {
  relay.asked.push(...(f.authors ?? []));
  return matching((e) => !!f.authors?.includes(e.pubkey) && !!f.kinds?.includes(e.kind));
};
vi.mock("@/services/threadReplies", async (original) => ({
  ...(await original<typeof import("@/services/threadReplies")>()),
  askReplies: async (id: string) => matching((e) => e.tags.some((t) => t[0] === "e" && t[1] === id)),
}));
vi.mock("@/services/nostr", async () => ({
  ...(await import("@/test/fakeNostr")).nostrReadDefaults,
  fetchProfileMap: async (pks: string[]) => new Map(pks.map((pk) => [pk, { name: `name-${pk[0]}` }])),
  // As the real one does, it says nothing of an event that was blanked.
  fetchEventsByFilter: async (f: Asked) => read(f).filter((e) => !isBlankEvent(e)),
}));
vi.mock("@/lib/relayRequest", async (original) => ({
  ...(await original<typeof import("@/lib/relayRequest")>()),
  requestAll: async (_relays: string[], f: Asked) => read(f),
}));
vi.mock("@/lib/relayRouting", async (original) => ({
  ...(await original<typeof import("@/lib/relayRouting")>()),
  outboxRelays: async () => ["wss://relay.test/"],
}));
vi.mock("@/services/socialActions", () => ({
  fetchMuteList: async () => null,
  getMutedPubkeys: () => new Set(relay.muted),
}));

import { __resetAsks } from "@/lib/askOnce";
import { isBlankEvent } from "@/lib/blankEvent";
import { setOwnVoice } from "@/lib/ownVoice";
import { readAround, readOwnArticles, readOwnPosts } from "./answering";

const ME = "f".repeat(64);
let made = 0;
const says = (content: string, by: string, tags: string[][] = [], kind = 1): NostrEvent => ({
  id: (++made).toString(16).padStart(64, "0"),
  pubkey: by.repeat(64),
  kind,
  created_at: 1_700_000_000 + made,
  content,
  tags,
  sig: "s",
});
const to = (root: NostrEvent, parent = root) =>
  parent === root
    ? [["e", root.id, "", "root"]]
    : [
        ["e", root.id, "", "root"],
        ["e", parent.id, "", "reply"],
      ];
const holds = (...events: NostrEvent[]) => void (relay.events = events);
const words = (posts: { event: NostrEvent }[]) => posts.map((p) => p.event.content);

beforeEach(() => {
  __resetAsks();
  setOwnVoice(true);
  Object.assign(relay, { events: [], muted: [], never: false, asked: [] });
});

describe("what an answer is written from", () => {
  it("is the conversation above it, from the first post down", async () => {
    const root = says("See you Tuesday", "f");
    const one = says("Where?", "a", to(root));
    const two = says("The usual", "f", to(root, one));
    const three = says("It is :)", "b", to(root, two));
    holds(root, one, two, three);
    const around = await readAround({ event: three, author: "Bo" }, ME);
    expect(words(around.above)).toEqual(["See you Tuesday", "Where?", "The usual"]);
    expect(around.above[1].author).toBe("name-a");
  });

  it("is the article a comment is on", async () => {
    const article = says("Trams all night.", "a", [["d", "trams"]], 30023);
    const comment = says(
      "Agreed",
      "b",
      [
        ["A", `30023:${article.pubkey}:trams`],
        ["a", `30023:${article.pubkey}:trams`],
      ],
      1111,
    );
    holds(article, comment);
    expect(words((await readAround({ event: comment, author: "Bo" }, ME)).above)).toEqual(["Trams all night."]);
  });

  it("has what a few others answered, and nobody they muted", async () => {
    const root = says("Best tram?", "a");
    const replies = ["b", "c", "d", "1", "2", "3", "4"].map((by) => says(`from ${by}`, by, to(root)));
    holds(root, ...replies);
    relay.muted = ["c".repeat(64)];
    const { others } = await readAround({ event: root, author: "Ana" }, ME);
    expect(others).toHaveLength(5);
    expect(words(others)).not.toContain("from c");
  });

  it("knows how they write from their own words, replies before posts, links and reposts left out", async () => {
    const root = says("Best tram?", "a");
    holds(
      root,
      says("A long thought about cities.", "f"),
      ...["ha, true", "no way!", "same here", "ok see you"].map((t) => says(t, "f", to(root))),
      says("https://example.com/story", "f"),
      says("{}", "f", [], 6),
    );
    const { mine } = await readAround({ event: root, author: "Ana" }, ME);
    expect(mine).toEqual(["ok see you", "same here", "no way!", "ha, true", "A long thought about cities."]);
  });

  it("doesn't guess at their way of writing from a post or two", async () => {
    const root = says("Best tram?", "a");
    holds(root, says("gm", "f"));
    expect((await readAround({ event: root, author: "Ana" }, ME)).mine).toEqual([]);
  });

  it("goes on with what is in hand where relays don't answer", async () => {
    vi.useFakeTimers();
    const reply = says("It is :)", "b", [["e", "9".repeat(64), "", "root"]]);
    relay.never = true;
    const read = readAround({ event: reply, author: "Bo" }, ME);
    await vi.advanceTimersByTimeAsync(5_000);
    expect((await read).above).toEqual([]);
    vi.useRealTimers();
  });
});

describe("how the person writes, for something new", () => {
  const root = says("Best tram?", "a");

  it("is what they began themselves, the newest first, as they laid it out, then their replies", async () => {
    holds(
      says("ha, true", "f", to(root)),
      says("One line.\n\nThen another https://example.com/x", "f"),
      says("gm", "f"),
      says("Rain again.", "f"),
      says("somebody else's", "b"),
    );
    expect(await readOwnPosts(ME)).toEqual(["Rain again.", "gm", "One line.\n\nThen another", "ha, true"]);
  });

  it("is nothing where they have posted too little to tell", async () => {
    holds(says("gm", "f"), says("Rain again.", "f"), says("ha, true", "f"));
    expect(await readOwnPosts(ME)).toEqual([]);
  });

  it("isn't asked for where they turned it off, for a post or for an answer", async () => {
    holds(root, ...["one", "two", "three", "four", "five"].map((t) => says(t, "f")));
    setOwnVoice(false);
    expect(await readOwnPosts(ME)).toEqual([]);
    expect((await readAround({ event: root, author: "Ana" }, ME)).mine).toEqual([]);
    expect(relay.asked).toEqual([]);
    setOwnVoice(true);
    expect(await readOwnPosts(ME)).toHaveLength(5);
  });

  it("reads no article they took back, though a relay still has it", async () => {
    const piece = "I went down to the depot and asked who chose the hour of the last tram. ".repeat(8);
    const old = says(piece, "f", [["d", "x"]], 30023);
    const back = {
      ...says(
        "",
        "f",
        [
          ["d", "x"],
          ["deleted", "true"],
        ],
        30023,
      ),
      created_at: old.created_at + 1,
    };
    holds(old, back);
    expect(await readOwnArticles(ME)).toEqual([]);
  });

  it("has their articles read apart from their posts, and not where they turned it off", async () => {
    const piece = "I went down to the depot and asked who chose the hour of the last tram. ".repeat(8).trim();
    holds(
      says(
        piece,
        "f",
        [
          ["d", "x"],
          ["title", "Trams"],
        ],
        30023,
      ),
      ...["one", "two", "three", "four"].map((t) => says(t, "f")),
    );
    expect(await readOwnArticles(ME)).toEqual([`# Trams\n\n${piece}`]);
    expect(await readOwnPosts(ME)).toHaveLength(4);
    setOwnVoice(false);
    relay.asked = [];
    expect(await readOwnArticles(ME)).toEqual([]);
    expect(relay.asked).toEqual([]);
  });
});
