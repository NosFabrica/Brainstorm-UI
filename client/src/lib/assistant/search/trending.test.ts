/**
 * What's trending, as the chat's search counts it (lib/assistant/search/trending): the talk about
 * each post, each person once for each way they took part, and the posts ordered by it.
 */
import { describe, expect, it } from "vitest";
import type { NostrEvent } from "nostr-tools";
import { byTalk, engagementOf, talkOf } from "@/lib/assistant/search/trending";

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
const zapOf = (target: NostrEvent, payer: string, msats: number) =>
  ev(9735, "e".repeat(64), [
    ["p", target.pubkey],
    ["e", target.id],
    ["bolt11", ""],
    [
      "description",
      JSON.stringify({
        kind: 9734,
        pubkey: payer,
        tags: [
          ["amount", String(msats)],
          ["e", target.id],
        ],
        content: "",
      }),
    ],
  ]);

describe("how much a post was talked about", () => {
  const one = post("1", A);
  const two = post("2", B);

  it("counts each person once a way, never the post's own author, never a thumbs-down, each event once", () => {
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
      zapOf(one, D, 21_000),
      zapOf(two, B, 1_000), // its author zapping their own post
      zapOf(one, D, 1_000), // the same payer again
    ];
    const counts = engagementOf(events, [one, two]);
    // What a zap came to is its invoice's word, and these carry none to read.
    expect(counts.get(one.id)).toEqual({ replies: 1, reposts: 1, reactions: 1, zaps: 1, sats: 0 });
    expect(counts.get(two.id)).toEqual({ replies: 0, reposts: 0, reactions: 0, zaps: 0, sats: 0 });
    // A reply says most, a reaction least, a zap a repost's worth.
    expect(talkOf(counts.get(one.id)!)).toBe(3 + 2 + 1 + 2);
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
