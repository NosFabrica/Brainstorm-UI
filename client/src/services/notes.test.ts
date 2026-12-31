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
  outboxRelaysFromDb: () => ["wss://mine.test/", "wss://two.test/"],
}));

import {
  deletePost,
  publishArticle,
  publishMade,
  publishNote,
  publishRepost,
  Unconfirmed,
  publishThread,
  type ThreadSent,
} from "./notes";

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
    expect(h.send.mock.calls[0][0]).toEqual(sent);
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

describe("publishing a post with files", () => {
  const photo = { kind: "photo" as const, url: "https://f.test/a", type: "image/jpeg", hash: "a".repeat(64), alt: "" };
  it("needs no words, and is what it was made as", async () => {
    expect((await publishNote({ text: "", files: [photo] })).content).toBe(photo.url);
    expect((await publishNote({ text: "", files: [photo], as: "photos", title: "Trams" })).kind).toBe(20);
  });
  it("signs none that isn't whole", async () => {
    await expect(publishNote({ text: "Hi", as: "photos", title: "Trams" })).rejects.toThrow("Add a photo first.");
    await expect(publishNote({ text: "Hi", as: "photos", files: [photo] })).rejects.toThrow("Give it a title first.");
    expect(h.sign).not.toHaveBeenCalled();
  });
  it("begins a thread with them, words or none", async () => {
    const all = await publishThread({ text: "", then: ["And then."], files: [photo] }, undefined, () => {});
    expect(all.map((e) => e.content)).toEqual([photo.url, "And then."]);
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

describe("publishing an event or a poll", () => {
  const soon = new Date(Date.now() + 86_400_000 * 3).toISOString().slice(0, 10);
  const event = { key: "event-1", text: "Tram night", makes: { what: "event" as const, date: soon, zone: "UTC" } };
  const poll = { key: "poll-1", text: "Best line?", makes: { what: "poll" as const, options: ["The 28", "The 15"] } };
  it("signs an event under its draft's own name, so sending it again is the same event", async () => {
    const sent = await publishMade(event);
    expect(sent.kind).toBe(31922);
    expect(sent.tags).toContainEqual(["d", "event-1"]);
    expect(h.send).toHaveBeenCalledWith(sent);
  });
  it("asks for a poll's votes where the person posts", async () => {
    const sent = await publishMade(poll);
    expect(sent.kind).toBe(1068);
    expect(sent.tags.filter((t) => t[0] === "relay").map((t) => t[1])).toEqual(["wss://mine.test/", "wss://two.test/"]);
  });
  it("signs nothing that isn't ready, and says so where no relay takes it", async () => {
    await expect(publishMade({ ...event, text: "" })).rejects.toThrow(/title/);
    expect(h.sign).not.toHaveBeenCalled();
    h.send.mockResolvedValue({ success: false });
    await expect(publishMade(poll)).rejects.toThrow(/No relay/);
  });
  it("asks for an event to be deleted by its address too, so no version of it stays", async () => {
    await deletePost(await publishMade(event));
    expect(h.sign.mock.calls[1][1].tags).toEqual([
      ["e", "9".repeat(64)],
      ["a", `31922:${ME}:event-1`],
      ["k", "31922"],
    ]);
  });
});

describe("reposting", () => {
  it("signs a repost of that post, and sends it where a post goes", async () => {
    const sent = await publishRepost(theirs as NostrEvent);
    expect(sent.kind).toBe(6);
    expect(JSON.parse(sent.content)).toEqual(theirs);
    expect(h.send.mock.calls[0][0]).toEqual(sent);
  });
  it("signs nothing for what can't be, and says so where no relay takes it", async () => {
    await expect(publishRepost({ ...theirs, kind: 4 } as NostrEvent)).rejects.toThrow(/private/);
    expect(h.sign).not.toHaveBeenCalled();
    h.send.mockResolvedValue({ success: false });
    await expect(publishRepost(theirs as NostrEvent)).rejects.toThrow(/No relay/);
  });
});

describe("one no relay answered for", () => {
  it("comes back as it was signed, to be sent again", async () => {
    h.send.mockResolvedValue({ success: false, unanswered: true, error: "timed out" });
    const failed = await publishRepost(theirs as NostrEvent).catch((e) => e);
    expect(failed).toBeInstanceOf(Unconfirmed);
    expect(failed.event).toEqual(h.send.mock.calls[0][0]);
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

describe("publishing a thread", () => {
  const thread = { text: "One.", then: ["Two.", "Three."] };
  // Each signed event its own id, as real ones have.
  const signing = () => {
    let n = 0;
    h.sign.mockImplementation(async (_: unknown, t: object) => ({
      ...t,
      id: String(++n).repeat(64),
      pubkey: ME,
      sig: "s",
    }));
  };
  const sentTexts = () => h.send.mock.calls.map(([e]) => (e as NostrEvent).content);

  it("sends them in order, each answering the one before, all under the first", async () => {
    signing();
    const steps: ThreadSent[] = [];
    const out = await publishThread(thread, undefined, (now) => steps.push(now));
    expect(sentTexts()).toEqual(["One.", "Two.", "Three."]);
    const [one, two, three] = out;
    expect(one.tags).toEqual([]);
    expect(two.tags).toEqual([["e", one.id, "", "root", ME]]);
    expect(three.tags).toEqual([
      ["e", one.id, "", "root"],
      ["e", two.id, "", "reply", ME],
    ]);
    // Later than the one before, or readers put them out of order.
    expect(two.created_at).toBeGreaterThan(one.created_at);
    expect(three.created_at).toBeGreaterThan(two.created_at);
    expect(steps.map((s) => [s.out.length, !!s.signed])).toEqual([
      [0, true],
      [1, false],
      [1, true],
      [2, false],
      [2, true],
      [3, false],
    ]);
  });

  it("stops where one doesn't go out, and goes on from there with the very same one", async () => {
    signing();
    let sent: ThreadSent | undefined;
    const keep = (now: ThreadSent) => (sent = now);
    h.send.mockResolvedValueOnce({ success: true }).mockResolvedValueOnce({ success: false });
    await expect(publishThread(thread, undefined, keep)).rejects.toThrow(/No relay/);
    expect(sent!.out).toHaveLength(1);
    const waiting = sent!.signed!;
    expect(waiting.content).toBe("Two.");
    const out = await publishThread(thread, sent, keep);
    expect(out[1]).toEqual(waiting);
    expect(sentTexts()).toEqual(["One.", "Two.", "Two.", "Three."]);
    // Signed once each: sent twice, it is one post.
    expect(h.sign).toHaveBeenCalledTimes(3);
  });

  it("stops where the person says no to signing one, and leaves it theirs to change", async () => {
    signing();
    let sent: ThreadSent | undefined;
    h.sign.mockImplementationOnce(async (_: unknown, t: object) => ({
      ...t,
      id: "1".repeat(64),
      pubkey: ME,
      sig: "s",
    }));
    h.sign.mockRejectedValueOnce(new Error("no"));
    await expect(publishThread(thread, undefined, (now) => (sent = now))).rejects.toThrow("no");
    expect(sent).toEqual({ out: [expect.objectContaining({ content: "One." })] });
  });

  it("signs none of it while a name in any of it could be several people, or one of them is empty", async () => {
    const people = [{ name: "Maria", pubkey: null, choices: [{ pubkey: ME, name: "Maria L." }] }];
    await expect(publishThread({ text: "One.", then: ["@Maria"], people }, undefined, () => {})).rejects.toThrow(
      /Maria/,
    );
    await expect(publishThread({ text: "One.", then: [" "] }, undefined, () => {})).rejects.toThrow(/nothing/);
    expect(h.sign).not.toHaveBeenCalled();
  });

  it("starting as a reply, stays in that conversation, and tells its author once", async () => {
    signing();
    const out = await publishThread({ ...thread, answers: { event: theirs, author: "Ana" } }, undefined, () => {});
    expect(out[0].tags).toContainEqual(["p", theirs.pubkey]);
    expect(out[1].tags).toEqual([
      ["e", theirs.id, "", "root"],
      ["e", out[0].id, "", "reply", ME],
    ]);
  });

  it("won't go on under another account", async () => {
    signing();
    const other = { ...theirs, pubkey: "2".repeat(64) } as NostrEvent;
    await expect(publishThread(thread, { out: [other] }, () => {})).rejects.toThrow(/account/);
    expect(h.sign).not.toHaveBeenCalled();
  });
});

it("asks for all of a thread to be deleted at once", async () => {
  const mine = (id: string, tags: string[][] = []) =>
    ({ ...theirs, id: id.repeat(64), pubkey: ME, tags }) as NostrEvent;
  await deletePost(mine("1", [["p", "a".repeat(64)]]), mine("2", [["p", "a".repeat(64)]]));
  const { tags } = h.sign.mock.calls[0][1] as NostrEvent;
  expect(tags.filter((t) => t[0] === "e").map((t) => t[1])).toEqual(["1".repeat(64), "2".repeat(64)]);
  expect(tags.filter((t) => t[0] === "k")).toEqual([["k", "1"]]);
  expect(tags.filter((t) => t[0] === "p")).toHaveLength(1);
});
