// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import type { NostrEvent } from "nostr-tools";
import type { Corpus } from "./corpus";
import { toNevent } from "./desks";
import { BRAINSTORM_LINKS } from "./links";
import { markPersonal, publishedCopy } from "./personal";
import { parsePage, serialize, withPaperCsp } from "./validate";

const paper = (body: string) =>
  withPaperCsp(`<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>The Lisbon Morning</title></head>
<body>
<div class="sheet">
  <header class="masthead"><h1>The Lisbon Morning</h1></header>
  <section class="lead"><h2>The relay held</h2><p>She said <q>the relay held</q>.</p></section>
${body}
</div>
</body>
</html>`);

const marked = paper(`
  <section class="band" data-personal="topics">
    <div class="band-head"><h2>Your topics</h2><p class="note">Jazz</p></div>
    <div class="cell"><p>A quartet played until two.</p></div>
  </section>
  <aside class="rail">
    <div class="box"><p class="box-head">Conditions</p><p>Fees are low.</p></div>
    <div class="box" data-personal="teams"><p class="box-head">Your teams · Benfica</p><p>They drew at home.</p></div>
  </aside>`);

const text = (html: string) => parsePage(html).body.textContent ?? "";

describe("the copy of a paper that is published", () => {
  it("leaves out the sections the reader keeps private, and nothing else", () => {
    const out = publishedCopy(marked, ["teams"]);

    expect(out.removed).toEqual(["teams"]);
    expect(text(out.html)).not.toContain("Benfica");
    expect(text(out.html)).not.toContain("They drew at home");
    // The rest is every word of the paper, the reader's public topics included.
    expect(text(out.html)).toContain("A quartet played until two.");
    expect(text(out.html)).toContain("Fees are low.");
    expect(text(out.html)).toContain("the relay held");
  });

  it("is the paper itself when nothing in it is private", () => {
    expect(publishedCopy(marked, [])).toEqual({ html: marked, removed: [] });
    expect(publishedCopy(marked, ["weather"])).toEqual({ html: marked, removed: [] });
  });

  it("no longer names a section left out in the comment that lists the paper's sections", () => {
    const listed = (names: string) => marked.replace("<body>", `<body><!-- sections: ${names} -->`);
    // Named as it is headed, or as the writer was asked to head it.
    const out = publishedCopy(listed("Front Page · Conditions · Your topics · Your Teams"), ["teams"]);
    expect(out.html).toContain("<!-- sections: Front Page · Conditions · Your topics -->");

    // A heading of the writer's own.
    const own = listed("Conditions · The Card").replace("Your teams · Benfica", "The Card");
    expect(publishedCopy(own, ["teams"]).html).toContain("<!-- sections: Conditions -->");

    // Named there, and nowhere on the page.
    expect(publishedCopy(listed("Conditions · Your weather"), ["weather"]).html).not.toContain("Your weather");
    // None left: no empty list.
    expect(publishedCopy(listed("Your teams"), ["teams"]).html).not.toContain("sections:");
  });

  it("takes a passage out wherever it sits, and what it shared with another private section", () => {
    const page = paper(`
  <section class="lead-more"><p>Elsewhere in the city.</p><p data-personal="teams topics">Benfica's striker loves jazz.</p></section>`);

    const out = publishedCopy(page, ["topics"]);

    expect(text(out.html)).not.toContain("striker");
    expect(text(out.html)).toContain("Elsewhere in the city.");
  });

  it("leaves no empty shell where a section was the only thing in its place", () => {
    const page = paper(`
  <aside class="rail"><div class="box" data-personal="teams"><p class="box-head">Your teams</p><p>They drew.</p></div></aside>`);

    const out = publishedCopy(page, ["teams"]);

    expect(parsePage(out.html).querySelector("aside")).toBeNull();
  });

  it("finds the section by its heading in a paper printed before sections were marked", () => {
    const old = paper(`
  <section class="band">
    <div class="band-head"><h2>Your topics</h2><p class="note">Jazz</p></div>
    <div class="cell"><p>A quartet played until two.</p></div>
  </section>
  <aside class="rail">
    <div class="box"><p class="box-head">Conditions</p><p>Fees are low.</p></div>
    <div class="box"><p class="box-head">Your teams · Benfica</p><p>They drew at home.</p></div>
  </aside>`);

    const out = publishedCopy(old, ["teams", "topics"]);

    expect(out.removed).toEqual(["teams", "topics"]);
    expect(text(out.html)).not.toContain("quartet");
    expect(text(out.html)).not.toContain("Benfica");
    expect(text(out.html)).toContain("Fees are low.");
    expect(text(out.html)).toContain("the relay held");
  });

  it("leaves out the outlets a reader follows, marked or only headed, when they are private", () => {
    const body = (mark: string) => `
  <aside class="rail">
    <div class="box"><p class="box-head">Conditions</p><p>Fees are low.</p></div>
    <div class="box"${mark}><p class="box-head">Your outlets</p><p>The Guardian: a story about rivers.</p></div>
  </aside>`;
    for (const page of [paper(body(' data-personal="outlets"')), paper(body(""))]) {
      const out = publishedCopy(page, ["weather", "outlets"]);
      expect(out.removed).toEqual(["outlets"]);
      expect(text(out.html)).not.toContain("rivers");
      expect(text(out.html)).toContain("Fees are low.");
    }
  });
});

