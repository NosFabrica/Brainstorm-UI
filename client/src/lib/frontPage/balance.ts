/**
 * A section's columns, set so none is left standing half empty. A writer gives every story in
 * a row the same width, so one of twenty words beside one of a hundred leaves a hole as tall as
 * the difference. Here the row is set again from how much each story holds: a long one across
 * more of the page, two short ones in one column, a picture in a column of its own beside the
 * words. No word is changed, no story is cut, and stories keep their order; only on the back
 * page, whose columns are read in any order, may two that weren't neighbours share one.
 *
 * Heights are reckoned, not measured: this runs where nothing is drawn (./layout.ts calls it
 * as a paper is printed), so a row is only touched when it is plainly uneven.
 */
import type { Corpus } from "./corpus";
import { HEADED, HEADINGS as HEADS, plain, sectionsOf } from "./ownSections";
import { PERSONAL_ATTR, PERSONAL_SECTIONS } from "./readerSettings";

/** The page's width inside its margins on a laptop, and what a column gives up to its gutters. */
const PAGE = 1196;
const GUTTER = 36;
/** A letter of the body, about, and a line of it. */
const LETTER = 7;
const LINE = 23;
/** The tallest a picture stands in a column (./layout.css), and one whose shape isn't known. */
const TALLEST = 336;
const UNKNOWN = 290;
const LEAD_TALLEST = 480;

/** A row this empty is set again, when another setting is emptier by at least `WORTH`. */
const UNEVEN = 0.07;
const WORTH = 0.03;

const HEADINGS = "h2, h3, h4, .sub-head, .small-head, .main-head";
/** What stands over a story's words, across all of its columns. */
const OVER = `.kicker, .box-head, .dek, .byline, ${HEADINGS}`;
const WORDS = "p, blockquote, ul, ol";

/** The widths a row's columns may take, in twelfths. A story across eight runs in two columns. */
const WIDTHS: Record<number, number[][]> = {
  2: [
    [6, 6],
    [7, 5],
    [5, 7],
    [8, 4],
    [4, 8],
  ],
  3: [
    [4, 4, 4],
    [5, 4, 3],
    [5, 3, 4],
    [4, 5, 3],
    [3, 5, 4],
    [4, 3, 5],
    [3, 4, 5],
  ],
  4: [[3, 3, 3, 3]],
};
const RUNS = 8;

const textOf = (el: Element) => (el.textContent ?? "").replace(/\s+/g, " ").trim().length;

type Shape = (figure: Element) => number | null;

/** About how tall `el` stands, `width` pixels across. */
function heightOf(el: Element, width: number, shape: Shape): number {
  const lines = (letter: number) => Math.max(1, Math.ceil((textOf(el) * letter) / width));
  if (el.matches("figure")) {
    const ratio = shape(el);
    const caption = el.querySelector("figcaption") ? 40 : 0;
    if (el.matches(".lead-art")) return Math.min(LEAD_TALLEST, width / (ratio ?? 1.6)) + caption;
    return (ratio ? Math.min(TALLEST, width / ratio) : UNKNOWN) + caption;
  }
  if (el.matches(".kicker")) return 26;
  if (el.matches(".box-head")) return 34;
  if (el.matches("tr")) return 36;
  if (el.matches(".small-head")) return lines(7.4) * 18 + 9;
  if (el.matches(".lead-head")) return lines(21) * 44 + 10;
  if (el.matches(HEADINGS)) return lines(10.5) * 24 + 8;
  if (el.matches(".wire-item")) return lines(6.8) * 20 + 22;
  if (el.matches(".note, .byline")) return lines(6.6) * 20 + 9;
  if (el.matches("p, li, blockquote")) return lines(LETTER) * LINE + 9;
  if (el.matches(NESTED)) {
    const across = el.childElementCount || 1;
    return Math.max(0, ...Array.from(el.children, (child) => heightOf(child, width / across - GUTTER / 2, shape)));
  }
  const inside = Array.from(el.children).reduce((sum, child) => sum + heightOf(child, width, shape), 0);
  return inside + (el.matches(".box") ? 34 : 0);
}

