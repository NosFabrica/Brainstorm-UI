// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { setLayout } from "./layout";
import { publishedCopy } from "./personal";
import { houseStyleElement } from "./plan";
import { parsePage, serialize, withPaperCsp } from "./validate";

const words = (n: number, of = "word") => Array.from({ length: n }, (_, i) => `${of}${i}`).join(" ");
const LEAD = `<section class="fold"><div class="col span-8"><article class="story"><h2 class="lead-head">The Bridge Opens</h2><p>${words(400)}</p></article></div>
  <div class="col span-4"><article class="story"><h3 class="sub-head">Ferries</h3><p>${words(200)}</p></article></div></section>`;
const paper = (body: string) =>
  parsePage(
    withPaperCsp(
      `<!doctype html><html lang="en"><head><meta charset="utf-8">${houseStyleElement()}</head><body><div class="sheet"><header class="masthead"><h1>The Morning</h1></header>${LEAD}${body}</div></body></html>`,
    ),
  );
const band = (head: string, inside: string) =>
  `<section class="band"><div class="band-head"><h2>${head}</h2></div>${inside}</section>`;
const cell = (id: string, n: number, more = "") =>
  `<div class="cell" id="${id}"><p class="kicker">${id}</p><p>${words(n, id)}</p>${more}</div>`;
const story = (id: string, n: number) =>
  `<article class="story" id="${id}"><h3 class="small-head">${id}</h3><p>${words(n, id)}</p></article>`;

const set = (body: string) => {
  const doc = paper(body);
  setLayout(doc);
  return doc;
};
/** What each column of the last section's row says, by the kickers and heads in it. */
const columns = (doc: Document) =>
  Array.from(doc.querySelectorAll(".sheet > :last-child :is(.cols2, .cols3, .cols4, .fold) > *")).map((col) =>
    Array.from(col.querySelectorAll(".kicker, .small-head"), (el) => el.textContent),
  );

describe("a section's columns", () => {
  it("sets two short stories in one column beside a long one, in the order they were written", () => {
    const doc = set(
      band("The Network", `<div class="cols3">${cell("Long", 90)}${cell("Short", 40)}${cell("Brief", 20)}</div>`),
    );
    expect(columns(doc)).toEqual([["Long"], ["Short", "Brief"]]);
  });

  it("leaves a row alone when its stories are about as long as each other", () => {
    const row = `<div class="cols3">${cell("One", 60)}${cell("Two", 62)}${cell("Three", 58)}</div>`;
    const doc = set(band("The Network", row));
    expect(doc.querySelector(".sheet > :last-child .cols3")?.outerHTML).toBe(row);
  });

  it("sets a picture in a column of its own beside its story's words", () => {
    const figure = `<figure><img src="https://example.com/a.png" alt="A chart"><figcaption>A chart</figcaption></figure>`;
    const doc = set(band("The Diary", `<div class="cols2">${cell("Chart", 60, figure)}${cell("Snow", 60)}</div>`));
    const alone = doc.querySelector("figure")!.parentElement!;
    expect(alone.children).toHaveLength(1);
    expect(columns(doc).flat()).toEqual(["Chart", "Snow"]);
  });

  it("hands a short story from a full column to an emptier one, each keeping the story at its head", () => {
    const doc = set(
      band(
        "The Workshop",
        `<div class="fold"><div class="col span-6">${story("Forge", 150)}${story("Tools", 70)}${story("Nails", 70)}</div>
         <div class="col span-6">${story("Market", 100)}</div></div>`,
      ),
    );
    const [first, second] = columns(doc);
    expect([first[0], second[0]]).toEqual(["Forge", "Market"]);
    expect([first.length, second.length]).toEqual([2, 2]);
  });

  it("keeps every word of every story", () => {
    const body = band(
      "The Network",
      `<div class="cols3">${cell("Long", 90)}${cell("Short", 40)}${cell("Brief", 20)}</div>`,
    );
    const said = (doc: Document) => doc.querySelector(".sheet > :last-child")!.textContent!.split(/\s+/).sort();
    const runs = (doc: Document) => said(doc).join("").split("").sort().join("");
    expect(runs(set(body))).toBe(runs(paper(body)));
  });

  it("sets two lists of a length side by side on the back page", () => {
    const list = (head: string) =>
      band(head, `<div class="box">${`<div class="wire-item"><p>${words(12)}</p></div>`.repeat(5)}</div>`);
    const heads = Array.from(set(list("On Air") + list("Coming Up")).querySelectorAll(".pair > .band h2"));
    expect(heads.map((h) => h.textContent)).toEqual(["On Air", "Coming Up"]);
  });
});

