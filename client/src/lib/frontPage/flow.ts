/**
 * A front page that lost what stood beside its lead. Taking a private section out of the
 * published copy (./personal) can leave the lead in its eight columns with nothing next to
 * it, for as long as the lead is. Such a page is set again: the lead across the page in
 * newspaper columns, and whatever is left of the other column after it.
 *
 * The rule goes out with the copy, not in house.css: that sheet is the writer's prompt, and
 * a paper printed before this carries its own copy of it. Set before any look, so a look can
 * still say otherwise.
 */
/** What heads a story: set across the page, above its columns. */
export const HEADS = ".kicker, .lead-head, .main-head, .dek, .byline";

const FLOW_CSS = `
.fold.flowed > .col { grid-column: 1 / -1; columns: 3; column-gap: 32px; }
.fold.flowed > .col > .story { display: block; }
.fold.flowed > .col > .story > * + * { margin-top: 10px; }
.fold.flowed > .col > .story:first-child > :is(${HEADS}) { column-span: all; }
.fold.flowed > .col > .story:first-child > :is(${HEADS}):not(:has(+ :is(${HEADS}))) { margin-bottom: 14px; }
.fold.flowed > .col > .story:first-child > :is(${HEADS}) + :not(${HEADS}) { margin-top: 0; }
.fold.flowed > .col > * + * { margin-top: 18px; }
.fold.flowed :is(.box, figure, blockquote, table) { break-inside: avoid; }
@media (max-width: 1000px) { .fold.flowed > .col { columns: 2; } }
@media (max-width: 720px) { .fold.flowed > .col { columns: auto; } }
`;

const FLOW_ATTR = "data-paper-flow";

/** How many of the page's twelve columns `col` is set across. */
const span = (col: Element) => Number(/\bspan-(\d+)\b/.exec(col.className)?.[1] ?? 12);

/** About how tall `col` stands, for comparing two: its words and pictures over its width. */
function height(col: Element): number {
  const words = (col.textContent ?? "").replace(/\s+/g, " ").trim().length;
  return words / span(col) + col.querySelectorAll("figure").length * 30 * span(col);
}

/**
 * Sets `fold`, which something was just taken out of, across the page when its lead is left
 * with nothing beside it, or with less than half its own height. Every word stays.
 */
export function flowFold(fold: Element): void {
  const cols = Array.from(fold.children);
  const [main, rail] = cols;
  if (!main || cols.length > 2 || !cols.every((c) => c.matches(".col")) || span(main) < 6) return;
  if (span(main) === 12 || (rail && height(rail) >= height(main) / 2)) return;

  if (rail) {
    main.append(...Array.from(rail.childNodes));
    rail.remove();
  }
  // A picture above the headline would be set alone in the first column: it goes under it.
  const lead = main.querySelector(":scope > .story:first-child");
  const last = lead && Array.from(lead.querySelectorAll(`:scope > :is(${HEADS})`)).pop();
  if (lead && last) {
    const above = Array.from(lead.querySelectorAll(":scope > figure")).filter(
      (f) => f.compareDocumentPosition(last) & Node.DOCUMENT_POSITION_FOLLOWING,
    );
    last.after(...above);
  }
  fold.classList.add("flowed");

  const doc = fold.ownerDocument;
  if (doc.head.querySelector(`style[${FLOW_ATTR}]`)) return;
  const style = doc.createElement("style");
  style.setAttribute(FLOW_ATTR, "");
  style.textContent = FLOW_CSS;
  doc.head.append(style);
}
