// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import type { NostrEvent } from "nostr-tools";
import type { Corpus } from "./corpus";
import { shortNpub } from "./desks";
import { BRAINSTORM_LINKS } from "./links";
import { setSources } from "./sources";
import { parsePage } from "./validate";

const post = (id: string, author: string) =>
  ({
    id: id.repeat(64),
    pubkey: author.repeat(64),
    kind: 1,
    content: "",
    tags: [],
    created_at: 1,
    sig: "",
  }) as NostrEvent;

const ferry = post("1", "a");
const bridge = post("2", "b");
const tide = post("3", "c");
const again = post("4", "a");

const corpus = {
  desks: { notes: [ferry, bridge, tide, again] },
  profiles: {
    [ferry.pubkey]: { name: "Marta", nip05: null },
    [bridge.pubkey]: { name: "Harbour Watch ⚓", nip05: null },
  },
  art: [],
} as unknown as Corpus;

const source = (event: NostrEvent) => `<a href="${BRAINSTORM_LINKS.citation(event)}">Source</a>`;

/** A story of `body`, with its sources and names set. */
function set(body: string): Element {
  const doc = parsePage(
    `<!doctype html><html><head></head><body><section class="fold"><article class="story">${body}</article></section></body></html>`,
  );
  setSources(doc, corpus);
  return doc.querySelector(".story")!;
}

describe("a story's sources", () => {
  it("keeps one source as the word Source, and names who it is under a pointer", () => {
    const link = set(`<p>The ferry is back ${source(ferry)}.</p>`).querySelector("a")!;
    expect(link.textContent).toBe("Source");
    expect(link.title).toBe("Marta");
    expect(link.getAttribute("href")).toBe(BRAINSTORM_LINKS.citation(ferry));
  });

  it("names someone without a name by their short address", () => {
    expect(set(`<p>High tide ${source(tide)}.</p>`).querySelector("a")!.title).toBe(shortNpub(tide.pubkey));
  });

  it.each([
    [
      "a comma",
      (a: string, b: string) => `<p>Both say so ${a}, ${b}.</p>`,
      "Both say so Sources: Marta, Harbour Watch ⚓.",
    ],
    [
      "and",
      (a: string, b: string) => `<p>Both say so (${a} and ${b}).</p>`,
      "Both say so (Sources: Marta, Harbour Watch ⚓).",
    ],
    [
      "brackets",
      (a: string, b: string) => `<p>Both say so (${a}) (${b}).</p>`,
      "Both say so (Sources: Marta, Harbour Watch ⚓).",
    ],
    [
      "a space",
      (a: string, b: string) => `<p>Both say so ${a} ${b}</p>`,
      "Both say so Sources: Marta, Harbour Watch ⚓",
    ],
  ])("names each of two sources set side by side, parted by %s", (_, body, reads) => {
    const story = set(body(source(ferry), source(bridge)));
    expect(story.textContent).toBe(reads);
    expect(Array.from(story.querySelectorAll("a"), (a) => a.getAttribute("href"))).toEqual([
      BRAINSTORM_LINKS.citation(ferry),
      BRAINSTORM_LINKS.citation(bridge),
    ]);
  });

  it("tells two posts by one person apart", () => {
    expect(set(`<p>Twice ${source(ferry)}, ${source(again)}.</p>`).textContent).toBe(
      "Twice Sources: Marta, Marta (2).",
    );
  });

  it("leaves sources with words between them where they are", () => {
    const said = `<p>One said so ${source(ferry)}. Another did not ${source(bridge)}.</p>`;
    expect(set(said).textContent).toBe("One said so Source. Another did not Source.");
  });
});

/** The people linked in `el`: the words of each link, and whose page it leads to. */
const people = (el: Element) =>
  Array.from(el.querySelectorAll("a"), (a) => [
    a.textContent,
    BRAINSTORM_LINKS.profiled(a.getAttribute("href")!),
  ]).filter(([, pubkey]) => pubkey);

describe("the people a story names", () => {
  it("links someone it cites to their page, where they are first named", () => {
    const story = set(`<p>Marta runs the ferry.</p><p>Marta said <q>we sail at six</q> ${source(ferry)}.</p>`);
    expect(people(story)).toEqual([["Marta", ferry.pubkey]]);
    expect(story.querySelector("p")!.innerHTML).toMatch(/^<a [^>]*>Marta<\/a> runs the ferry\.$/);
    const link = story.querySelector("a")!;
    expect(link.title).toBe("Marta\u2019s profile");
    expect(link.target).toBe("_blank");
    expect(link.rel).toBe("noopener noreferrer");
  });

  it("knows a name written without its emoji", () => {
    expect(people(set(`<p>Harbour Watch filed it ${source(bridge)}.</p>`))).toEqual([["Harbour Watch", bridge.pubkey]]);
  });

  it("links a byline, and the first place the story itself names them", () => {
    const story = set(`<div class="byline">By Marta</div><p>Marta sails. Marta is back ${source(ferry)}.</p>`);
    expect(Array.from(story.querySelectorAll("a[title$=profile]"), (a) => a.parentElement!.localName)).toEqual([
      "div",
      "p",
    ]);
  });

  it.each([
    ["someone the story doesn't cite", `<p>Marta was asked ${source(bridge)}.</p>`],
    ["part of a longer word", `<p>Martalia sails ${source(ferry)}.</p>`],
    ["someone's own words", `<p><q>Marta sails</q> ${source(ferry)}.</p>`],
    ["a headline", `<h2>Marta sails</h2><p class="dek">With Marta</p><p>At six ${source(ferry)}.</p>`],
  ])("leaves %s as text", (_, body) => {
    expect(people(set(body))).toEqual([]);
  });

  it("adds no second link where the writer set one", () => {
    const linked = `<a href="${BRAINSTORM_LINKS.profile(ferry.pubkey)}">Marta</a>`;
    expect(people(set(`<p>${linked} sails. Marta said so ${source(ferry)}.</p>`))).toHaveLength(1);
  });

  it("leaves a name that is an ordinary word on the page", () => {
    const story = set(
      `<p>Marta sails ${source(ferry)}.</p></article><article class="story"><p>A marta, or Marta, is a kind of boat.</p>`,
    );
    expect(people(story)).toEqual([]);
  });
});
