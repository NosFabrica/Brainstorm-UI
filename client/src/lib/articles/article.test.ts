/** An article being written: its blocks, and a change to it that is only made once it's kept. */
import { describe, expect, it } from "vitest";
import { applyChange, blocksOf, wordCount, type ArticleDraft } from "./article";

const draft = (over: Partial<ArticleDraft> = {}): ArticleDraft => ({
  id: "a1",
  title: "The last tram",
  subtitle: "",
  body: "One.\n\nTwo.\n\nThree.",
  topics: [],
  at: 1,
  ...over,
});

it("takes a list for one block, though its items stand apart", () => {
  expect(blocksOf("* a\n\n* b\n\n  more of b\n\nEnd.\n\n1. x\n\n* y")).toEqual([
    "* a\n\n* b\n\n  more of b",
    "End.",
    "1. x",
    "* y",
  ]);
});

describe("an article's blocks", () => {
  it("are its paragraphs, headings and lists, and a block of code is one whatever is in it", () => {
    expect(blocksOf("One.\n\n## Two\n\n* a\n* b\n\n```\nx\n\ny\n```")).toEqual([
      "One.",
      "## Two",
      "* a\n* b",
      "```\nx\n\ny\n```",
    ]);
    expect(blocksOf("  \n")).toEqual([]);
  });
});

describe("a change to an article", () => {
  it("takes the place of the blocks it was made for", () => {
    const change = {
      id: "c",
      part: "story" as const,
      was: ["Two."],
      after: "One.",
      text: "Two, shorter.\n\nAnd more.",
    };
    expect(applyChange(draft(), change)?.body).toBe("One.\n\nTwo, shorter.\n\nAnd more.\n\nThree.");
  });

  it("finds them where the writer has since moved the rest about", () => {
    const change = { id: "c", part: "story" as const, was: ["Two."], after: "One.", text: "2." };
    expect(applyChange(draft({ body: "Zero.\n\nThree.\n\nTwo." }), change)?.body).toBe("Zero.\n\nThree.\n\n2.");
  });

  it("is never made over words the writer has changed since", () => {
    const change = { id: "c", part: "story" as const, was: ["Two."], after: "One.", text: "2." };
    expect(applyChange(draft({ body: "One.\n\nTwo, my way." }), change)).toBeNull();
  });

  it("goes on from the block it was to follow, or at the end where that is gone", () => {
    const more = { id: "c", part: "story" as const, was: [], after: "One.", text: "Next." };
    expect(applyChange(draft(), more)?.body).toBe("One.\n\nNext.\n\nTwo.\n\nThree.");
    expect(applyChange(draft({ body: "Other." }), more)?.body).toBe("Other.\n\nNext.");
    expect(applyChange(draft({ body: "" }), { ...more, after: null })?.body).toBe("Next.");
  });

  it("may be to the title or the line under it", () => {
    const change = { id: "c", part: "title" as const, was: "The last tram", text: "One o'clock" };
    expect(applyChange(draft(), change)?.title).toBe("One o'clock");
    expect(applyChange(draft({ title: "Mine" }), change)).toBeNull();
  });
});

it("counts the words a reader reads, not their marks", () => {
  expect(wordCount("## Two words\n\n* a **b** [c](https://example.com/d)")).toBe(5);
});
