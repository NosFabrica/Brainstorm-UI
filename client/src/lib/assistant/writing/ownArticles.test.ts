/** How a person writes an article, from those they published: what is shown of each, and which are. */
import { describe, expect, it } from "vitest";
import type { NostrEvent } from "nostr-tools";
import { ownArticles } from "./ownArticles";

const PARAGRAPH = "I went down to the depot on Tuesday and asked who had chosen the hour of the last tram. "
  .repeat(3)
  .trim();
let made = 0;
const article = (content: string, tags: string[][] = [], over: Partial<NostrEvent> = {}): NostrEvent => ({
  id: String(++made).padStart(64, "0"),
  pubkey: "f".repeat(64),
  kind: 30023,
  created_at: 1_700_000_000 + made,
  tags: [["d", `a${made}`], ["title", `Piece ${made}`], ...tags],
  content,
  sig: "s",
  ...over,
});
const long = (n = 3) => Array.from({ length: n }, (_, i) => `${PARAGRAPH} Part ${i + 1}.`).join("\n\n");

describe("how the person writes an article", () => {
  it("is their title, how they open, with their headings, and how they close", () => {
    const [shown] = ownArticles([article(`Trams.\n\n## The depot\n\n${long(20)}\n\nThat is all I know.`)]);
    expect(shown).toMatch(/^# Piece \d+\n\nTrams\.\n\n## The depot\n\nI went down/);
    expect(shown).toMatch(/\n\n…\n\nThat is all I know\.$/);
    expect(shown.length).toBeLessThan(3_000);
  });

  it("is whole where it is short, and says nothing twice", () => {
    const [shown] = ownArticles([article(`${long(2)}\n\nThe end.`, [["title", "x"]])]);
    expect(shown).not.toContain("…");
    expect(shown.match(/The end\./g)).toHaveLength(1);
  });

  it("says the title once, where the story begins with it again", () => {
    const [shown] = ownArticles([article(`# Trams!\n\n${long()}`, [], { tags: [["title", "Trams"]] })]);
    expect(shown).toMatch(/^# Trams\n\nI went down/);
  });

  it("leaves out other people's words, code, tables, pictures and addresses", () => {
    const [shown] = ownArticles([
      article(
        [
          "> Somebody else said this",
          "```js\nconst a = 1\n```",
          "| a | b |\n|---|---|\n| 1 | 2 |",
          "![a tram](https://example.com/t.jpg)",
          "Read [the timetable](https://example.com/x) at https://example.com/y nostr:npub1abc today.",
          long(3),
        ].join("\n\n"),
      ),
    ]);
    expect(shown).toContain("Read the timetable at today.");
    expect(shown).not.toMatch(/Somebody else|const a|\| a|example\.com|nostr:|!\[/);
  });

  it("leaves them out where they follow a line with nothing between, too", () => {
    const [shown] = ownArticles([
      article(
        [
          "As she wrote:\n> Somebody else said this\nand went on",
          "Run this:\n```js\nconst a = 1\n\nconst b = 2\n```\nThen wait.",
          "The hours:\na | b\n---|---\n1 | 2",
          "Or so:\n\n    npm install trams",
          long(3),
        ].join("\n\n"),
      ),
    ]);
    expect(shown).toMatch(/As she wrote:[\s\S]*Run this:\s+Then wait\.[\s\S]*The hours:[\s\S]*Or so:/);
    expect(shown).not.toMatch(/Somebody else|went on|const |a \| b|1 \| 2|npm/);
  });

  it("is how it ends, however long its last paragraph", () => {
    const end = "And that was the last tram.";
    for (const story of [
      `${long(20)}\n\n${PARAGRAPH.repeat(5)} ${end}`,
      `${PARAGRAPH.repeat(15)} ${end}`,
      `${long(8)}\n\n${PARAGRAPH.repeat(4)} ${end}`,
    ]) {
      const [shown] = ownArticles([article(story)]);
      expect(shown).toMatch(/\n\n…[\s\S]*And that was the last tram\.$/);
      expect(shown.length).toBeLessThan(3_100);
    }
  });

  it("cuts no emoji in two, and keeps an unspaced script after an address", () => {
    for (const lead of ["", "x"]) {
      const [shown] = ownArticles([article(`${lead}${"🚋".repeat(3_000)}\n\n${long()}`)]);
      expect(shown).toMatch(/^(?:[^\uD800-\uDFFF]|[\uD800-\uDBFF][\uDC00-\uDFFF])*$/);
    }
    const [shown] = ownArticles([
      article("時刻表はhttps://example.com/xにあります。電車は今日も遅れました。".repeat(12)),
    ]);
    expect(shown).toContain("時刻表はにあります。電車は今日も遅れました。");
  });

  it("says a title no longer than one is, and once where the story runs on under it", () => {
    const tags = [["title", "Trams"]];
    expect(ownArticles([article(`# Trams\n${long()}`, [], { tags })])[0]).toMatch(/^# Trams\n\nI went down/);
    const [shown] = ownArticles([article(long(), [], { tags: [["title", "a".repeat(20_000)]] })]);
    expect(shown.length).toBeLessThan(1_400);
  });

  it("is nothing of one they took back, whatever a relay still has", () => {
    const old = article(long());
    const tags = [...old.tags, ["deleted", "true"]];
    expect(ownArticles([old, article("", [], { tags })])).toEqual([]);
    expect(ownArticles([old, article(long(), [], { tags })])).toEqual([]);
  });

  it("takes no time over a line of nothing but marks", () => {
    const from = performance.now();
    for (const mark of ["|", "`", "~", "- ", "> a\n"]) ownArticles([article(mark.repeat(40_000))]);
    expect(performance.now() - from).toBeLessThan(400);
  });

  it("is of the newest three, each as it last stood", () => {
    const four = [1, 2, 3, 4].map((n) => article(`Number ${n}. ${long()}`));
    const again = article(`Number 4 again. ${long()}`, [], { tags: four[3].tags });
    const shown = ownArticles([...four, again]);
    expect(shown.map((s) => /Number \d( again)?/.exec(s)![0])).toEqual(["Number 4 again", "Number 3", "Number 2"]);
  });

  it("is of articles alone: no recipe, no stub, nothing of another kind", () => {
    expect(
      ownArticles([
        article(long(), [["t", "zapcooking"]]),
        article("Soon."),
        article(long(), [], { kind: 1 }),
        article("> quoted\n\n".repeat(200)),
      ]),
    ).toEqual([]);
  });
});
