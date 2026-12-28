// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { keepFacts, withFacts } from "./editionFacts";

const ME = "a".repeat(64);
const at = 1_794_312_000_123;
const facts = {
  by: "Brainstorm AI",
  people: 318,
  tookMs: 372_000,
  usage: { promptTokens: 288_400, completionTokens: 24_000 },
  rounds: 2 as const,
  unanswered: 1,
};
/** The same paper as the Observer site gives it back: to the second, and with none of that. */
const fromSite = {
  html: "<p>x</p>",
  code: "A1",
  printedAt: Math.floor(at / 1000) * 1000,
  rounds: 1 as const,
  usage: null,
  changes: [],
};

describe("what this device knows of the papers it printed", () => {
  beforeEach(() => localStorage.clear());

  it("is there again for a paper read back from the site", () => {
    keepFacts(ME, at, facts);
    expect(withFacts(ME, fromSite)).toMatchObject({ ...facts, code: "A1", printedAt: fromSite.printedAt });
  });

  it("is of that paper and that account alone", () => {
    keepFacts(ME, at, facts);
    expect(withFacts("b".repeat(64), fromSite)).toEqual(fromSite);
    expect(withFacts(ME, { ...fromSite, printedAt: fromSite.printedAt + 60_000 })).toEqual(
      fromSite.printedAt ? { ...fromSite, printedAt: fromSite.printedAt + 60_000 } : null,
    );
  });

  it("keeps the last month's, and no more", () => {
    for (let i = 0; i < 40; i++) keepFacts(ME, at + i * 86_400_000, facts);
    expect(withFacts(ME, fromSite).usage).toBeNull();
    expect(withFacts(ME, { ...fromSite, printedAt: fromSite.printedAt + 39 * 86_400_000 }).usage).toEqual(facts.usage);
  });

  it("takes what it can't read for nothing", () => {
    for (const raw of ["{", '"x"', "[null]", '{"1794312000":5}']) {
      localStorage.setItem(`frontPage:facts:${ME}`, raw);
      expect(withFacts(ME, fromSite)).toEqual(fromSite);
    }
  });
});
