// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import type { NostrEvent } from "nostr-tools";
import type { Corpus } from "./corpus";
import { toNevent } from "./desks";
import { setLayout } from "./layout";
import { BRAINSTORM_LINKS } from "./links";
import { houseStyleElement } from "./plan";
import { parsePage, serialize, withPaperCsp } from "./validate";

const paper = (body: string) =>
  parsePage(
    withPaperCsp(
      `<!doctype html><html lang="en"><head><meta charset="utf-8">${houseStyleElement()}</head><body><div class="sheet">${body}</div></body></html>`,
    ),
  );

const HEADER = `
  <div class="folio"><span>Vol. I · No. 48</span><span>Friday, November 13, 2026</span><span>24h to 7:47 a.m. WET</span></div>
  <header class="masthead"><h1><span class="the">The</span>Morning Reader</h1><p class="motto">News from the harbour</p></header>
  <div class="dateline"><span>Ranked as Reader</span><span>554 of 1,106 events</span><span>234 voices</span></div>`;
const words = (n: number) => Array.from({ length: n }, (_, i) => `word${i}`).join(" ");
const lead = (rail = `<article class="story"><h3 class="sub-head">Ferries</h3><p>${words(200)}</p></article>`) => `
  <section class="fold" id="lead"><div class="col span-8"><article class="story"><p class="kicker">The Lead</p>
    <h2 class="lead-head">The Bridge Opens</h2><p class="dek">After nine years.</p><p class="first">${words(400)}</p></article></div>
    <div class="col span-4">${rail}</div></section>`;
const band = (id: string, head: string, mark = "") =>
  `<section class="band" id="${id}"${mark && ` data-personal="${mark}"`}><div class="band-head"><h2>${head}</h2></div><p>${head} words.</p></section>`;

const order = (doc: Document) =>
  Array.from(doc.querySelector(".sheet")!.children).map((el) => el.id || el.className || el.localName);

/** Every run of text in `el`, in no order: what the page says, wherever it is set. */
const runs = (el: Element): string[] =>
  Array.from(el.childNodes)
    .flatMap((n) => (n instanceof Element ? runs(n) : [(n.textContent ?? "").trim()]))
    .filter(Boolean);

