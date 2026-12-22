// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { gridCss, setGrid, unsetSpans } from "./grid";
import { publishedCopy } from "./personal";
import { houseStyleElement } from "./plan";
import { parsePage, serialize, withPaperCsp } from "./validate";

/** A front page whose fold is set `lead` + `rail` columns wide, as the writer left it. */
const paper = (lead: number, rail: number) =>
  withPaperCsp(`<!doctype html><html lang="en"><head><meta charset="utf-8">${houseStyleElement()}
<style>.thinfold { border-bottom: 1px solid var(--ink); }</style></head><body><div class="sheet">
<div class="fold thinfold"><div class="col span-${lead}"><article class="story"><p class="first">One post today.</p></article></div>
<div class="col span-${rail}"><div class="box"><div class="box-head">The Diary</div><p>Quiet.</p></div></div></div>
</div></body></html>`);

describe("a column across a width the house stylesheet has no rule for", () => {
  it("finds the widths the house sheet lacks, and none it sets", () => {
    expect(unsetSpans(parsePage(paper(7, 5)))).toEqual([7]);
    expect(unsetSpans(parsePage(paper(8, 4)))).toEqual([]);
    expect(unsetSpans(parsePage(paper(9, 3)))).toEqual([9]);
  });

  it("puts the rule in once, after the house sheet and before the writer's own", () => {
    const doc = parsePage(paper(7, 5));
    expect(setGrid(doc)).toBe(true);
    expect(setGrid(doc)).toBe(false);
    const styles = Array.from(doc.head.querySelectorAll("style"));
    expect(styles.map((s) => s.id || (s.hasAttribute("data-paper-grid") ? "grid" : "own"))).toEqual([
      "house",
      "grid",
      "own",
    ]);
    expect(styles[1].textContent).toContain(".span-7 { grid-column: span 7; }");
    // The page's CSP still leads its head.
    expect(doc.head.firstElementChild?.getAttribute("http-equiv")).toBe("Content-Security-Policy");
  });

  it("halves a narrow width under 1000px, as the house sets its own, and keeps to twelve", () => {
    const css = gridCss([2, 7, 10, 14]);
    expect(css).toContain(".span-14 { grid-column: span 12; }");
    const narrow = css.slice(css.indexOf("@media"));
    expect(narrow).toContain(".span-2 { grid-column: span 6; }");
    expect(narrow).toContain(".span-7 { grid-column: span 6; }");
    expect(narrow).toContain(".span-10 { grid-column: span 12; }");
  });

  it("adds nothing to a page the house sheet already sets, which then goes out as it is", () => {
    const html = publishedCopy(paper(8, 4), []).html;
    expect(html).not.toContain("data-paper-grid");
    expect(publishedCopy(html, []).html).toBe(html);
  });

  it("goes out with a paper printed before it, even with nothing kept private", () => {
    const out = publishedCopy(paper(7, 5), []);
    expect(out.removed).toEqual([]);
    expect(out.html).toContain("data-paper-grid");
    expect(serialize(parsePage(out.html))).toContain(".span-7 { grid-column: span 7; }");
  });
});
