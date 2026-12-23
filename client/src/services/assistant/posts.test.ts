// @vitest-environment jsdom
/**
 * How the chat finds the post something is for, and the people a post names (services/assistant/posts).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { nip19, type NostrEvent } from "nostr-tools";

const h = vi.hoisted(() => ({
  byId: vi.fn(),
  byAddress: vi.fn(),
  short: vi.fn(),
  suggest: vi.fn(),
  contacts: vi.fn(),
}));
vi.mock("@/services/eventPageLoad", () => ({ loadEventForPage: h.byId, loadAddressForPage: h.byAddress }));
vi.mock("@/services/api", () => ({ apiClient: { resolveShortUrl: h.short } }));
vi.mock("@/services/assistant/search", () => ({ runAssistantSearch: h.suggest }));
vi.mock("@/services/nostr", () => ({
  fetchProfileMap: async () => new Map([["a".repeat(64), { name: "Ana" }]]),
}));
vi.mock("@/services/socialActions", () => ({
  fetchContactList: h.contacts,
  getFollowedPubkeys: (e: { tags: string[][] } | null) => new Set((e?.tags ?? []).map((t) => t[1])),
}));

import { findPeople, findPost } from "./posts";

const ANA = "a".repeat(64);
const ID = "deadbeef".repeat(8);
const post = { id: ID, pubkey: ANA, kind: 1, created_at: 1, content: "gm", tags: [], sig: "s" } as NostrEvent;

beforeEach(() => {
  vi.clearAllMocks();
  h.byId.mockResolvedValue([post]);
  h.byAddress.mockResolvedValue([post]);
  h.contacts.mockResolvedValue(null);
});

describe("finding a post", () => {
  it("takes one the conversation showed, by the start of its id, asking no relay", async () => {
    expect(await findPost("deadbeef", [{ event: post, author: "Ana" }])).toEqual({ event: post, author: "Ana" });
    expect(h.byId).not.toHaveBeenCalled();
  });

  it("reads one again that was kept without its signature, and its author's name where it wasn't read", async () => {
    expect(await findPost("deadbeef", [{ event: { ...post, sig: "" } }])).toEqual({ event: post, author: "Ana" });
    expect(h.byId.mock.calls[0][0].id).toBe(ID);
  });

  it("knows no other by the start of an id, nor one of two that start alike", async () => {
    expect(await findPost("deadbeef", [])).toBeNull();
    const twin = { ...post, id: "deadbeef" + "0".repeat(56) };
    expect(
      await findPost("deadbeef", [
        { event: post, author: "Ana" },
        { event: twin, author: "Bo" },
      ]),
    ).toBeNull();
  });

  it.each([
    ["an nevent", nip19.neventEncode({ id: ID, relays: ["wss://r.example/"] })],
    ["a nostr: link", `nostr:${nip19.noteEncode(ID)}`],
    ["a page with one in its address", `https://njump.example/${nip19.neventEncode({ id: ID })}?x=1`],
    ["a whole id", ID],
  ])("reads %s", async (_, ref) => {
    expect(await findPost(ref, [])).toEqual({ event: post, author: "Ana" });
    expect(h.byId.mock.calls[0][0].id).toBe(ID);
  });

  it("reads an article's address", async () => {
    await findPost(nip19.naddrEncode({ kind: 30023, pubkey: ANA, identifier: "x" }), []);
    expect(h.byAddress).toHaveBeenCalledWith(expect.objectContaining({ kind: 30023, pubkey: ANA, identifier: "x" }));
  });

  it("reads Brainstorm's own short link, and no other site's", async () => {
    h.short.mockResolvedValue({ kind: "event", key: ID, relays: [], path: `/e/${nip19.neventEncode({ id: ID })}` });
    expect(await findPost(`${window.location.origin}/s/AB3XK9QZ`, [])).toMatchObject({ author: "Ana" });
    expect(await findPost("https://elsewhere.example/s/AB3XK9QZ", [])).toBeNull();
    expect(h.short).toHaveBeenCalledTimes(1);
  });

  it("finds nothing in words, or where no relay has it", async () => {
    expect(await findPost("the tram post", [])).toBeNull();
    h.byId.mockResolvedValue([]);
    expect(await findPost(ID, [])).toBeNull();
  });
});

describe("finding who a name means", () => {
  const person = (c: string, name: string) => ({
    event: { ...post, id: c.repeat(64), pubkey: c.repeat(64), kind: 0, content: JSON.stringify({ name }) },
    author: name,
    rank: 1,
  });

  it("keeps those with that name, says who is followed, and leaves the person themselves out", async () => {
    h.suggest.mockResolvedValue({
      found: [
        person("b", "Maria Lopes"),
        person("c", "Santa Maria"),
        person("d", "Marian"),
        person("1", "Maria"),
        person("e", "maria"),
      ],
      more: false,
    });
    h.contacts.mockResolvedValue({ tags: [["p", "e".repeat(64)]] });
    const found = await findPeople("Maria", "1".repeat(64), "nosfabrica");
    expect(found.map((p) => [p.name, p.follows, p.why])).toEqual([
      ["maria", true, "You follow them"],
      ["Maria Lopes", false, expect.stringContaining("npub1")],
      ["Santa Maria", false, expect.stringContaining("npub1")],
    ]);
  });

  it("reads their follow list no more than it is handed, for many names in a row", async () => {
    h.suggest.mockResolvedValue({ found: [person("e", "Maria")], more: false });
    h.contacts.mockClear();
    const follows = async () => ({ tags: [["p", "e".repeat(64)]] }) as never;
    const found = await Promise.all([1, 2, 3].map(() => findPeople("Maria", "1".repeat(64), "nosfabrica", follows)));
    expect(found.map((f) => f[0].follows)).toEqual([true, true, true]);
    expect(h.contacts).not.toHaveBeenCalled();
  });

  it("doesn't take a search that failed for nobody having the name", async () => {
    h.suggest.mockRejectedValue(new Error("Search didn't answer"));
    await expect(findPeople("Maria", "1".repeat(64), "nosfabrica")).rejects.toThrow();
  });
});
