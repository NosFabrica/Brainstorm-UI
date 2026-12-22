// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import type { NostrEvent } from "nostr-tools";
import type { Corpus } from "./corpus";
import { shortNpub } from "./desks";
import { BRAINSTORM_LINKS } from "./links";
import { setQuoteSources, setSources } from "./sources";
import { parsePage } from "./validate";

const post = (id: string, author: string, content = "") =>
  ({
    id: id.repeat(64),
    pubkey: author.repeat(64),
    kind: 1,
    content,
    tags: [],
    created_at: 1,
    sig: "",
  }) as NostrEvent;

const ferry = post("1", "a");
const bridge = post("2", "b");
const tide = post("3", "c");
const again = post("4", "a");
const sails = post("5", "a", "We sail at six, whatever the weather.");
const fog = post("6", "b", "Fog on the water. Nobody sails today.");
const told = post("7", "c", "Marta says: we sail at six, whatever the weather. Bring a coat.");
const buoy = post("8", "b", "The north buoy is adrift");

const corpus = {
  desks: { notes: [ferry, bridge, tide, again, sails, fog, told, buoy] },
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
  // In the order a print does it.
  setQuoteSources(doc, corpus);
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

/** Where each link in `el` leads, in order. */
const leads = (el: Element) => Array.from(el.querySelectorAll("a"), (a) => a.getAttribute("href"));

describe("the source right after a quote", () => {
  it("is the post the words are from, when the writer cited another", () => {
    const story = set(`<p>The harbour said <q>Nobody sails today.</q> ${source(sails)}.</p>`);
    expect(leads(story)).toEqual([BRAINSTORM_LINKS.citation(fog)]);
    expect(story.querySelector("a")!.title).toBe("Harbour Watch ⚓");
  });

  it("is set right in the quote's own attribution", () => {
    const story = set(`<blockquote>Nobody sails today.<footer>Harbour Watch, ${source(sails)}</footer></blockquote>`);
    expect(leads(story)).toEqual([BRAINSTORM_LINKS.citation(fog)]);
  });

  it("leaves a name in the quote's own attribution on the post it was set to", () => {
    const name = `<a href="${BRAINSTORM_LINKS.citation(sails)}">Marta</a>`;
    const story = set(`<blockquote>Nobody sails today.<footer>${name}</footer></blockquote>`);
    expect(leads(story)).toEqual([BRAINSTORM_LINKS.citation(sails)]);
  });

  it("is set right when the quote before it has a source of its own", () => {
    const story = set(
      `<p><q>we sail at six</q> ${source(sails)}, but <q>Nobody sails today.</q> ${source(sails)}.</p>`,
    );
    expect(leads(story)).toEqual([BRAINSTORM_LINKS.citation(sails), BRAINSTORM_LINKS.citation(fog)]);
  });

  it("is the cited person's own post when two people's posts hold the words", () => {
    const story = set(`<p>So <q>we sail at six</q> ${source(ferry)}.</p>`);
    expect(leads(story)).toEqual([BRAINSTORM_LINKS.citation(sails)]);
  });

  it.each([
    ["the words are in the post it cites", `<q>we sail at six</q> ${source(told)}`, [told]],
    ["only the closing mark is the writer's", `<q>The north buoy is adrift.</q> ${source(buoy)}`, [buoy]],
    ["two others' posts hold the words", `<q>we sail at six</q> ${source(fog)}`, [fog]],
    ["no post holds the words", `<q>the ferry sank</q> ${source(fog)}`, [fog]],
    [
      "words between them say something else",
      `<q>Nobody sails today.</q> The ferry sails at six ${source(sails)}`,
      [sails],
    ],
    [
      "it is the title that opens the next item",
      `<q>Nobody sails today.</q></p><p><a href="${BRAINSTORM_LINKS.citation(sails)}">The ferry</a>, at six`,
      [sails],
    ],
    [
      "it is a name, not a source",
      `<q>Nobody sails today.</q> <a href="${BRAINSTORM_LINKS.citation(sails)}">Marta</a>`,
      [sails],
    ],
    [
      "it has a paragraph of its own, and may be the whole story's",
      `<q>Nobody sails today.</q></p><p>${source(sails)}`,
      [sails],
    ],
    [
      "it is cited for the quote before, which has no source of its own",
      `<q>we sail at six</q> but <q>Nobody sails today.</q> ${source(sails)}`,
      [sails],
    ],
    ["the words are too few to say which post", `<q>The north</q> ${source(sails)}`, [sails]],
    ["the words are only part of a longer one", `<q>body</q> ${source(sails)}`, [sails]],
    ["a source beside it has the words", `<q>Nobody sails today.</q> ${source(sails)}, ${source(fog)}`, [sails, fog]],
  ])("is left as it is when %s", (_, body, posts) => {
    expect(leads(set(`<p>${body}.</p>`))).toEqual(posts.map((e) => BRAINSTORM_LINKS.citation(e)));
  });
});
