/** An article's story as Markdown and as the editor holds it, the same both ways. */
import { describe, expect, it } from "vitest";
import { tidy, toDoc } from "./markdown";

describe("an article's story", () => {
  it("comes back from the editor as it went in", () => {
    const story = [
      "The 28 stops at **12:52**. I *walk*.",
      "## Never about passengers",
      "> Four hours, every night.",
      "* Vienna\n* Berlin",
      "1. One\n2. Two",
      "See [the depot](https://example.com/depot).",
    ].join("\n\n");
    expect(tidy(story)).toBe(story);
  });

  it("keeps hashtags, addresses with underscores and people as they are written", () => {
    const story =
      "#trams at https://example.com/a_b_c with nostr:npub1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq";
    expect(tidy(story)).toBe(story);
  });

  it("starts its headings under the title", () => {
    expect(tidy("# Big\n\nWords")).toBe("## Big\n\nWords");
  });

  it("keeps what can't be written here whole, for an article made elsewhere", () => {
    const table = "| Line | Last |\n| --- | --- |\n| 28 | 12:52 |";
    const story = [
      "Words with a ![cat](https://example.com/cat.png) in them.",
      table,
      "<details>\n<summary>More</summary>",
      "A note.[^1]",
      "[^1]: Said at the depot.",
      "~~Old~~ words.",
      "The end.",
    ].join("\n\n");
    expect(tidy(story)).toBe(story);
    const kept = toDoc(story).content.content.filter((block) => block.type.name === "kept");
    expect(kept.map((block) => block.attrs.markdown)).toContain(table);
  });

  it("runs no code from a link", () => {
    expect(JSON.stringify(toDoc("[press](javascript:alert)"))).not.toContain('"href"');
  });
});