/** The part of `col` whose words can run in two columns: only heads, then words. Null when it holds more. */
function running(col: Element): Element | null {
  const parts = Array.from(col.children);
  const rest = parts.filter((el) => !el.matches(OVER));
  if (rest.length === 1 && rest[0].matches(".story")) return running(rest[0]);
  const first = parts.findIndex((el) => !el.matches(OVER));
  if (first < 0 || !parts.slice(first).every((el) => el.matches(WORDS) && !el.matches(OVER))) return null;
  return col;
}

interface Setting {
  /** Which of the row's stories each column holds. */
  columns: number[][];
  widths: number[];
  cost: number;
}

/** Every way to set `n` stories in `k` columns; next to each other only, unless `anyOrder`. */
function groupings(n: number, k: number, anyOrder: boolean): number[][][] {
  const found: number[][][] = [];
  const place = (i: number, columns: number[][]) => {
    if (i === n) {
      if (columns.length === k) found.push(columns.map((c) => [...c]));
      return;
    }
    columns.forEach((column, at) => {
      if (!anyOrder && at !== columns.length - 1) return;
      place(
        i + 1,
        columns.map((c) => (c === column ? [...c, i] : c)),
      );
    });
    if (columns.length < k) place(i + 1, [...columns, [i]]);
  };
  place(0, []);
  return found;
}

/** How much of a row is empty, with columns this tall and this wide. */
function emptiness(heights: number[], widths: number[]): number {
  const tallest = Math.max(...heights);
  const all = widths.reduce((sum, w) => sum + w, 0);
  return heights.reduce((sum, h, i) => sum + (tallest - h) * widths[i], 0) / (tallest * all);
}

const px = (twelfths: number) => (PAGE * twelfths) / 12 - GUTTER;

function columnHeight(stories: Element[], width: number, shape: Shape): number {
  const runs = width >= RUNS && stories.length === 1 ? running(stories[0]) : null;
  if (runs) {
    const over = Array.from(stories[0].querySelectorAll(OVER)).reduce((s, el) => s + heightOf(el, px(width), shape), 0);
    return over + (heightOf(stories[0], px(width / 2), shape) - over) / 2;
  }
  return stories.reduce((sum, el) => sum + heightOf(el, px(width), shape), 0) + (stories.length - 1) * 26;
}

function best(stories: Element[], anyOrder: boolean, shape: Shape, apart = false): Setting | null {
  let found: Setting | null = null;
  for (const k of [4, 3, 2]) {
    if (k > stories.length || (apart && k !== stories.length)) continue;
    for (const columns of groupings(stories.length, k, anyOrder)) {
      for (const widths of WIDTHS[k]) {
        const held = columns.map((c) => c.map((i) => stories[i]));
        // A picture out of its story's column stands alone: over another story it would seem to be that one's.
        if (held.some((c) => c.length > 1 && c.some((el) => el.matches(".art")))) continue;
        // Words eight twelfths across are too long a line to follow: that width is for two columns of them.
        if (held.some((c, i) => widths[i] >= RUNS && (c.length > 1 || !running(c[0])))) continue;
        const heights = held.map((c, i) => columnHeight(c, widths[i], shape));
        const plain = widths.every((w) => w === widths[0]);
        const cost = emptiness(heights, widths) + (plain ? 0 : 0.02) + (k === stories.length ? 0 : 0.01);
        if (!found || cost < found.cost) found = { columns, widths, cost };
      }
    }
  }
  return found;
}

const NESTED = ".cols2, .cols3, .cols4, .cols5";