describe("the order of the page", () => {
  it("runs the lead first, then the news, then what is the reader's own, then the back page", () => {
    const doc = paper(
      HEADER +
        band("topics", "Your topics", "topics") +
        band("kitchen", "The Kitchen") +
        lead() +
        band("instrument", "The Instrument") +
        band("diary", "The Diary") +
        `<div class="agate" id="agate"><div class="cell"><p class="box-head">On Air</p></div></div>` +
        `<p class="note" id="foot">This edition Vol. I · No. 48, made from the reading coded 64CA67.</p>`,
    );
    setLayout(doc);
    expect(order(doc).slice(-7)).toEqual(["lead", "diary", "topics", "kitchen", "instrument", "agate", "foot"]);
    expect(order(doc).slice(0, 2)).toEqual(["folio", "masthead"]);
  });

  it("moves the lead with the section it stands in, its label still above it", () => {
    const wrapped = lead().replace(
      /^\s*<section class="fold" id="lead">([\s\S]*)<\/section>$/,
      `<section class="band" id="front"><div class="band-head"><h2>The Lead</h2></div><div class="fold" id="lead">$1</div></section>`,
    );
    const doc = paper(
      HEADER +
        band("topics", "Your topics", "topics") +
        wrapped +
        band("builders", "The Builders") +
        band("air", "On Air"),
    );
    setLayout(doc);
    expect(order(doc).slice(-4)).toEqual(["front", "builders", "topics", "air"]);
    expect(Array.from(doc.querySelector("#front")!.children, (el) => el.id || el.className)).toEqual([
      "band-head",
      "lead",
    ]);
  });

  it("knows a section by its heading alone, with a note set hard against it", () => {
    const headed = (id: string, head: string) =>
      `<section class="band" id="${id}"><div class="band-head"><h2>${head}</h2><p class="note">What you asked for</p></div><p>Words.</p></section>`;
    const doc = paper(
      HEADER +
        headed("topics", "Your topics") +
        headed("sale", "The Classifieds") +
        lead() +
        band("diary", "The Diary"),
    );
    setLayout(doc);
    expect(order(doc).slice(-4)).toEqual(["lead", "diary", "topics", "sale"]);
  });

  it("gathers the reader's boxes from beside the lead, with their topics, below the news", () => {
    const teams = `<div class="box" data-personal="teams"><p class="box-head">Your teams</p><p>They drew at home.</p></div>`;
    // One printed before sections were marked: known by its heading.
    const outlets = `<div class="box"><p class="box-head">Your outlets</p><p>A long read on rivers.</p></div>`;
    const story = `<article class="story"><h3 class="sub-head">Ferries</h3><p>${words(200)}</p></article>`;
    const doc = paper(
      HEADER + lead(teams + story + outlets) + band("topics", "Your topics", "topics") + band("diary", "The Diary"),
    );
    setLayout(doc);
    expect(order(doc).slice(-4)).toEqual(["lead", "diary", "band own-boxes", "topics"]);
    const boxes = doc.querySelector(".own-boxes")!;
    expect(Array.from(boxes.querySelectorAll(".box-head")).map((el) => el.textContent)).toEqual([
      "Your teams",
      "Your outlets",
    ]);
    expect(doc.querySelector("#lead")!.textContent).toContain("Ferries");
    expect(doc.querySelector("#lead .box")).toBeNull();
  });

  it("sets the events after the news, and leaves a story about events where it was", () => {
    const doc = paper(
      HEADER + lead() + band("events", "Events") + band("abroad", "Events in Caracas") + band("news", "In Brief"),
    );
    setLayout(doc);
    expect(order(doc).slice(-4)).toEqual(["lead", "abroad", "news", "events"]);
  });

  it("leaves a story alone that only quotes a post of the reader's", () => {
    const story = `<article class="story"><h3 class="sub-head">Ferries</h3><p data-personal="teams">${words(200)}</p></article>`;
    const doc = paper(HEADER + lead(story) + band("diary", "The Diary"));
    setLayout(doc);
    expect(order(doc).slice(-2)).toEqual(["lead", "diary"]);
    expect(doc.querySelector("#lead [data-personal]")).not.toBeNull();
  });

  it("changes no word of the paper, and is set once", () => {
    const doc = paper(HEADER + band("topics", "Your topics", "topics") + lead());
    const said = (d: Document) => Array.from(d.querySelectorAll(".fold, .band")).flatMap(runs).sort();
    const before = said(doc);
    expect(setLayout(doc)).toBe(true);
    const once = serialize(doc);
    expect(said(doc)).toEqual(before);
    expect(setLayout(doc)).toBe(false);
    expect(serialize(doc)).toBe(once);
  });
});

describe("the lead's columns", () => {
  const cols = (doc: Document) => doc.querySelectorAll("#lead > .col");

  it("sets the lead across the page when the column beside it is less than half as long", () => {
    const doc = paper(
      HEADER + lead(`<article class="story"><h3 class="sub-head">Ferries</h3><p>${words(30)}</p></article>`),
    );
    setLayout(doc);
    expect(cols(doc)).toHaveLength(1);
    expect(doc.querySelector("#lead")!.textContent).toContain("Ferries");
  });

  it("does so when all that stood beside it was the reader's own", () => {
    const doc = paper(
      HEADER +
        lead(`<div class="box" data-personal="teams"><p class="box-head">Your teams</p><p>${words(300)}</p></div>`),
    );
    setLayout(doc);
    expect(cols(doc)).toHaveLength(1);
  });

  it("leaves two columns that stand side by side", () => {
    const doc = paper(HEADER + lead());
    setLayout(doc);
    expect(cols(doc)).toHaveLength(2);
  });
});

describe("the lead's headline", () => {
  const classes = (doc: Document) =>
    Array.from(doc.querySelectorAll("h2, h3"), (h) => `${h.textContent}: ${h.className}`);

  it("is set as the lead's, by a writer who called it a main one", () => {
    const doc = paper(HEADER + lead().replace("lead-head", "main-head"));
    setLayout(doc);
    expect(classes(doc)).toEqual(["The Bridge Opens: lead-head", "Ferries: sub-head"]);
  });

  it("is one: a main headline beside it, or further down, stays a main one", () => {
    const second = `<article class="story"><h2 class="main-head">The Tide Turns</h2><p>${words(300)}</p></article>`;
    const doc = paper(
      HEADER +
        lead(second) +
        lead(second)
          .replace(/lead-head/, "main-head")
          .replace("Bridge", "Port"),
    );
    setLayout(doc);
    expect(classes(doc)).toEqual([
      "The Bridge Opens: lead-head",
      "The Tide Turns: main-head",
      "The Port Opens: main-head",
      "The Tide Turns: main-head",
    ]);
  });
});

