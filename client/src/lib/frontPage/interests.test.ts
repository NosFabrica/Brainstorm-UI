import { describe, expect, it } from "vitest";
import type { NostrEvent } from "nostr-tools";
import { firstOfCopies, isAbout, linksTo, readerInterests, searchWords } from "./interests";

const ev = (over: Partial<NostrEvent>): NostrEvent =>
  ({
    id: "0".repeat(64),
    pubkey: "bb".repeat(32),
    kind: 1,
    created_at: 1,
    content: "",
    tags: [],
    sig: "",
    ...over,
  }) as NostrEvent;

describe("searchWords", () => {
  it("lower-cases a phrase and keeps its words", () => {
    expect(searchWords("AI Agents")).toBe("ai agents");
    expect(searchWords("  Rock 'n' Roll  ")).toBe("rock n' roll");
    expect(searchWords("São Paulo FC")).toBe("são paulo fc");
  });

  it("can add words to a search but never an operator", () => {
    expect(searchWords("observer:abc sort:rank")).toBe("observer abc sort rank");
    expect(searchWords("filter:rank:gte:0 include:spam")).toBe("filter rank gte 0 include spam");
    expect(searchWords("-bitcoin")).toBe("bitcoin");
    expect(searchWords('"quoted" (x) #tag')).toBe("quoted x tag");
  });

  it("is empty when nothing searchable is left", () => {
    expect(searchWords("  ")).toBe("");
    expect(searchWords("!!! ---")).toBe("");
  });

  it("is cut at 60 characters", () => {
    expect(searchWords("a".repeat(80))).toBe("a".repeat(60));
  });
});

describe("readerInterests", () => {
  it("lists the topics, then the teams, as the reader wrote them and as they are searched", () => {
    expect(readerInterests({ topics: ["Music", "AI Agents"], teams: ["Benfica"] })).toEqual([
      { kind: "topic", name: "Music", words: "music" },
      { kind: "topic", name: "AI Agents", words: "ai agents" },
      { kind: "team", name: "Benfica", words: "benfica" },
    ]);
  });

  it("lists the outlets last, each searched by its site", () => {
    const outlets = [{ site: "theguardian.com", name: "The Guardian" }];
    expect(readerInterests({ topics: ["Music"], teams: [], outlets })).toEqual([
      { kind: "topic", name: "Music", words: "music" },
      { kind: "outlet", name: "The Guardian", words: "theguardian.com", site: "theguardian.com" },
    ]);
  });

  it("leaves out one with nothing to search for, and a repeat", () => {
    expect(readerInterests({ topics: ["Music", "music!", "!!!"], teams: [] })).toEqual([
      { kind: "topic", name: "Music", words: "music" },
    ]);
  });

  it("is at most five of each", () => {
    const many = ["a1", "a2", "a3", "a4", "a5", "a6", "a7"];
    const all = readerInterests({ topics: many, teams: many });
    expect(all.filter((i) => i.kind === "topic").map((i) => i.name)).toEqual(["a1", "a2", "a3", "a4", "a5"]);
    expect(all.filter((i) => i.kind === "team")).toHaveLength(5);
  });
});

