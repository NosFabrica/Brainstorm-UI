// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { readSeason, teamFor, type TeamScores } from "@/lib/scores/season";
import { SCORED_LEAGUES } from "@/config/scores";
import { ASKED, SEASON } from "@/test/openLigaDb";
import { EditionClock } from "./edition";
import { setLayout } from "./layout";
import { publishedCopy } from "./personal";
import { setScores } from "./scores";
import { parsePage, serialize } from "./validate";

const season = readSeason(SEASON, SCORED_LEAGUES[0], ASKED)!;
const scores = (...names: string[]): TeamScores[] => names.map((n) => ({ ...teamFor(n)!, season }));
const clock = EditionClock.UTC;
const text = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();
const set = (doc: Document, given: TeamScores[], now = ASKED, language: string | null = "en-GB") =>
  setScores(doc, given, { clock: clock.writing("pt"), language, now });

const BOX = `<div class="box" data-personal="teams"><div class="box-head">Your teams</div><div class="wire-item"><p>Liverpool. A post says so.</p></div></div>`;
const page = (
  box = BOX,
) => `<!doctype html><html><head><meta charset="utf-8"><title>The Daily Me</title><style>:root{--ink:#111}</style></head><body><div class="sheet">
<header class="masthead"><h1>The Daily Me</h1></header>
<section class="fold"><div class="col"><div class="story"><h2 class="lead-head">A lead</h2><p data-personal="teams">Story.</p></div></div>${box}</section>
<section class="band"><div class="band-head"><h2>Classifieds</h2></div><p>For sale.</p></section>
<footer class="note">Made from the reading coded AB12</footer>
</div></body></html>`;

describe("a reader's teams' scores on a printed paper", () => {
  it("head the box their news is in: the last result, what is next in the league and the place in the table", () => {
    const doc = parsePage(page());
    set(doc, scores("Liverpool", "Arsenal"));
    const box = doc.querySelector(".box")!;
    expect(Array.from(box.children, (el) => el.className)).toEqual([
      "box-head",
      "scores",
      "wire-item",
      "scores-credit",
    ]);
    const [liverpool, arsenal] = Array.from(box.querySelectorAll(".scores-team"), text);
    expect(liverpool).toBe(
      "Full time · Sat 26 Dec Hull City 1 Liverpool 1 Next in the league: at Aston Villa, Wed 30 Dec, 20:15 In the league: 5th",
    );
    expect(arsenal).toContain("Next in the league: at Fulham, Wed 30 Dec, 19:30 In the league: 1st");
    expect(text(box.querySelector(".mine"))).toBe("Liverpool");
  });

  it("say whose they are and how old, with the licence", () => {
    const doc = parsePage(page());
    set(doc, scores("Liverpool"));
    const credit = doc.querySelector(".scores-credit")!;
    expect(text(credit)).toBe("Scores from OpenLigaDB (ODbL), as of 03:09, Wed 30 Dec.");
    expect(Array.from(credit.querySelectorAll("a"), (a) => [a.href, a.target, a.rel])).toEqual([
      ["https://www.openligadb.de/", "_blank", "noopener noreferrer"],
      ["https://opendatacommons.org/licenses/odbl/1-0/", "_blank", "noopener noreferrer"],
    ]);
    const undated = parsePage(page());
    set(undated, [{ ...scores("Liverpool")[0], season: { ...season, askedAt: null } }]);
    expect(text(undated.querySelector(".scores-credit"))).toBe("Scores from OpenLigaDB (ODbL).");
  });

  it("don't call a match that has started what is next", () => {
    const doc = parsePage(page());
    set(doc, scores("Liverpool"), Date.parse("2026-12-30T21:00:00Z") / 1000);
    const told = text(doc.querySelector(".scores-team"));
    expect(told).toContain("No result yet: at Aston Villa, Wed 30 Dec, 20:15");
    expect(told).toContain("Next in the league: Coventry City at home, Sat 2 Jan, 15:00");
  });

  it("with no box that day, stand in one of their own below the news", () => {
    const doc = parsePage(page(""));
    set(doc, scores("Liverpool"));
    setLayout(doc);
    const box = doc.querySelector(".box")!;
    expect(text(box.querySelector(".box-head"))).toBe("Your teams");
    expect(box.querySelector(".scores")).not.toBeNull();
    const parts = Array.from(doc.querySelector(".sheet")!.children, (el) => el.className);
    expect(parts).toEqual(["masthead", "fold", "band own-boxes", "band", "note"]);
  });

  it("stay beside the box the layout moves, and are set in a paper with no fold", () => {
    const doc = parsePage(page());
    set(doc, scores("Liverpool"));
    setLayout(doc);
    expect(text(doc.querySelector(".own-boxes .box .scores .mine"))).toBe("Liverpool");
    const plain = parsePage("<!doctype html><html><head></head><body><p>Story.</p></body></html>");
    set(plain, scores("Liverpool"));
    expect(plain.body.lastElementChild?.querySelector(".scores")).not.toBeNull();
    expect(plain.body.firstElementChild?.localName).toBe("p");
  });

  it("are left out when a team has neither played nor plays within a week", () => {
    const doc = parsePage(page(""));
    const before = serialize(doc);
    set(doc, scores("Liverpool"), Date.parse("2027-06-15T08:00:00Z") / 1000);
    expect(serialize(doc)).toBe(before);
  });

  it("are set once however often they are set, and taken away with nothing to say", () => {
    const doc = parsePage(page(""));
    const before = serialize(doc);
    set(doc, scores("Liverpool"));
    set(doc, scores("Liverpool"));
    expect(doc.querySelectorAll(".scores")).toHaveLength(1);
    expect(doc.querySelectorAll(".box")).toHaveLength(1);
    expect(doc.querySelectorAll("style")).toHaveLength(2);
    set(doc, []);
    expect(serialize(doc)).toBe(before);
  });

  it("are the reader's own: gone from a copy that keeps teams private, credited in one that doesn't", () => {
    for (const box of [BOX, ""]) {
      const doc = parsePage(page(box));
      set(doc, scores("Liverpool"));
      const whole = serialize(doc);
      const open = publishedCopy(whole, ["weather"]).html;
      expect(open).toContain("OpenLigaDB");
      expect(open).toContain("scores-credit");
      const kept = publishedCopy(whole, ["teams"]);
      expect(kept.removed).toEqual(["teams"]);
      expect(kept.html).not.toMatch(/scores|OpenLigaDB|Liverpool/);
      expect(kept.html).toContain("--ink:#111");
    }
  });

  it("find the box by its heading on a page whose writer forgot the mark", () => {
    const doc = parsePage(page(BOX.replace(' data-personal="teams"', "")));
    set(doc, scores("Liverpool"));
    expect(doc.querySelectorAll(".box")).toHaveLength(1);
    expect(publishedCopy(serialize(doc), ["teams"]).html).not.toContain("OpenLigaDB");
  });

  it("write a source's own name for a team as text", () => {
    const odd = { id: 8791, name: "<img src=x>", code: "IMG", item: null };
    const matches = season.matches.map((m) => (m.home.id === 8791 ? { ...m, home: odd } : m));
    const doc = parsePage(page());
    set(doc, [{ ...scores("Liverpool")[0], season: { ...season, matches } }]);
    expect(doc.querySelector(".scores img")).toBeNull();
    expect(text(doc.querySelector(".scores"))).toContain("<img src=x>");
  });
});
