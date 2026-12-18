/**
 * What's trending, as the chat's search counts it (lib/assistant/search/trending): the talk about
 * each post, each person once for each way they took part, only the people whose trust counts,
 * and the posts ordered by it.
 */
import { describe, expect, it } from "vitest";
import { finalizeEvent, generateSecretKey, getPublicKey, type NostrEvent } from "nostr-tools";
import { addressOf, byTalk, engagementOf, talkersOf, talkOf } from "@/lib/assistant/search/trending";

const A = "a".repeat(64);
const B = "b".repeat(64);
const C = "c".repeat(64);
const D = "d".repeat(64);
let n = 0;
const ev = (kind: number, pubkey: string, tags: string[][], content = ""): NostrEvent => ({
  id: String(++n).padStart(64, "f"),
  pubkey,
  kind,
  created_at: 1,
  content,
  tags,
  sig: "",
});
const post = (id: string, pubkey: string): NostrEvent => ({ ...ev(1, pubkey, []), id: id.padStart(64, "0") });

/** A receipt carrying a request its payer signed (NIP-57), as a wallet publishes it. */
const signedZap = (target: NostrEvent, payer: Uint8Array) => {
  const request = finalizeEvent(
    {
      kind: 9734,
      created_at: 1,
      content: "",
      tags: [
        ["p", target.pubkey],
        ["e", target.id],
      ],
    },
    payer,
  );
  return ev(9735, "e".repeat(64), [
    ["p", target.pubkey],
    ["e", target.id],
    ["bolt11", ""],
    ["description", JSON.stringify(request)],
  ]);
};
/** One naming a payer who signed nothing: anyone can publish it. */
const forgedZap = (target: NostrEvent, payer: string) =>
  ev(9735, "e".repeat(64), [
    ["p", target.pubkey],
    ["e", target.id],
    ["bolt11", ""],
    ["description", JSON.stringify({ kind: 9734, pubkey: payer, tags: [["e", target.id]], content: "" })],
  ]);

describe("how much a post was talked about", () => {
  const one = post("1", A);
  const two = post("2", B);

  it("counts each person once a way, never the post's own author, never a thumbs-down, each event once", () => {
    const payer = generateSecretKey();
    const reply = ev(1, B, [["e", one.id, "", "root"]]);
    const events = [
      reply,
      reply, // the same event from a second relay
      ev(1, B, [["e", one.id, "", "root"]]), // a second reply from the same person
      ev(1, A, [["e", one.id, "", "root"]]), // the author answering in their own thread
      ev(6, C, [["e", one.id]]),
      ev(7, C, [["e", one.id]], "+"),
      ev(7, D, [["e", one.id]], "-"),
      ev(7, D, [["e", "9".repeat(64)]], "+"), // about a post that isn't one of these
      signedZap(one, payer),
      signedZap(one, payer), // the same payer again
    ];
    const counts = engagementOf(events, [one, two]);
    // What a zap came to is its invoice's word, and these carry none to read.
    expect(counts.get(one.id)).toEqual({ replies: 1, reposts: 1, reactions: 1, zaps: 1, sats: 0 });
    expect(counts.get(two.id)).toEqual({ replies: 0, reposts: 0, reactions: 0, zaps: 0, sats: 0 });
    // A reply says most, a reaction least, a zap a repost's worth.
    expect(talkOf(counts.get(one.id)!)).toBe(3 + 2 + 1 + 2);
  });

  it("counts a zap only where its payer signed the request: a receipt can name anyone", () => {
    const forged = Array.from({ length: 10 }, (_, i) => forgedZap(one, String(i).repeat(64)));
    expect(engagementOf(forged, [one]).get(one.id)!.zaps).toBe(0);
    expect(talkersOf(forged)).toEqual([]);
  });

  it("counts only the people whose trust counts, so new keys and spam can't make a post trending", () => {
    const strangers = Array.from({ length: 30 }, (_, i) => ev(7, `${i}`.padStart(64, "7"), [["e", one.id]], "+"));
    const events = [...strangers, ev(7, C, [["e", one.id]], "+"), ev(1, D, [["e", one.id]])];
    const trusted = new Set([C, D]);
    expect(engagementOf(events, [one], (pk) => trusted.has(pk)).get(one.id)).toMatchObject({
      reactions: 1,
      replies: 1,
    });
    // Whose trust is asked: everyone who took part, once.
    expect(talkersOf(events)).toHaveLength(32);
  });

  it("finds an article's talk by its address, and a comment's by its parent", () => {
    const article: NostrEvent = { ...ev(30023, A, [["d", "essay"]]), id: "3".padStart(64, "0") };
    const thread: NostrEvent = { ...ev(11, B, []), id: "4".padStart(64, "0") };
    const addr = addressOf(article)!;
    expect(addr).toBe(`30023:${A}:essay`);
    const events = [
      // NIP-25 on an addressable event: an `e` for one version (an older one here) and its `a`.
      ev(7, C, [
        ["e", "8".repeat(64)],
        ["a", addr],
      ]),
      ev(16, D, [["a", addr]]),
      // NIP-22: a top-level comment names the thread as root and as parent; a reply to a comment names the comment.
      ev(1111, C, [
        ["E", thread.id],
        ["K", "11"],
        ["e", thread.id],
        ["k", "11"],
      ]),
      ev(1111, D, [
        ["E", thread.id],
        ["e", "5".repeat(64)],
      ]),
    ];
    const counts = engagementOf(events, [article, thread]);
    expect(counts.get(article.id)).toMatchObject({ reactions: 1, reposts: 1 });
    expect(counts.get(thread.id)).toMatchObject({ replies: 1 });
  });

  it("orders by it, the most first, and keeps the relay's order between posts talked about alike", () => {
    const three = post("3", C);
    const counts = engagementOf(
      [ev(7, A, [["e", three.id]], "+"), ev(7, B, [["e", three.id]], "🔥")],
      [one, two, three],
    );
    const ordered = byTalk(
      [one, two, three].map((event) => ({ event })),
      counts,
    );
    expect(ordered.map((f) => f.event.id)).toEqual([three.id, one.id, two.id]);
    expect(ordered[0].engagement.reactions).toBe(2);
  });
});

it("knows a payer only from a request they signed", () => {
  const sk = generateSecretKey();
  const target = post("6", A);
  expect(talkersOf([signedZap(target, sk)])).toEqual([getPublicKey(sk)]);
});
