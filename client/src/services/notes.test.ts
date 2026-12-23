/** Publishing what the chat drafted, and asking relays to delete it (services/notes). */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NostrEvent } from "nostr-tools";

const h = vi.hoisted(() => ({ sign: vi.fn(), send: vi.fn() }));
const ME = "1".repeat(64);
vi.mock("@/accounts/signing", () => ({ requireActiveAccount: () => ({ pubkey: ME }), signAs: h.sign }));
vi.mock("@/services/nostr", () => ({ publishToRelays: h.send }));
vi.mock("@/lib/relayRouting", async (original) => ({
  ...(await original<typeof import("@/lib/relayRouting")>()),
  relayHintFor: () => undefined,
}));

import { deletePost, publishArticle, publishNote, publishRepost } from "./notes";

const theirs = { id: "e".repeat(64), pubkey: "a".repeat(64), kind: 1, created_at: 1, content: "?", tags: [], sig: "s" };

beforeEach(() => {
  vi.clearAllMocks();
  h.sign.mockImplementation(async (_: unknown, t: object) => ({ ...t, id: "9".repeat(64), pubkey: ME, sig: "s" }));
  h.send.mockResolvedValue({ success: true });
});

describe("publishing a post", () => {
  it("signs an answer as an answer", async () => {
    const sent = await publishNote({ text: "Yes.", answers: { event: theirs, author: "Ana" } });
    expect(sent.tags).toContainEqual(["e", theirs.id, "", "root", theirs.pubkey]);
    expect(h.send).toHaveBeenCalledWith(sent);
  });
  it("signs nothing while a name could be several people", async () => {
    const people = [{ name: "Maria", pubkey: null, choices: [{ pubkey: ME, name: "Maria L." }] }];
    await expect(publishNote({ text: "Thanks @Maria", people })).rejects.toThrow(/Maria/);
    expect(h.sign).not.toHaveBeenCalled();
  });
  it("signs nothing empty, and says so where no relay takes it", async () => {
    await expect(publishNote({ text: "  " })).rejects.toThrow(/nothing/);
    h.send.mockResolvedValue({ success: false });
    await expect(publishNote({ text: "gm" })).rejects.toThrow(/No relay/);
  });
});

describe("publishing an article", () => {
  const article = { id: "k3x9", title: "Trams", subtitle: "", body: "Words.", topics: [], at: 1 };
  it("signs it as long-form writing, and sends it where a post goes", async () => {
    const sent = await publishArticle(article);
    expect(sent.kind).toBe(30023);
    expect(sent.tags).toContainEqual(["d", "trams-k3x9"]);
    expect(h.send).toHaveBeenCalledWith(sent);
  });
  it("signs nothing unfinished, and says so where no relay takes it", async () => {
    await expect(publishArticle({ ...article, title: "" })).rejects.toThrow(/title/);
    expect(h.sign).not.toHaveBeenCalled();
    h.send.mockResolvedValue({ success: false });
    await expect(publishArticle(article)).rejects.toThrow(/No relay/);
  });
});

describe("reposting", () => {
  it("signs a repost of that post, and sends it where a post goes", async () => {
    const sent = await publishRepost(theirs as NostrEvent);
    expect(sent.kind).toBe(6);
    expect(JSON.parse(sent.content)).toEqual(theirs);
    expect(h.send).toHaveBeenCalledWith(sent);
  });
  it("signs nothing for what can't be, and says so where no relay takes it", async () => {
    await expect(publishRepost({ ...theirs, kind: 4 } as NostrEvent)).rejects.toThrow(/private/);
    expect(h.sign).not.toHaveBeenCalled();
    h.send.mockResolvedValue({ success: false });
    await expect(publishRepost(theirs as NostrEvent)).rejects.toThrow(/No relay/);
  });
});

describe("deleting one", () => {
  const mine = { ...theirs, id: "9".repeat(64), pubkey: ME, tags: [["p", theirs.pubkey]] } as NostrEvent;
  it("asks for that one, and tells whoever the post told", async () => {
    await deletePost(mine);
    expect(h.sign.mock.calls[0][1]).toEqual({
      kind: 5,
      content: "",
      tags: [
        ["e", mine.id],
        ["k", "1"],
        ["p", theirs.pubkey],
      ],
    });
  });
  it("won't for someone else's, and says so where no relay took it", async () => {
    await expect(deletePost(theirs as NostrEvent)).rejects.toThrow();
    expect(h.sign).not.toHaveBeenCalled();
    h.send.mockResolvedValue({ success: false });
    await expect(deletePost(mine)).rejects.toThrow(/No relay/);
  });
});
