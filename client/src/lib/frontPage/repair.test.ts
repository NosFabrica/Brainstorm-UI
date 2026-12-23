// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import type { Corpus } from "./corpus";
import { BRAINSTORM_LINKS } from "./links";
import { applyRepair, smallRepair } from "./repair";
import { parsePage, type Violation } from "./validate";

const PAGE = `<!doctype html><html><body>
  <p>The ferry   sails
     at <q>nine sharp</q>.</p>
  <p>The bridge opens.</p>
  <p>The bridge opens.</p>
</body></html>`;
const block = (find: string, put: string) => `<<<FIND\n${find}\n===WITH\n${put}\nEND>>>`;

describe("putting a small repair into the page", () => {
  it("replaces each passage and leaves the rest as it was", () => {
    const fixed = applyRepair(PAGE, `${block("<q>nine sharp</q>", "nine")}\n\n${block("The ferry", "A ferry")}`);
    expect(fixed).toBe(PAGE.replace("<q>nine sharp</q>", "nine").replace("The ferry", "A ferry"));
  });

  it("finds a passage whose lines were broken another way", () => {
    expect(applyRepair(PAGE, block("The ferry sails at <q>nine sharp</q>.", "The ferry sails at nine."))).toContain(
      "<p>The ferry sails at nine.</p>",
    );
  });

  it("takes a passage out when nothing stands in its place", () => {
    expect(applyRepair(PAGE, "<<<FIND\n<q>nine sharp</q>\n===WITH\nEND>>>")).toContain("at .</p>");
  });

  it("puts in what was written, whatever signs it holds", () => {
    expect(applyRepair(PAGE, block("nine sharp", "$& for $1"))).toContain("<q>$& for $1</q>");
  });

  it("is nothing at all when one passage is missing, stands twice, or none was given", () => {
    const good = block("nine sharp", "nine");
    expect(applyRepair(PAGE, `${good}\n${block("The tram", "A tram")}`)).toBeNull();
    expect(applyRepair(PAGE, `${good}\n${block("The bridge opens.", "The bridge is open.")}`)).toBeNull();
    expect(applyRepair(PAGE, `${good}\n${block(" ", "words")}`)).toBeNull();
    expect(applyRepair(PAGE, "I fixed the quote.")).toBeNull();
  });

  it("takes a page sent back whole, and not one that stops partway", () => {
    expect(applyRepair(PAGE, PAGE)).toBe(PAGE);
    expect(applyRepair(PAGE, PAGE.slice(0, PAGE.indexOf("The bridge")))).toBeNull();
  });
});

describe("what a small repair says of pictures", () => {
  const corpus = {
    links: BRAINSTORM_LINKS,
    desks: {},
    profiles: {},
    art: [{ id: "art-1", byline: "Marta", eventId: "a".repeat(64), alt: "The harbour" }],
  } as unknown as Corpus;
  const asked = (...kinds: Violation["kind"][]) => {
    const problems = kinds.map((kind) => ({ kind, detail: "a problem", excerpt: "some words" }));
    const doc = parsePage(PAGE);
    return smallRepair(PAGE, doc, problems, corpus)
      .map((m) => m.content)
      .join("\n");
  };

  // Told of pictures and given none to choose from, a writer took good ones out while it fixed a quote.
  it("says nothing of them when none of the problems is a picture", () => {
    const text = asked("QUOTE", "LINK", "MARKUP");
    expect(text).not.toMatch(/IMAGE:|the figure|art-|Pictures:/);
    expect(text).toContain("QUOTE: copy the words exactly");
    expect(text).toContain("LINK: only the two forms");
    expect(text).toContain("MARKUP: no scripts");
  });

  it("gives the rule and the pictures to choose from when one of them is", () => {
    const text = asked("QUOTE", "IMAGE");
    expect(text).toContain("or take the figure out");
    expect(text).toContain("- art-1 · Marta");
  });
});