/** What a column may hold under its first story, and hand to another. */
const PIECE = ".story, .box";
/** The stories under the one at the head of `col`: what it may hand on. */
function underHead(col: Element): Element[] {
  const pieces = Array.from(col.children);
  const second = pieces.findIndex((piece, at) => at > 0 && piece.matches(PIECE) && pieces[at - 1].matches(PIECE));
  return second < 0 ? [] : pieces.slice(second);
}
/** No more ways to share stories out than this are tried. */
const MOST_SHARED = 6;

/**
 * Hands short stories from a full column to an emptier one. Each column keeps the story at its
 * head, which is what a reader's eye lands on; those under it may stand under another.
 */
function shareOut(row: Element, widths: number[], shape: Shape): void {
  const cols = Array.from(row.children).map((el, i) => {
    const under = underHead(el);
    const over = Array.from(el.children).filter((piece) => !under.includes(piece));
    return { el, under, head: over.reduce((sum, piece) => sum + heightOf(piece, px(widths[i]), shape), 0) };
  });
  const loose = cols.flatMap(({ under }, from) => under.map((el) => ({ el, from })));
  if (loose.length === 0 || loose.length > MOST_SHARED || !loose.every(({ el }) => el.matches(PIECE))) return;
  const tall = loose.map(({ el }) => cols.map((_, i) => heightOf(el, px(widths[i]), shape) + 37));

  const stay = loose.map(({ from }) => from);
  const costOf = (to: number[]) =>
    emptiness(
      cols.map(({ head }, i) => to.reduce((sum, at, n) => (at === i ? sum + tall[n][i] : sum), head)),
      widths,
    ) +
    to.filter((at, n) => at !== stay[n]).length * 0.01;
  let found = { to: stay, cost: costOf(stay) };
  if (found.cost <= UNEVEN) return;
  for (let n = 0; n < cols.length ** loose.length; n++) {
    const to = loose.map((_, i) => Math.floor(n / cols.length ** i) % cols.length);
    const cost = costOf(to);
    if (cost < found.cost - WORTH) found = { to, cost };
  }
  if (found.to !== stay) found.to.forEach((at, n) => cols[at].el.append(loose[n].el));
}

/**
 * Whether part of `row` is a section of the reader's own, which may be kept out of the
 * published copy. It is known by the element it was set in, so each story in such a row
 * keeps to its own column: only the widths may change.
 */
const holdsOwn = (row: Element) => row.querySelector(`[${PERSONAL_ATTR}]`) !== null || isOwn(row);
const isOwn = (el: Element) =>
  sectionsOf(el).length > 0 ||
  Array.from(el.querySelectorAll(HEADS)).some((h) => PERSONAL_SECTIONS.some((s) => HEADED[s].test(plain(h))));

