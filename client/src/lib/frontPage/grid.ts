/**
 * A column set across a width the house stylesheet has no rule for. The sheet's grid is twelve
 * columns, and it sets `.span-3` to `.span-6`, `.span-8` and `.span-12` only: a writer that
 * pairs a `.span-7` with a `.span-5` gets a lead one twelfth of the page wide, its words one or
 * two to a line beside an empty half page. Nothing on the page is wrong but the missing rule,
 * so the rule is put in, beside the house stylesheet: before the writer's own restyle and any
 * look, so either can still say otherwise.
 *
 * Not in house.css: that sheet is the writer's prompt, the same bytes as Amethyst's, and a
 * paper printed before this carries its own copy of it. Set when a paper is printed, read and
 * published, so a paper printed before this is set right too.
 */
import { HOUSE_CSS } from "./plan";

/** The widths the house stylesheet sets. */
const HOUSE_SPANS = new Set(Array.from(HOUSE_CSS.matchAll(/^\.span-(\d+) \{/gm), (m) => Number(m[1])));

const SPAN_CLASS = /^span-(\d+)$/;

const GRID_ATTR = "data-paper-grid";

/** The grid's width under 1000px, where the house sets its narrow spans across half the page. */
const narrowed = (n: number) => (n <= 7 ? 6 : 12);

/** The widths `doc` sets a column across that the house stylesheet has no rule for. */
export function unsetSpans(doc: Document): number[] {
  const found = new Set<number>();
  for (const el of Array.from(doc.querySelectorAll("[class*='span-']"))) {
    for (const name of Array.from(el.classList)) {
      const n = Number(SPAN_CLASS.exec(name)?.[1] ?? NaN);
      if (n > 0 && !HOUSE_SPANS.has(n)) found.add(n);
    }
  }
  return Array.from(found).sort((a, b) => a - b);
}

/** The rules for `spans`: each across its own width, at most the page's twelve. */
export function gridCss(spans: readonly number[]): string {
  const wide = spans.map((n) => `.span-${n} { grid-column: span ${Math.min(n, 12)}; }`);
  const narrow = spans.map((n) => `  .span-${n} { grid-column: span ${narrowed(n)}; }`);
  return `\n${wide.join("\n")}\n@media (max-width: 1000px) {\n${narrow.join("\n")}\n}\n`;
}

/**
 * Puts in the rule for every width `doc` uses that the house stylesheet lacks, once. Whether
 * `doc` changed.
 */
export function setGrid(doc: Document): boolean {
  if (doc.head.querySelector(`style[${GRID_ATTR}]`)) return false;
  const spans = unsetSpans(doc);
  if (spans.length === 0) return false;
  const style = doc.createElement("style");
  style.setAttribute(GRID_ATTR, "");
  style.textContent = gridCss(spans);
  // After the house sheet, or else before the page's first style; never ahead of its CSP,
  // which leads the head.
  const house = doc.head.querySelector("style#house");
  const first = doc.head.querySelector("style");
  if (house) house.after(style);
  else if (first) first.before(style);
  else doc.head.append(style);
  return true;
}

/** Whether `html` might set a column across a width at all: the cheap test before a parse. */
export const mightSpan = (html: string) => /\bspan-\d/.test(html);
