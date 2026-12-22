// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { nip19 } from "nostr-tools";
import { aboutEdition } from "./aboutEdition";
import { PAPER_LINK_ORIGIN } from "./links";

const at = Date.UTC(2026, 10, 11, 6, 2);
const note = (c: string) => `${PAPER_LINK_ORIGIN}/e/${nip19.noteEncode(c.repeat(64))}`;
const paper = (words: number, links: string[] = []) =>
  `<html><head><style>.a { color: red }</style></head><body><p>${"word ".repeat(words)}</p>${links.map((l) => `<a href="${l}">x</a>`).join("")}</body></html>`;
const rowsOf = (...args: Parameters<typeof aboutEdition>) =>
  Object.fromEntries(aboutEdition(...args).flatMap((g) => g.rows.map((r) => [r.label, r.value])));

describe("what is said about an edition", () => {
  it("says what it drew on and how it was made, for a paper printed here", () => {
    const rows = rowsOf(
      {
        html: paper(2300),
        code: "4F2A9C",
        printedAt: at,
        events: 742,
        people: 318,
        quotes: 21,
        rounds: 2,
        usage: { promptTokens: 288_400, completionTokens: 24_000 },
        by: "Brainstorm AI",
        model: "some-model-1",
        tookMs: 372_000,
        changes: [],
      },
      "UTC",
    );
    expect(rows).toMatchObject({
      Edition: "No. 4F2A9C",
      "Reading time": "About 10 min",
      "Posts read": "742, from 318 people",
      "Quotes checked": "21",
      "Written by": "Brainstorm AI",
      Model: "some-model-1",
      "Tokens used": "312,400",
      "Printed in": "6 min 12 s",
      Check: "Fixed once",
    });
    expect(rows.Printed).toMatch(/Wednesday, November 11, 2026.*6:02/);
  });

  it("counts each post the paper links to once", () => {
    const rows = rowsOf(
      {
        html: paper(10, [note("a"), note("a"), note("b"), "https://news.example/x"]),
        code: "",
        printedAt: at,
        rounds: 1,
        usage: null,
        changes: [],
      },
      "UTC",
    );
    expect(rows["Posts linked"]).toBe("2");
  });

  it("leaves out what an edition didn't record, rather than guess", () => {
    const groups = aboutEdition({ html: "", code: "", printedAt: at, rounds: 1, usage: null, changes: [] }, "UTC");
    expect(groups.flatMap((g) => g.rows.map((r) => r.label))).toEqual(["Printed"]);
    // No heading stands over nothing.
    expect(groups).toHaveLength(1);
  });

  it("gives a day alone no hour it doesn't know", () => {
    const rows = rowsOf(
      { html: "", code: "", printedAt: at, dayOnly: true, rounds: 1, usage: null, changes: [] },
      "UTC",
    );
    expect(rows.Printed).toBe("Wednesday, November 11, 2026");
  });
});
