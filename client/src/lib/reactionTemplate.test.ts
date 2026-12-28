import { describe, expect, it } from "vitest";
import type { NostrEvent } from "nostr-tools";
import { reactionOf, reactionTemplate } from "./reactionTemplate";

const on = { id: "1".repeat(64), pubkey: "a".repeat(64), kind: 1, created_at: 1, tags: [], content: "", sig: "s" };

describe("a reaction (NIP-25)", () => {
  it("names the post, its author and its kind", () => {
    expect(reactionTemplate(on as NostrEvent, "+", "wss://r")).toEqual({
      kind: 7,
      content: "+",
      tags: [["e", on.id, "wss://r", on.pubkey], ["p", on.pubkey], ["k", "1"]], // prettier-ignore
    });
  });
  it("names an article by its address too", () => {
    const article = { ...on, kind: 30023, tags: [["d", "x"]] } as NostrEvent;
    expect(reactionTemplate(article).tags).toContainEqual(["a", `30023:${on.pubkey}:x`, "", on.pubkey]);
  });
  it("is a like, or one emoji, and nothing else", () => {
    expect(["", "+", "🔥", "👍🏽", "🇵🇹", "❤️"].map(reactionOf)).toEqual(["+", "+", "🔥", "👍🏽", "🇵🇹", "❤️"]);
    expect(["-", "meh", "🔥🔥", ":soap:", "1"].map(reactionOf)).toEqual([null, null, null, null, null]);
  });
});
