// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import type { NostrEvent } from "nostr-tools";
import type { Corpus } from "./corpus";
import { mendQuotes, tidyQuotes } from "./mend";
import { check, parsePage } from "./validate";

const POSTS = [
  "Ferry's back, folks 🎉 and the bridge — finally! — is open.\n\nTickets rose 5% to $12 today. Did anyone get a seat?",
  "The tide won't wait",
  "यह किताब अच्छी है, पढ़ो",
  '"Safe harbour" is what they call it (for now). One said “it holds for a year.” Then nothing.',
];
const corpus = {
  desks: { notes: POSTS.map((content, i) => ({ id: `${i}`.repeat(64), pubkey: "aa", kind: 1, tags: [], content })) },
  control: [{ id: "c".repeat(64), pubkey: "cc", kind: 1, tags: [], content: "Only the control, run saw this" }],
  art: [],
} as unknown as Corpus & { desks: Record<string, NostrEvent[]> };

/** The page after mending, how many quotes were mended, and what the check still refuses. */
function mend(html: string) {
  const doc = parsePage(html);
  const mended = mendQuotes(doc, corpus);
  const page = doc.body.innerHTML;
  return { page, mended, refused: check(doc, corpus).violations.map((v) => v.kind) };
}

describe("mending a quote whose words are right", () => {
  it.each([
    ["an emoji and a comma left out", "Ferry's back folks and the bridge", "Ferry's back, folks 🎉 and the bridge"],
    ["other dashes and marks", "the bridge, finally, is open", "the bridge — finally! — is open"],
    ["an apostrophe of another kind", "The tide won´t wait", "The tide won't wait"],
    ["a comma where the post breaks its line", "is open, Tickets rose", "is open. Tickets rose"],
    ["marks of its own around it", "“The tide won't wait”", "The tide won't wait"],
    ["a dash left at its end", "The tide won't wait —", "The tide won't wait"],
  ])("puts the post's own punctuation in: %s", (_, wrote, says) => {
    const { page, refused } = mend(`<p>One wrote <q>${wrote}</q>.</p>`);
    expect(page).toBe(`<p>One wrote <q>${says}</q>.</p>`);
    expect(refused).toEqual([]);
  });

  it("keeps a sign that is part of what was said", () => {
    expect(mend("<q>Tickets rose, 5 percent</q>").mended).toBe(0);
    expect(mend("<q>Tickets, rose 5%</q>").page).toBe("<q>Tickets rose 5%</q>");
    expect(mend("<q>$12, today did anyone</q>").page).toBe("<q>$12 today. Did anyone</q>");
    expect(mend("<q>Did anyone, get a seat</q>").page).toBe("<q>Did anyone get a seat?</q>");
  });

  it("keeps the other half of the post's own marks and brackets", () => {
    expect(mend("<q>Safe harbour, is what they</q>").page).toBe('<q>"Safe harbour" is what they</q>');
    expect(mend("<q>is what they call it, for now</q>").page).toBe("<q>is what they call it (for now)</q>");
    expect(mend("<q>One said, it holds for a year</q>").page).toBe("<q>One said “it holds for a year.”</q>");
  });

  it("leaves the attribution, and the tags around the words, where they were", () => {
    const { page, mended, refused } = mend(
      "<blockquote><p>The tide, won't wait </p><cite>A reader, by the tide</cite></blockquote>",
    );
    expect(page).toBe("<blockquote><p>The tide won't wait </p><cite>A reader, by the tide</cite></blockquote>");
    expect(mended).toBe(1);
    expect(refused).toEqual([]);
  });

  it("takes off a class or a span the check refuses, and keeps the words", () => {
    const { page, refused } = mend(`<q class="pull">The <span class="x">tide</span> won't wait</q>`);
    expect(page).toBe("<q>The tide won't wait</q>");
    expect(refused).toEqual([]);
  });

  it("takes the marks off a quote of two words, or one with a tag inside", () => {
    expect(mend("<q>“The tide”</q>").page).toBe("<q>The tide</q>");
    expect(mend("<q>“The <em>tide</em> won't wait”</q>").page).toBe("<q>The <em>tide</em> won't wait</q>");
  });
});