describe("a lead shorter than what stands beside it", () => {
  const PICTURE = `<figure><img src="https://example.com/a.png" width="640" height="480" alt="A tower"></figure>`;
  const front = (lead: number, rail: string) => {
    const doc = parsePage(
      withPaperCsp(
        `<!doctype html><html lang="en"><head><meta charset="utf-8">${houseStyleElement()}</head><body><div class="sheet"><header class="masthead"><h1>The Morning</h1></header>
        <div class="fold"><div class="col span-8"><article class="story"><h2 class="lead-head">The Bridge Opens</h2><p>${words(lead)}</p></article></div>
        <div class="col span-4">${rail}</div></div>${band("The Network", `<p>${words(40)}</p>`)}</div></body></html>`,
      ),
    );
    setLayout(doc);
    return doc;
  };
  const ids = (doc: Document, where: string) => Array.from(doc.querySelectorAll(where), (el) => el.textContent);
  const beside = (doc: Document) => ids(doc, ".fold > .col:nth-child(2) .small-head");

  it("keeps beside it what comes out about as long, and sets the rest in a row of its own under both", () => {
    const tall = story("Tower", 90).replace("<p>", `${PICTURE}<p>`);
    const doc = front(330, story("Ferries", 80) + tall + story("Tides", 40));
    expect(beside(doc)).toEqual(["Ferries", "Tides"]);
    expect(ids(doc, ".fold + .lead-more h3")).toEqual(["Tower"]);
    expect(doc.querySelector(".lead-more figure")).not.toBeNull();
    expect(doc.querySelector(".lead-more")!.nextElementSibling?.matches(".band")).toBe(true);
  });

  it("is set right in a paper printed before this was, and once", () => {
    const old = front(330, story("Ferries", 80));
    const style = old.head.querySelector("style[data-paper-layout]")!;
    style.setAttribute("data-paper-layout", "");
    style.textContent = "/* as it was */";
    const rail = old.querySelector(".fold > .col:nth-child(2)")!;
    rail.insertAdjacentHTML("beforeend", story("Tower", 200) + story("Tides", 40));
    expect(setLayout(old)).toBe(true);
    expect(beside(old)).toEqual(["Ferries", "Tides"]);
    expect(ids(old, ".fold + .lead-more h3")).toEqual(["Tower"]);
    expect(old.head.querySelectorAll("style[data-paper-layout]")).toHaveLength(1);
    expect(old.head.querySelector("style[data-paper-layout]")!.textContent).toContain(".lead-more");
    expect(setLayout(old)).toBe(false);
  });

  it("stays as the writer set it when the two are about as long as each other", () => {
    const doc = front(420, story("Ferries", 90) + story("Tides", 80));
    expect(beside(doc)).toEqual(["Ferries", "Tides"]);
    expect(doc.querySelector(".lead-more")).toBeNull();
  });

  it("loses no story, however many stood beside it", () => {
    const names = ["Ferries", "Tower", "Tides", "Market", "Library", "Gardens"];
    const doc = front(150, names.map((name) => story(name, 80)).join(""));
    expect(ids(doc, "h3").sort()).toEqual([...names].sort());
    expect(beside(doc)[0]).toBe("Ferries");
    expect(beside(doc).length).toBeLessThan(4);
  });

  it("keeps the reader's own story beside it, where a published copy can take it out", () => {
    const own = story("Secret", 90).replace("<article", `<article data-personal="topics"`);
    const doc = front(150, story("Ferries", 80) + own + story("Tides", 90));
    expect(beside(doc)).toContain("Secret");
    expect(ids(doc, ".lead-more h3")).toEqual(["Tides"]);
    expect(publishedCopy(serialize(doc), ["topics"]).html).not.toContain("Secret0");
  });
});

describe("a picture the writer asked to stand whole", () => {
  it("has a caption that wraps: only a headline's word is held to one line", () => {
    const css = set("").head.querySelector("style[data-paper-layout]")!.textContent!;
    const held = Array.from(css.matchAll(/([^{}]+)\{[^{}]*white-space: nowrap/g), (m) =>
      m[1].split("*/").pop()!.trim(),
    );
    const page = parsePage(`<figure class="whole"><figcaption>A caption</figcaption></figure>`);
    expect(held.length).toBeGreaterThan(0);
    expect(held.filter((selector) => page.querySelector(selector))).toEqual([]);
  });
});

describe("the big letter a lead opens on", () => {
  it("is not floated where the browser can set it: Safari draws a floated one twice in columns", () => {
    const css = set("").head.querySelector("style[data-paper-layout]")!.textContent!;
    expect(css).toMatch(
      /@supports \(initial-letter: 2\) or \(-webkit-initial-letter: 2\)[^}]*p\.first::first-letter\s*\{[^}]*float: none/,
    );
  });
});

describe("a section the reader keeps private", () => {
  it("is never set in a column with a story that is published", () => {
    const own = cell("Secret", 40).replace("<div", `<div data-personal="teams"`);
    for (const row of [
      `<div class="cols3">${cell("Long", 90)}${own}${cell("Brief", 20)}</div>`,
      `<div class="cols3">${cell("Long", 90)}${cell("Short", 40)}${own}</div>`,
    ]) {
      expect(set(band("The Network", row)).querySelectorAll(".sheet > :last-child .cell")).toHaveLength(3);
      const { html } = publishedCopy(serialize(set(band("The Network", row))), ["teams"]);
      expect(html).not.toContain("Secret0");
      expect(html).toContain("Long0");
      expect(html).toMatch(/Brief0|Short0/);
    }
  });
});
