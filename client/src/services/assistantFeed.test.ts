import { describe, expect, it } from "vitest";
import type { NostrEvent } from "nostr-tools";
import { pickFeed } from "./assistantFeed";
import { noteTemplate } from "./notes";

const A = "a".repeat(64);
const B = "b".repeat(64);
const note = (id: string, pubkey: string, created_at: number, over: Partial<NostrEvent> = {}): NostrEvent => ({
  id,
  pubkey,
  kind: 1,
  created_at,
  content: `post ${id}`,
  tags: [],
  sig: "",
  ...over,
});

describe("the feed the Assistant reads", () => {
  it("is posts, newest first, each once, without replies, the muted, or more than a few of one voice", () => {
    const events = [
      note("1", A, 10),
      note("2", A, 40),
      note("3", A, 30),
      note("4", A, 20),
      note("5", B, 50),
      note("5", B, 50),
      note("6", B, 60, { tags: [["e", "f".repeat(64), "", "reply"]] }),
      note("7", "c".repeat(64), 70),
      note("8", B, 5, { content: "  " }),
    ];
    const picked = pickFeed(events, { muted: new Set(["c".repeat(64)]), limit: 10 });
    expect(picked.map((e) => e.id)).toEqual(["5", "2", "3", "4"]);
    expect(pickFeed(events, { muted: new Set(), limit: 2 }).map((e) => e.id)).toEqual(["7", "5"]);
  });
});

describe("a post's template", () => {
  it("is the text, trimmed, with its hashtags as t tags once each", () => {
    expect(noteTemplate("  gm #Nostr and #nostr, #café_2 x#not ")).toEqual({
      kind: 1,
      content: "gm #Nostr and #nostr, #café_2 x#not",
      tags: [
        ["t", "nostr"],
        ["t", "café_2"],
      ],
    });
  });
});