/** Sets one row again, when it is uneven and can be set better. */
function balanceRow(row: Element, anyOrder: boolean, shape: Shape): void {
  const cols = Array.from(row.children);
  const cells = cols.every((el) => el.matches(".cell"));
  // Set already, as one story across the page (`shareLead`).
  if (row.matches(".lead-more.set-8-4")) return;
  if (cols.length < 2 || cols.length > 5 || !(cells || cols.every((el) => el.matches(".col")))) return;
  const apart = holdsOwn(row);
  const spans = cols.map((el) => (cells ? 12 / cols.length : Number(/\bspan-(\d+)\b/.exec(el.className)?.[1] ?? 0)));
  if (spans.reduce((sum, w) => sum + w, 0) !== 12) return;
  if (!cells && !apart) shareOut(row, spans, shape);
  // A story the writer set in columns of its own needs the width it was given.
  if (row.querySelector(NESTED)) return;
  const now = emptiness(
    cols.map((el, i) => heightOf(el, px(spans[i]), shape)),
    spans,
  );
  if (now <= UNEVEN) return;

  let stories = cols;
  let setting = best(cols, anyOrder, shape, apart);
  // A picture under a story's words, in a column of its own beside them.
  const holder = cols.find((el) => el.querySelector("figure") && el.querySelector(WORDS));
  const figure = holder?.querySelector("figure");
  if (holder && figure && cols.length < 4 && !apart) {
    const own = row.ownerDocument.createElement("div");
    own.className = cells ? "cell art" : "col art";
    const place = row.ownerDocument.createComment("");
    figure.replaceWith(place);
    own.append(figure);
    // Beside its own story, or at the end of the row with the stories together.
    const orders = [cols.flatMap((el) => (el === holder ? [el, own] : [el])), [...cols, own]];
    let moved = false;
    for (const order of orders) {
      const other = best(order, false, shape);
      if (!other || (setting && other.cost >= setting.cost)) continue;
      moved = true;
      stories = order;
      setting = other;
    }
    if (moved) place.remove();
    else place.replaceWith(figure);
  }
  if (!setting || setting.cost > now - WORTH) return;

  const { columns, widths } = setting;
  const set = columns.map((held, at) => {
    const [first, ...rest] = held.map((i) => stories[i]);
    for (const story of rest) {
      story.firstElementChild?.classList.add("stacked");
      first.append(...Array.from(story.childNodes));
    }
    if (widths[at] >= RUNS) running(first)?.classList.add("run");
    if (!cells) {
      first.className = first.className.replace(/\s*\bspan-\d+\b/, "");
      first.classList.add(`span-${12 / widths.length}`);
    }
    return first;
  });
  row.replaceChildren(...set);
  if (cells) row.className = row.className.replace(/\bcols\d\b/, `cols${set.length}`);
  row.classList.add(`set-${widths.join("-")}`);
}

/** The list a section is, when a heading and one box are all of it; else null. */
function listOf(band: Element | null): Element | null {
  const parts = band?.matches(".band") ? Array.from(band.children).filter((el) => !el.matches(".band-head")) : [];
  return parts.length === 1 && parts[0].matches(".box") ? parts[0] : null;
}

/** How far apart two lists may end and still stand side by side. */
const ALIKE = 0.8;

/** Sets two lists on the back page side by side, where they follow each other and are as long as each other. */
function pairLists(doc: Document, isBack: (band: Element) => boolean, shape: Shape): void {
  for (const band of Array.from(doc.querySelectorAll(".band"))) {
    const next = band.nextElementSibling;
    const [one, two] = [listOf(band), listOf(next)];
    if (!next || !one || !two || band.closest(".pair") || !isBack(band) || !isBack(next)) continue;
    const [a, b] = [one, two].map((box) => heightOf(box, px(6) - 28, shape));
    if (Math.min(a, b) / Math.max(a, b) < ALIKE) continue;
    const pair = doc.createElement("div");
    pair.className = "pair";
    band.before(pair);
    pair.append(band, next);
  }
}

/** How much taller than the lead what stands beside it may be before stories are moved: the reckoning is no closer. */
const OUTGROWN = 1.2;
/** The most stories set in the row under the lead: its columns are no narrower than a quarter page. */
const MOST_UNDER = 4;

/**
 * Sets the lead's fold again when what stands beside the lead runs on well below it. What comes
 * out nearest the lead's height stays there, its first story always; the rest go in a row of
 * their own across the page, under both. A story of the reader's own stays, for it may be kept
 * out of the published copy (./personal) and would leave its hole in that row.
 */