describe("isAbout", () => {
  it("is a post whose opening lines say the words, whole", () => {
    expect(isAbout(ev({ content: "AI agents are here to stay" }), "ai agents")).toBe(true);
    expect(isAbout(ev({ content: "Benfica won again last night" }), "benfica")).toBe(true);
    expect(isAbout(ev({ content: "My gardens are flooded" }), "garden")).toBe(true);
  });

  it("is not a post that only holds the words inside another word", () => {
    expect(isAbout(ev({ content: "OpenAI agents are here" }), "ai agents")).toBe(false);
    expect(isAbout(ev({ content: "The spacebar is stuck" }), "space")).toBe(false);
  });

  it("is not a post that only links to them", () => {
    expect(isAbout(ev({ content: "Look: https://example.com/benfica/news nice" }), "benfica")).toBe(false);
    expect(isAbout(ev({ content: "see nostr:nevent1benfica" }), "benfica")).toBe(false);
  });

  it("is not a post that says them once, deep in a long text", () => {
    expect(isAbout(ev({ content: `${"filler ".repeat(60)} and benfica` }), "benfica")).toBe(false);
  });

  it("is a post that carries them as a hashtag, joined, plural or -str", () => {
    expect(isAbout(ev({ content: "x", tags: [["t", "AIAgents"]] }), "ai agents")).toBe(true);
    expect(isAbout(ev({ content: "x", tags: [["t", "foodstr"]] }), "food")).toBe(true);
    expect(isAbout(ev({ content: "x", tags: [["t", "books"]] }), "book")).toBe(true);
    expect(isAbout(ev({ content: "x", tags: [["t", "footnotes"]] }), "food")).toBe(false);
  });

  it("is an article whose title or summary says them", () => {
    expect(isAbout(ev({ kind: 30023, content: "…", tags: [["title", "A season with Benfica"]] }), "benfica")).toBe(
      true,
    );
    expect(isAbout(ev({ kind: 30023, content: "…", tags: [["summary", "On space, mostly"]] }), "space")).toBe(true);
  });

  it("is never a post for no words", () => {
    expect(isAbout(ev({ content: "anything" }), "")).toBe(false);
  });
});

describe("linksTo (a post counts for an outlet when it links to the outlet's site)", () => {
  it("is a post with a link to the site, or to a part of it", () => {
    expect(
      linksTo(
        ev({ content: "Worth reading https://www.theguardian.com/world/2026/dec/01/a-story" }),
        "theguardian.com",
      ),
    ).toBe(true);
    expect(linksTo(ev({ content: "Live: HTTPS://Amp.TheGuardian.com/x" }), "theguardian.com")).toBe(true);
    expect(linksTo(ev({ content: "(https://theguardian.com)" }), "theguardian.com")).toBe(true);
  });

  it("is not a post that names the outlet, or its site, without linking it", () => {
    expect(linksTo(ev({ content: "The Guardian says so." }), "theguardian.com")).toBe(false);
    expect(linksTo(ev({ content: "I read it on theguardian.com this morning" }), "theguardian.com")).toBe(false);
  });

  it("is not a post linking a site that only looks like it", () => {
    expect(linksTo(ev({ content: "https://nottheguardian.com/a" }), "theguardian.com")).toBe(false);
    expect(linksTo(ev({ content: "https://theguardian.com.example.net/a" }), "theguardian.com")).toBe(false);
    expect(linksTo(ev({ content: "https://example.net/?from=https://theguardian.com" }), "theguardian.com")).toBe(
      false,
    );
    expect(linksTo(ev({ content: "https://theguardian.com@example.net/a" }), "theguardian.com")).toBe(false);
  });

  it("reads a link the post carries as a tag too", () => {
    expect(
      linksTo(ev({ content: "Read this", tags: [["r", "https://www.npr.org/2026/12/01/story"]] }), "npr.org"),
    ).toBe(true);
    expect(linksTo(ev({ content: "Read this", tags: [["t", "npr.org"]] }), "npr.org")).toBe(false);
  });
});

describe("firstOfCopies", () => {
  it("keeps the first of posts saying the same thing, or republished under one title", () => {
    const a = ev({ id: "a".repeat(64), content: "Good  morning" });
    const b = ev({ id: "b".repeat(64), content: "good morning " });
    const c = ev({ id: "c".repeat(64), kind: 30023, content: "one", tags: [["title", "The Match"]] });
    const d = ev({ id: "d".repeat(64), kind: 30023, content: "two", tags: [["title", "the match"]] });
    const e = ev({ id: "e".repeat(64), content: "something else" });
    expect(firstOfCopies([a, b, c, d, e]).map((x) => x.id[0])).toEqual(["a", "c", "e"]);
  });
});
