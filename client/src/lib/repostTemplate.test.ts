/** The event a repost is (NIP-18). */
import { describe, expect, it } from "vitest";
import type { NostrEvent } from "nostr-tools";
import { repostTemplate } from "./repostTemplate";

const ANA = "a".repeat(64);
const post = (over: Partial<NostrEvent> = {}): NostrEvent => ({
  id: "e".repeat(64),
  pubkey: ANA,
  kind: 1,
  created_at: 5,
  content: "gm",
  tags: [["t", "gm"]],
  sig: "5".repeat(128),
  ...over,
});
const RELAY = "wss://relay.test/";

describe("a repost", () => {
  it("of a post is a kind 6: the post in it, where it is, and who is told", () => {
    const { kind, content, tags } = repostTemplate(post(), RELAY);
    expect(kind).toBe(6);
    expect(JSON.parse(content)).toEqual(post());
    expect(tags).toEqual([
      ["e", "e".repeat(64), RELAY],
      ["p", ANA],
    ]);
  });

  it("carries nothing of ours that was put on the post while it was shown", () => {
    const shown = { ...post(), seenBy: ["x"] } as NostrEvent;
    expect(Object.keys(JSON.parse(repostTemplate(shown, RELAY).content)).sort()).toEqual([
      "content",
      "created_at",
      "id",
      "kind",
      "pubkey",
      "sig",
      "tags",
    ]);
  });

  it("of anything else is a kind 16, which says what it is and its address", () => {
    const article = post({ kind: 30023, tags: [["d", "trams"]] });
    const { kind, tags } = repostTemplate(article, RELAY);
    expect(kind).toBe(16);
    expect(tags).toEqual([
      ["e", article.id, RELAY],
      ["a", `30023:${ANA}:trams`, RELAY],
      ["k", "30023"],
      ["p", ANA],
    ]);
  });

  it("points to what its author keeps from being copied, and doesn't copy it (NIP-70)", () => {
    expect(repostTemplate(post({ tags: [["-"]] }), RELAY).content).toBe("");
  });
});