describe("a headline's short hyphenated words", () => {
  it("are never split over two lines, and not a letter of it changes", () => {
    const head = `Peerings survive the Wi-Fi, a post-quantum e-cash <em>and Wi-Fi</em>`;
    const doc = paper(HEADER + lead().replace("The Bridge Opens", head).replace("Ferries", "The Wi-Fi Ferry"));
    setLayout(doc);
    expect(Array.from(doc.querySelectorAll(".whole"), (el) => el.textContent)).toEqual([
      "Wi-Fi",
      "e-cash",
      "Wi-Fi",
      "Wi-Fi",
    ]);
    expect(doc.querySelector(".lead-head")!.textContent).toBe(head.replace(/<.?em>/g, ""));
    expect(doc.querySelector(".lead-head em .whole")).not.toBeNull();
  });
});

describe("the lead's place in its column", () => {
  const BOX = `<div class="box" id="aside"><p class="note">The post came with a picture of the bridge.</p></div>`;
  const HEADS_AND_WORDS = `<p class="kicker">The Lead</p><h2 class="lead-head">The Bridge Opens</h2><p class="dek">After nine years.</p><p class="first">${words(400)}</p>`;
  const column = (inside: string) =>
    paper(
      `${HEADER}<section class="fold"><div class="col span-8" id="col">${inside}</div>
       <div class="col span-4"><article class="story"><p>${words(300)}</p></article></div></section>`,
    );
  /** What the column holds, top to bottom, and how the lead story itself opens. */
  const set = (doc: Document) => {
    setLayout(doc);
    const col = doc.getElementById("col")!;
    const story = doc.querySelector(".lead-head")!.parentElement!;
    return {
      column: Array.from(col.children, (el) => el.id || el.className),
      lead: Array.from(story.children, (el) => el.className),
    };
  };
  const LEAD = ["kicker", "lead-head", "dek", "first"];

  it("is first: a box set above the headline goes under the story", () => {
    const doc = column(`${BOX}<article class="story">${HEADS_AND_WORDS}</article>`);
    const before = runs(doc.body).sort();
    expect(set(doc)).toEqual({ column: ["story", "aside"], lead: LEAD });
    expect(runs(doc.body).sort()).toEqual(expect.arrayContaining(before.filter((t) => /picture|Bridge|years/.test(t))));
  });

  it("is first when its heads stand loose in the column, and stays in one piece", () => {
    expect(set(column(BOX + HEADS_AND_WORDS))).toEqual({ column: ["story", "aside"], lead: LEAD });
  });

  it("is first when the box stands inside the story, or another story stands over it", () => {
    expect(set(column(`<article class="story">${BOX}${HEADS_AND_WORDS}</article>`))).toEqual({
      column: ["story", "aside"],
      lead: LEAD,
    });
    const other = `<article class="story" id="other"><h3>Ferries</h3><p>They sail.</p></article>`;
    expect(set(column(`${other}${BOX}<article class="story">${HEADS_AND_WORDS}</article>`))).toEqual({
      column: ["story", "other", "aside"],
      lead: LEAD,
    });
  });

  it("keeps its picture under the headline when a box stood between them", () => {
    const art = `<figure class="lead-art"><img src="https://example.com/bridge.jpg" alt=""></figure>`;
    expect(set(column(`${art}${BOX}<article class="story">${HEADS_AND_WORDS}</article>`))).toEqual({
      column: ["story", "aside"],
      lead: ["kicker", "lead-head", "dek", "lead-art", "first"],
    });
  });

  it("leaves a box under the story, and a label over it, where they are", () => {
    const label = `<p class="kicker" id="label">Front page</p>`;
    expect(set(column(`${label}<article class="story">${HEADS_AND_WORDS}</article>${BOX}`))).toEqual({
      column: ["label", "story", "aside"],
      lead: LEAD,
    });
  });
});