function shareLead(lead: Element, shape: Shape): void {
  const [main, rail, more] = Array.from(lead.children);
  if (more || !main?.matches(".span-8") || !rail?.matches(".span-4")) return;
  const height = columnHeight(Array.from(main.children), 8, shape);
  const under = underHead(rail).slice(0, 8);
  const tall = new Map(Array.from(rail.children, (el) => [el, heightOf(el, px(4), shape) + 37]));
  const all = Array.from(tall.values()).reduce((sum, h) => sum + h, 0);
  if (all <= height * OUTGROWN) return;
  const loose = under.filter((el) => el.matches(PIECE) && !isOwn(el));

  let found = { moved: [] as Element[], cost: (all - height) / all };
  for (let n = 1; n < 2 ** loose.length; n++) {
    const moved = loose.filter((_, i) => n & (1 << i));
    if (moved.length > MOST_UNDER) continue;
    const left = moved.reduce((sum, el) => sum - tall.get(el)!, all);
    const cost = Math.abs(left - height) / Math.max(left, height) + moved.length * 0.01;
    if (cost < found.cost - WORTH) found = { moved, cost };
  }
  if (found.moved.length === 0) return;

  const doc = lead.ownerDocument;
  const cellOf = (el: Element, className: string) => {
    const cell = doc.createElement("div");
    cell.className = className;
    cell.append(el);
    return cell;
  };
  const row = doc.createElement("div");
  row.className = "lead-more";
  const cells = found.moved.map((el) => cellOf(el, "cell"));
  if (cells.length === 1) {
    // One story across the page, headed for its width: its words in columns, and its picture beside them, uncropped.
    const [story] = found.moved;
    if (story.matches(".story")) cells[0].replaceChildren(...Array.from(story.childNodes));
    cells[0].querySelector(".sub-head, .small-head")?.classList.replace("small-head", "sub-head");
    cells[0].querySelector(".sub-head")?.classList.replace("sub-head", "main-head");
    const figure = cells[0].querySelector(WORDS) && cells[0].querySelector("figure");
    cells[0].classList.add("run");
    if (figure) {
      figure.removeAttribute("class");
      cells.push(cellOf(figure, "cell art"));
      row.classList.add("set-8-4");
    }
  }
  if (cells.length > 1) row.classList.add(`cols${cells.length}`);
  row.append(...cells);
  lead.after(row);
}

/** What a look with its stories in frames, in larger type, leaves of a column's width. */
const framed = (width: number) => (width - 28) / 1.08;

/**
 * Marks the lead's fold when what stands beside the lead would outgrow it in a look with
 * narrower, roomier columns. Such a look (./looks) then gives that side more of the page.
 */
function markLongRail(lead: Element, shape: Shape): void {
  const [main, rail, more] = Array.from(lead.children);
  if (more || !main?.matches(".span-8") || !rail?.matches(".span-4")) return;
  if (heightOf(rail, framed(px(4)), shape) > heightOf(main, framed(px(8)), shape)) lead.classList.add("long-rail");
}

/** Settles what stands beside the lead: how much of it, and how wide. */
export function setBesideLead(lead: Element, corpus?: Corpus): void {
  const shape = shapesIn(corpus);
  shareLead(lead, shape);
  lead.classList.remove("long-rail");
  markLongRail(lead, shape);
}

/** A picture's width over its height: as the paper's `corpus` has it, or as the page says. */
function shapesIn(corpus?: Corpus): Shape {
  return (figure) => {
    const img = figure.querySelector("img");
    const art = corpus?.art.find((a) => a.url === img?.getAttribute("src"));
    const width = art?.width ?? Number(img?.getAttribute("width"));
    const height = art?.height ?? Number(img?.getAttribute("height"));
    return width && height ? width / height : null;
  };
}

/**
 * Balances every section's rows under the lead's own fold. `isBack` says which sections are the
 * back page's; the `corpus` a paper was printed from knows its pictures' shapes.
 */
export function setColumns(doc: Document, lead: Element, isBack: (band: Element) => boolean, corpus?: Corpus): void {
  setBesideLead(lead, corpus);
  const shape = shapesIn(corpus);
  for (const row of doc.querySelectorAll(".cols2, .cols3, .cols4, .cols5, .fold")) {
    if (row === lead || row.matches(".agate") || row.closest(".box, .col, .cell")) continue;
    const band = row.closest(".band");
    balanceRow(row, band !== null && isBack(band), shape);
  }
  pairLists(doc, isBack, shape);
}
