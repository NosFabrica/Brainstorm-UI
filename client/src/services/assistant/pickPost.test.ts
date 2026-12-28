// @vitest-environment jsdom
/** Finding a post to answer or quote: by who wrote it, by its words, or by a link to it. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NostrEvent } from "nostr-tools";
import { neventEncode, npubEncode } from "nostr-tools/nip19";

const h = vi.hoisted(() => ({ search: vi.fn(), post: vi.fn(), people: vi.fn() }));
vi.mock("@/services/assistant/search", () => ({ runAssistantSearch: h.search, searchPovNow: () => "nosfabrica" }));
vi.mock("@/services/assistant/posts", () => ({ findPost: h.post, findPeople: h.people }));

import { isPostLink, postsFor } from "./pickPost";

const ME = "0".repeat(64);
const ANA = "a".repeat(64);
const note = (id: string, over: Partial<NostrEvent> = {}): NostrEvent => ({
  id: id.repeat(64),
  pubkey: ANA,
  kind: 1,
  created_at: 1,
  content: id,
  tags: [],
  sig: "s",
  ...over,
});
const found = (...events: NostrEvent[]) => ({
  found: events.map((event) => ({ event, author: "Ana", rank: 1 })),
  more: false,
});
const LINK = neventEncode({ id: "b".repeat(64) });

beforeEach(() => {
  h.search.mockReset().mockResolvedValue(found());
  h.people.mockReset().mockResolvedValue([]);
  h.post.mockReset().mockResolvedValue(null);
});

describe("finding a post to answer", () => {
  it("has the latest of the person of that name first, then the posts with those words, each once", async () => {
    h.people.mockResolvedValue([{ pubkey: ANA, name: "Ana", follows: true }]);
    h.search.mockImplementation(async ({ query }: { query: string }) =>
      query.includes(npubEncode(ANA)) ? found(note("1"), note("2")) : found(note("2"), note("3")),
    );
    expect((await postsFor("ana", ME)).map((p) => p.event.content)).toEqual(["1", "2", "3"]);
  });

  it("still has the posts with those words where names can't be looked up", async () => {
    h.people.mockRejectedValue(new Error("no"));
    h.search.mockResolvedValue(found(note("3")));
    expect(await postsFor("trams", ME)).toHaveLength(1);
  });

  it("says it couldn't look, where the search itself fails: that is not finding nothing", async () => {
    h.search.mockRejectedValue(new Error("no relay"));
    await expect(postsFor("trams", ME)).rejects.toThrow();
  });

  it("offers nothing that can't be answered", async () => {
    h.search.mockResolvedValue(found(note("1", { content: "" }), note("2", { kind: 7 }), note("3")));
    expect((await postsFor("x1", ME)).map((p) => p.event.content)).toEqual(["3"]);
  });

  it("reads a link as the one post it is to, and searches for nothing", async () => {
    h.post.mockResolvedValue({ event: note("b"), author: "Ana" });
    expect(await postsFor(`https://njump.me/${LINK}`, ME)).toHaveLength(1);
    expect(h.search).not.toHaveBeenCalled();
  });
});

it("knows a link to a post from words, and from a link with words", () => {
  expect(
    [LINK, `nostr:${LINK}`, `https://njump.me/${LINK}`, `${window.location.origin}/s/abc123`].map(isPostLink),
  ).toEqual([true, true, true, true]);
  expect(["trams", `see ${LINK}`, "https://example.com/a", ""].map(isPostLink)).toEqual([false, false, false, false]);
});