describe("the lead's picture", () => {
  const event = (id: string) =>
    ({
      id: id.repeat(64),
      pubkey: "e".repeat(64),
      kind: 1,
      created_at: 1,
      tags: [],
      content: id,
      sig: "",
    }) as NostrEvent;
  const BRIDGE = event("a");
  const WALLET = event("b");
  const cite = (e: NostrEvent) => `<a href="https://brainstorm.world/e/${toNevent(e.id)}">Source</a>`;
  const corpus = {
    links: BRAINSTORM_LINKS,
    desks: { notes: [BRIDGE, WALLET] },
    art: [
      { id: "art-1", url: "https://example.com/bridge.jpg", eventId: BRIDGE.id },
      { id: "art-2", url: "https://example.com/wallet.jpg", eventId: WALLET.id },
    ],
  } as unknown as Corpus;
  const figure = (name: string) =>
    `<figure class="lead-art"><img src="https://example.com/${name}.jpg" alt=""><figcaption>${name}</figcaption></figure>`;
  // The picture above the headline, the lead's heads loose in the column: both as a model has written them.
  const front = (picture: string) =>
    paper(`${HEADER}<div class="fold" id="lead"><div class="col span-8">${picture}<span class="kicker">The Lead</span>
      <h1 class="lead-head">The Bridge Opens</h1><p class="dek">After nine years.</p>
      <div class="story"><p class="first">${words(300)} ${cite(BRIDGE)}</p></div></div>
      <div class="col span-4"><div class="story"><p>${words(200)} ${cite(WALLET)}</p></div></div></div>`);
  const heads = (doc: Document) =>
    Array.from(doc.querySelector(".lead-head")!.parentElement!.children).map((el) => el.className);

  it("stands under the headline when it is from a post the lead cites", () => {
    const doc = front(figure("bridge"));
    setLayout(doc, corpus);
    expect(heads(doc)).toEqual(["kicker", "lead-head", "dek", "lead-art", "first"]);
  });

  it("is left out when it is from a post the lead never cites, though another story does", () => {
    const doc = front(figure("wallet"));
    setLayout(doc, corpus);
    expect(doc.querySelector(".lead-art")).toBeNull();
    expect(heads(doc)).toEqual(["kicker", "lead-head", "dek", "first"]);
  });

  it("stays on a paper read back without its posts, where nobody can tell", () => {
    const doc = front(figure("wallet"));
    setLayout(doc);
    expect(heads(doc)).toEqual(["kicker", "lead-head", "dek", "lead-art", "first"]);
  });
});

describe("the lines around the nameplate", () => {
  const spans = (doc: Document) => Array.from(doc.querySelectorAll(".folio > span")).map((el) => el.textContent);

  it("are one line of three, the date in the middle still", () => {
    const doc = paper(HEADER + lead());
    setLayout(doc);
    expect(spans(doc)).toEqual([
      "Vol. I · No. 48 · Ranked as Reader",
      "Friday, November 13, 2026",
      "24h to 7:47 a.m. WET · 554 of 1,106 events · 234 voices",
    ]);
    expect(doc.querySelector(".dateline")).toBeNull();
  });

  it("stay two when either is not the three the brief asks for", () => {
    const doc = paper(HEADER.replace("<span>234 voices</span>", "") + lead());
    setLayout(doc);
    expect(spans(doc)[0]).toBe("Vol. I · No. 48");
    expect(doc.querySelector(".dateline")).not.toBeNull();
  });
});

describe("the forecast on a paper printed when it was a tall strip", () => {
  it("is set as the one line it is now", () => {
    const doc = paper(`${HEADER}<aside class="forecast" data-forecast="" data-personal="weather">
      <div class="forecast-now"><span class="forecast-place">Lisbon</span> <span class="forecast-temp">13°C</span>
        <span class="forecast-words">Clear sky</span> <span class="forecast-sun">Sunrise 07:43 · Sunset 17:14</span></div>
      <ol class="forecast-days"><li><span class="forecast-day">Today</span> <span class="forecast-range">14° <span class="low">6°</span></span>
        <span class="forecast-sky">Clear sky</span> <span class="forecast-rain">0% rain</span></li></ol>
      <p class="forecast-credit"><a href="https://open-meteo.com/">Weather data by Open-Meteo.com</a></p></aside>${lead()}`);
    const old = doc.createElement("style");
    old.setAttribute("data-forecast", "");
    old.textContent = ".forecast-sun{font-size:.7rem}";
    doc.head.append(old);

    setLayout(doc);

    const strip = doc.querySelector(".forecast")!;
    expect((strip.textContent ?? "").replace(/\s+/g, " ").trim()).toBe(
      "Lisbon 13°C Clear sky Today 14° 6° Weather data by Open-Meteo.com",
    );
    expect(doc.querySelectorAll("style[data-forecast]")).toHaveLength(1);
    expect(doc.querySelector("style[data-forecast]")!.textContent).not.toContain("forecast-sun");
  });
});