describe("a paper printed with a post's marks in its quotes", () => {
  it("is published without them, though nothing in it is private", () => {
    const { html, removed } = publishedCopy('<!doctype html><body><blockquote>"It is **open**"</blockquote>', []);
    expect(html).toContain("<blockquote>It is open</blockquote>");
    expect(removed).toEqual([]);
  });
});

describe("the front page where a private section was taken out beside the lead", () => {
  const LONG = "The harbour bridge opens on Friday after two years of work, and the trams go back to their old line. ";
  const outlets = (words: string) =>
    `<div class="box" data-personal="outlets"><p class="box-head">Your outlets</p><p>${words}</p></div>`;
  const front = (rail: string, lead = LONG.repeat(20)) =>
    paper(`
  <section class="fold">
    <div class="col span-8"><article class="story"><figure class="lead-art"><img src="https://example.com/b.jpg" alt=""></figure>
      <p class="kicker">The Lead</p><h2 class="lead-head">The Bridge Opens</h2><p class="byline">City desk</p><p class="first">${lead}</p></article></div>
    <div class="col span-4">${rail}</div>
  </section>`);
  const foldOf = (html: string) => parsePage(html).querySelector(".fold")!;

  it("sets the lead across the page, with what is left beside it flowing in after", () => {
    const beside = `<div class="box"><p class="box-head">Conditions</p><p>Fees are low.</p></div>`;
    const out = publishedCopy(front(outlets(LONG.repeat(8)) + beside), ["outlets"]).html;
    const fold = foldOf(out);

    expect(fold.querySelectorAll(".col")).toHaveLength(1);
    expect(fold.querySelector(".col")!.lastElementChild!.textContent).toBe("ConditionsFees are low.");
    expect(text(out)).toContain(LONG.repeat(20).trim());
    expect(text(out)).not.toContain("Your outlets");
    // The headline leads, the picture under it: a picture above would hold a column of its own.
    expect([...fold.querySelector(".story")!.children].map((el) => el.className)).toEqual([
      "kicker",
      "lead-head",
      "byline",
      "lead-art",
      "first",
    ]);
  });

  it("does so where the private section was all there was beside the lead", () => {
    const out = publishedCopy(front(outlets(LONG)), ["outlets"]).html;
    expect(foldOf(out).classList).toContain("flowed");
    expect(foldOf(out).querySelectorAll(".col")).toHaveLength(1);
  });

  it("leaves two columns that still stand side by side", () => {
    const beside = `<div class="box"><p class="box-head">Conditions</p><p>${LONG.repeat(16)}</p></div>`;
    const out = publishedCopy(front(beside + outlets(LONG)), ["outlets"]).html;
    expect(foldOf(out).classList).not.toContain("flowed");
    expect(foldOf(out).querySelectorAll(".col")).toHaveLength(2);
  });

  it("does so for a short column the paper was printed with, whatever is kept private", () => {
    const short = `<div class="box"><p class="box-head">Conditions</p><p>Fees are low.</p></div>`;
    const out = publishedCopy(front(short), []);
    expect(out.removed).toEqual([]);
    expect(foldOf(out.html).querySelectorAll(".col")).toHaveLength(1);
    expect(text(out.html)).toContain("Fees are low.");
  });
});