describe("what mending leaves for the check", () => {
  it.each([
    ["a word changed", "The tide will not wait"],
    ["a word added", "The tide just won't wait"],
    ["a word left out", "The tide wait"],
    ["words in another order", "wait won't The tide"],
    ["two people stitched together", "get a seat, the tide won't wait"],
    ["words only the control run saw", "Only the control run saw this"],
    ["a vowel sign changed", "यह किताब अच्छा है पढ़ो"],
    ["too few words to know the post by", "tide, won"],
  ])("%s", (_, wrote) => {
    const html = `<q>${wrote}</q>`;
    expect(mend(html)).toEqual({ page: html, mended: 0, refused: ["QUOTE"] });
  });

  it("a quote never closed, with the rest of the page inside it", () => {
    const html = `<blockquote class="pull">The tide won't wait<p class="x">and <span class="y">so on</span></p>`;
    const { page, mended, refused } = mend(html);
    expect(page).toBe(parsePage(html).body.innerHTML);
    expect(mended).toBe(0);
    expect(refused).toContain("QUOTE");
  });

  it("does not touch a quote the check already passes", () => {
    for (const html of ["<q>the tide won’t wait</q>", "<q>Ferry's back … is open</q>", "<q></q>"]) {
      expect(mend(html)).toEqual({ page: html, mended: 0, refused: [] });
    }
  });

  it("changes nothing outside a quote, and never shows what a quote hid", () => {
    const outside = `<p class="deck">The tide, won't wait <span class="x">said one</span></p>`;
    expect(mend(outside)).toMatchObject({ page: outside, mended: 0 });
    expect(mend(`<q hidden="">The tide, won't wait</q>`).refused).toEqual(["MARKUP"]);
    expect(mend(`<q style="color:red">The tide won't wait</q>`).refused).toEqual(["MARKUP"]);
  });
});

describe("how a quote's marks are printed", () => {
  const tidied = (html: string) => {
    const doc = parsePage(html);
    const changed = tidyQuotes(doc);
    return { page: doc.body.innerHTML, changed };
  };

  it.each([
    ["a post's bold", "<q>it is **really** open</q>", "<q>it is really open</q>"],
    ["bold the quote was cut out of", "<q>**The bridge is open</q>", "<q>The bridge is open</q>"],
    [
      "bold around a link",
      '<q>see **<a href="#x">the bridge</a>** now</q>',
      '<q>see <a href="#x">the bridge</a> now</q>',
    ],
    [
      "marks a set-out quote is given anyway",
      '<blockquote>"It is open." <cite>One</cite></blockquote>',
      "<blockquote>It is open. <cite>One</cite></blockquote>",
    ],
    ["marks a q draws itself", "<q>“It is open”</q>", "<q>It is open</q>"],
    ["marks around bold", "<blockquote>“**It is open**”</blockquote>", "<blockquote>It is open</blockquote>"],
    [
      "a q that is the whole of a set-out quote",
      "<blockquote><q>It is open</q><cite>One</cite></blockquote>",
      "<blockquote>It is open<cite>One</cite></blockquote>",
    ],
  ])("leaves out %s", (_, wrote, prints) => {
    expect(tidied(`<p>One said:</p>${wrote}`)).toEqual({ page: `<p>One said:</p>${prints}`, changed: true });
    expect(tidied(`<p>One said:</p>${prints}`).changed).toBe(false);
  });

  it.each([
    ["a sum", "<q>2**8 is 256, and 2 ** 8 too</q>"],
    ["marks that belong to the words", '<blockquote>"Safe harbour" is what "they" call it</blockquote>'],
    ["marks at both ends that are not a pair", '<q>"One" and "two"</q>'],
    ["a q that is part of a set-out quote", "<blockquote>One said <q>it holds</q></blockquote>"],
    ["what is not a quote", '<p>"It is **open**"</p>'],
  ])("keeps %s", (_, wrote) => {
    expect(tidied(wrote)).toEqual({ page: wrote, changed: false });
  });
});
