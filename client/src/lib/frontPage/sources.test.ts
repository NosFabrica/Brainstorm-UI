// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import type { NostrEvent } from "nostr-tools";
import type { Corpus } from "./corpus";
import { shortNpub } from "./desks";
import { BRAINSTORM_LINKS } from "./links";
import { setNamedLinks, setQuoteSources, setSources } from "./sources";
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

/** A passage Marta marked, with what the highlight says of where it is from. */
const marked = (id: string, ...tags: string[][]) => ({ ...post(id, "a", `Marked ${id}.`), kind: 9802, tags });

describe("the source of a passage somebody marked", () => {
  const essay = marked("c", ["r", "https://www.example.com/essay?a=1", "source"]);
  const theirs = marked("d", ["p", bridge.pubkey, "", "author"], ["r", "https://example.com/essay"]);
  const own = marked("e", ["p", ferry.pubkey, "", "author"]);
  const bare = marked("f");
  const odd = marked("9", ["r", "not an address"]);

  const names = (...events: NostrEvent[]) => {
    const doc = parsePage(
      `<!doctype html><html><head></head><body><article class="story"><p>${events.map(source).join(" ")}</p></article></body></html>`,
    );
    setSources(doc, { ...corpus, desks: { ...corpus.desks, highlights: [essay, theirs, own, bare, odd] } } as Corpus);
    return doc.querySelector(".story p")!;
  };

  it.each([
    ["the site it is on, when no author is given", essay, "example.com (marked by Marta)"],
    ["its author, when the highlight gives one", theirs, "Harbour Watch ⚓ (marked by Marta)"],
    ["the marker alone, when the words are their own", own, "Marta"],
    ["nobody, when the highlight says nothing of it", bare, "Marked by Marta"],
    ["nobody, when what it gives is no web address", odd, "Marked by Marta"],
  ])("is %s", (_, event, name) => {
    expect(names(event).querySelector("a")!.title).toBe(name);
  });

  it("says so in a list of sources too", () => {
    expect(names(essay, ferry).textContent).toBe("Sources: example.com (marked by Marta), Marta");
  });
});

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
    [
      "a side in the scores the app set",
      `<div class="scores" data-scores><p>at Marta, Wed 30 Dec</p></div><p>At six ${source(ferry)}.</p>`,
    ],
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

describe("a link opens what it names", () => {
  const item = (id: string, kind: number, title: string, content = "", author = "e") => ({
    ...post(id, author, content),
    kind,
    tags: [
      ["d", `item-${id}`],
      ["title", title],
    ],
  });
  const record = item("1", 30402, "Gil Scott-Heron - I'm New Here (XLLP471)", "Black vinyl LP, near mint.");
  const phone = item("2", 30402, "iPhone 18 pro max 1tb colore silver", "Sigillato in scatola.");
  const market = item("3", 31923, "The Monthly Bullish Market");
  const sports = item("4", 31923, "Global Sports Central!", "Every Sunday on Corny Chat");
  const watch = item("5", 30402, "Orologio al quarzo senza marca", "Usato, in ottimo stato.");
  const poker = [item("6", 31923, "Bitcoin Poker Therapy"), item("7", 31923, "Bitcoin Poker Therapy")];
  const release = item("8", 30023, "Two security patches anchor a Monday", "Routine updates.", "f");
  const essay = item("9", 30023, "The base layer of Freedom Tech", "An essay.");
  const reading = post("a", "a", "Day 12: finished Shoe Dog, on to the next.");
  const book = item("b", 30402, "Shoe Dog: a memoir", "Paperback.");
  const items = {
    desks: { all: [record, phone, market, sports, watch, ...poker, release, essay, reading, book] },
    profiles: { [release.pubkey]: { name: "Freedom.Tech", nip05: null } },
    art: [],
  } as unknown as Corpus;

  const named = (text: string, event: NostrEvent) => {
    const doc = parsePage(`<p><a href="${BRAINSTORM_LINKS.citation(event)}">${text}</a>, for $32.</p>`);
    setNamedLinks(doc, items);
    return doc.querySelector("p")!;
  };
  const opens = (text: string, event: NostrEvent) => named(text, event).querySelector("a")?.getAttribute("href");

  it("points a title at its own post when the writer linked another", () => {
    expect(opens("Gil Scott-Heron, I\u2019m New Here", phone)).toBe(BRAINSTORM_LINKS.citation(record));
    expect(opens("The Monthly Bullish Market", sports)).toBe(BRAINSTORM_LINKS.citation(market));
  });

  it("takes off a link that is wrong when the title is on several posts", () => {
    const line = named("Bitcoin Poker Therapy", sports);
    expect(line.querySelector("a")).toBeNull();
    expect(line.textContent).toBe("Bitcoin Poker Therapy, for $32.");
  });

  it.each([
    ["the right post", "Gil Scott-Heron, I'm New Here", record],
    ["one of several posts with its title", "Bitcoin Poker Therapy", poker[1]],
    ["a title in the paper's language", "A quartz watch with no brand", watch],
    ["its author's name", "Freedom.Tech", release],
    ["something its post talks about", "Shoe Dog", reading],
    ["one word", "Market", sports],
    ["nothing but a source", "Source", sports],
  ])("leaves alone a link to %s", (_, text, event) => {
    expect(opens(text, event)).toBe(BRAINSTORM_LINKS.citation(event));
  });
});