describe("marking a printed page", () => {
  const ev = (id: string, content: string) =>
    ({ id: id.repeat(64), kind: 1, pubkey: "aa".repeat(32), created_at: 0, tags: [], sig: "", content }) as NostrEvent;
  const NEWS = ev("a", "The relay held all night.");
  const MATCH = ev("b", "Benfica drew at home.");
  const GIG = ev("c", "A quartet played until two.");
  const interest = (kind: "team" | "topic", name: string) => ({ kind, name, words: name.toLowerCase() });
  const corpus = {
    desks: { notes: [NEWS], interests: [MATCH, GIG] },
    // The relay post was also found for the reader's topic: it is the day's news all the same.
    interests: [
      { interest: interest("team", "Benfica"), events: [MATCH] },
      { interest: interest("topic", "Jazz"), events: [GIG, NEWS] },
    ],
    links: BRAINSTORM_LINKS,
  } as unknown as Corpus;
  const cite = (event: NostrEvent) => `<a href="https://brainstorm.world/e/${toNevent(event.id)}">Source</a>`;

  it("marks a passage that cites a post found only for the reader's team, wherever the writer put it", () => {
    const doc = parsePage(
      paper(`
  <section class="more">
    <p id="news">The relay held (${cite(NEWS)}).</p>
    <p id="match">Benfica drew (${cite(MATCH)}).</p>
  </section>`),
    );

    markPersonal(doc, corpus);

    expect(doc.getElementById("match")?.getAttribute("data-personal")).toBe("teams");
    expect(doc.getElementById("news")?.hasAttribute("data-personal")).toBe(false);
    // So a reader who keeps their teams private publishes the page without it.
    const out = publishedCopy(serialize(doc), ["teams"]);
    expect(text(out.html)).not.toContain("Benfica drew");
    expect(text(out.html)).toContain("The relay held (Source).");
  });

  it("marks a passage citing a post found only for an outlet the reader follows as their outlets, not their topics", () => {
    const STORY = ev("d", "Read this https://www.theguardian.com/a-story");
    const followed = {
      desks: { notes: [NEWS], interests: [STORY] },
      interests: [
        {
          interest: { kind: "outlet", name: "The Guardian", words: "theguardian.com", site: "theguardian.com" },
          events: [STORY],
        },
      ],
      links: BRAINSTORM_LINKS,
    } as unknown as Corpus;
    const doc = parsePage(
      paper(`<section class="more"><p id="story">A story about rivers (${cite(STORY)}).</p></section>`),
    );

    markPersonal(doc, followed);

    expect(doc.getElementById("story")?.getAttribute("data-personal")).toBe("outlets");
    // A reader whose topics show and whose outlets don't publishes the page without it.
    expect(text(publishedCopy(serialize(doc), ["weather", "outlets"]).html)).not.toContain("rivers");
  });

  it("leaves a section the writer marked as it is, and drops a mark that names no section", () => {
    const doc = parsePage(
      paper(`
  <section class="band" data-personal="Topics" id="band"><h2>Your topics</h2><p id="gig">A quartet (${cite(GIG)}).</p></section>
  <p id="odd" data-personal="everything">Fees are low.</p>`),
    );

    markPersonal(doc, corpus);

    expect(doc.getElementById("band")?.getAttribute("data-personal")).toBe("topics");
    expect(doc.getElementById("gig")?.hasAttribute("data-personal")).toBe(false);
    expect(doc.getElementById("odd")?.hasAttribute("data-personal")).toBe(false);
  });
});
