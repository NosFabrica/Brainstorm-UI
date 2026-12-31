/**
 * The front page's layout, settled by the app after the writer is done. The brief leaves the
 * page's arrangement to whoever writes it, and a page can pass every check with its lead on
 * the second screen. So the arrangement that every paper shares is set here, whoever wrote it:
 * the lead first, then the news, then the reader's own sections, then the back page.
 *
 * Set when a paper is printed, read and published, so a paper printed before this is set
 * right too. Not in house.css: that sheet is the writer's prompt, the same bytes as
 * Amethyst's. No word of a story is changed.
 */
import { setBesideLead, setColumns } from "./balance";
import type { Corpus } from "./corpus";
import { HEADS, flowFold } from "./flow";
import { HEADED, HEADINGS, plain, sectionsOf, takeOut } from "./ownSections";
import { PERSONAL_SECTIONS } from "./readerSettings";
import layoutCss from "./layout.css?raw";
import { anyCitedEvent } from "./validate";
import { trimForecast } from "./weather";

const LAYOUT_ATTR = "data-paper-layout";
/** The mark's value: a paper carrying another was set before what stands beside a lead was. */
const LAYOUT_VERSION = "2";

/** What heads the page, and stays there. */
const TOP = ".folio, .masthead, .dateline, .forecast, nav";

/** The standing columns that close a paper, by how the brief names them. */
const BACK_PAGE = /^(the |your )?(classifieds?|kitchen|instrument|lens|conditions|on air|coming up|events(?=\s*$))\b/i;

/** The brief's line at the foot of the page. */
const FOOT = /\bmade from the reading coded\b/i;

/** What `el` is headed, in its heading's own words; null when it has no heading of its own. */
function headOf(el: Element): string | null {
  const own = Array.from(el.children).filter((child) => child.matches(HEADINGS))[0];
  // A band's head may carry a note beside its heading, with nothing between the two.
  const heading = own?.querySelector("h1, h2, h3, h4, h5, h6") ?? own;
  return heading ? plain(heading) : null;
}

/** Whether `el` is a section that is the reader's own: marked, or headed as one. */
function isReadersOwn(el: Element): boolean {
  if (sectionsOf(el).some((s) => s !== "weather")) return true;
  const head = headOf(el);
  return head !== null && PERSONAL_SECTIONS.some((s) => s !== "weather" && HEADED[s].test(head));
}

/** The front page's own fold: the one that carries the lead's headline, else the first. */
function leadFold(doc: Document): Element | null {
  return doc.querySelector(".lead-head")?.closest(".fold") ?? doc.querySelector(".fold");
}

/**
 * What the page's parts stand in: where the nameplate is. Some writers set every fold in a
 * section of its own, with a label over it, so the fold's own parent isn't always it.
 */
function pageOf(lead: Element): Element {
  for (let el = lead.parentElement; el; el = el.parentElement) {
    if (el.querySelector(":scope > .masthead, :scope > .folio")) return el;
  }
  return lead.parentElement!;
}

const enum Place {
  Top,
  Lead,
  News,
  Own,
  Back,
  Foot,
}

function placeOf(el: Element, lead: Element): Place {
  if (el.contains(lead)) return Place.Lead;
  if (el.matches(TOP)) return Place.Top;
  if (el.matches(".own-boxes")) return Place.Own;
  if (el.matches(".band, .box, section:not(.fold), aside") && isReadersOwn(el)) return Place.Own;
  const head = headOf(el);
  if (BACK_PAGE.test(head ?? plain(el))) return Place.Back;
  if (el.matches(".agate") || (head === null && el.querySelector(":scope > .agate"))) return Place.Back;
  if (el.matches("footer, .note") || FOOT.test(plain(el))) return Place.Foot;
  return Place.News;
}

/** Runs the page's parts in the order of `Place`, each part's own order kept. */
function setOrder(lead: Element): void {
  const page = pageOf(lead);
  const parts = Array.from(page.children).map((el) => ({ el, place: placeOf(el, lead) }));
  const sorted = [...parts].sort((a, b) => a.place - b.place);
  if (sorted.every((part, i) => part === parts[i])) return;
  sorted.forEach(({ el }) => page.append(el));
}

/**
 * Takes the reader's boxes (their teams, their outlets) out of the columns they were set in,
 * and gathers them in one band. It goes where their topics do: `setOrder` places it.
 */
function gatherBoxes(lead: Element): void {
  const page = pageOf(lead);
  // In a fold only: a box in a band of its own stands where the band does.
  const boxes = Array.from(page.querySelectorAll(".fold .box")).filter(isReadersOwn);
  if (boxes.length === 0) return;
  const band = page.ownerDocument.createElement("section");
  band.className = "band own-boxes";
  boxes.forEach((box) => {
    takeOut(box);
    band.append(box);
  });
  // Ahead of the reader's topics, and of everything when there are none: only the order counts.
  page.querySelector(":scope > .masthead, :scope > .folio")?.after(band);
  if (!band.isConnected) page.prepend(band);
}

/**
 * The lead's headline in the lead's size. The house has two for the top of a page, and some
 * writers give the lead the smaller one: it is the first of them in the front page's fold.
 */
function setLeadHead(lead: Element): void {
  if (!lead.querySelector(".lead-head")) lead.querySelector(".main-head")?.classList.replace("main-head", "lead-head");
}

/** A short word with a hyphen in it: "Wi-Fi", "e-cash". A long one may be needed to fill a line. */
const HYPHENATED = /(?<![\p{L}\p{N}-])(?=[\p{L}\p{N}-]{3,8}(?![\p{L}\p{N}-]))([\p{L}\p{N}]+(?:-[\p{L}\p{N}]+)+)/u;

/** Keeps a headline's short hyphenated words on one line each: a browser breaks a line at any hyphen. */
function setHeadWords(doc: Document): void {
  for (const head of doc.querySelectorAll("h1, h2, h3, h4, .lead-head, .main-head, .sub-head, .small-head")) {
    const texts = doc.createTreeWalker(head, NodeFilter.SHOW_TEXT);
    const found: Text[] = [];
    while (texts.nextNode())
      if (HYPHENATED.test(texts.currentNode.nodeValue ?? "")) found.push(texts.currentNode as Text);
    for (const text of found) {
      const parts = text.data.split(HYPHENATED).map((part, i) => {
        if (i % 2 === 0) return part;
        const word = doc.createElement("span");
        word.className = "whole";
        word.textContent = part;
        return word;
      });
      text.replaceWith(...parts);
    }
  }
}

/**
 * The lead story first in its column, and as one piece: its heads, then its picture, then its
 * words. A box or another story over the headline goes under the whole of it. A picture set
 * above the headline pushes it down the screen, and one from a post the lead never cites is
 * another story's: that one is left out. Whether it cites it is known only with the `corpus`
 * the paper was made from, so a paper read back keeps the picture it was printed with.
 */
function setLeadStory(lead: Element, corpus?: Corpus): void {
  const headline = lead.querySelector(".lead-head");
  const col = headline?.closest(".col");
  if (!headline || !col) return;

  const over = Array.from(col.querySelectorAll(":scope > :is(.box, .story), :scope > .story > .box")).filter(
    (el) => !el.contains(headline) && el.compareDocumentPosition(headline) & Node.DOCUMENT_POSITION_FOLLOWING,
  );
  // One inside a story that goes under goes with it.
  const under = over.filter((el) => !over.some((other) => other !== el && other.contains(el)));
  under.forEach((el) => el.remove());

  // The heads loose in the column, as some writers set them, are one story with what follows.
  let story = headline.closest(".story");
  if (!story || !col.contains(story)) {
    const made = lead.ownerDocument.createElement("div");
    made.className = "story";
    const loose = Array.from(col.children);
    const body = loose.findIndex((el) => el.matches(".story, .box"));
    col.prepend(made);
    made.append(...(body < 0 ? loose : loose.slice(0, body)));
    const first = made.nextElementSibling;
    if (first?.matches(".story")) {
      made.append(...Array.from(first.childNodes));
      first.remove();
    }
    story = made;
  }
  story.after(...under);
  const above: Element[] = [];
  for (let el = story.previousElementSibling; el?.matches("figure"); el = el.previousElementSibling) above.unshift(el);
  story.prepend(...above);

  let last: Element = headline;
  while (last.nextElementSibling?.matches(HEADS)) last = last.nextElementSibling;
  const early = Array.from(story.querySelectorAll(":scope > figure")).filter(
    (figure) => figure.compareDocumentPosition(last) & Node.DOCUMENT_POSITION_FOLLOWING,
  );
  last.after(...early);

  const next = last.nextElementSibling;
  const picture = story.querySelector("figure.lead-art") ?? (next?.matches("figure") ? next : null);
  if (!picture) return;
  if (corpus && !cites(story, picture, corpus)) picture.remove();
  // Whatever crop it was given: the lead's picture is shown whole (./layout.css).
  else picture.className = "lead-art";
}

/** Whether `story` cites the post `picture` came with; true when its post isn't known. */
function cites(story: Element, picture: Element, corpus: Corpus): boolean {
  const src = picture.querySelector("img")?.getAttribute("src");
  const art = corpus.art.find((a) => a.url === src);
  if (!art) return true;
  return Array.from(story.querySelectorAll("a[href]")).some(
    (a) => !picture.contains(a) && anyCitedEvent(a.getAttribute("href") ?? "", corpus)?.id === art.eventId,
  );
}

/**
 * The two lines of standing detail around the nameplate as one, above it: the number and
 * whose ranking it is, the date in the middle still, the window and the size of the day.
 * Only when both are the three slots the brief asks for; anything else stays as written.
 */
function setFolio(doc: Document): void {
  const folio = doc.querySelector(".folio");
  const dateline = doc.querySelector(".dateline");
  if (folio?.childElementCount !== 3 || dateline?.childElementCount !== 3) return;
  const [ranked, size, voices] = Array.from(dateline.children, plain);
  const [left, , right] = Array.from(folio.children);
  left.append(` \u00b7 ${ranked}`);
  right.append(` \u00b7 ${size} \u00b7 ${voices}`);
  dateline.remove();
}

/**
 * Sets `doc` in the paper's layout, once; one set by an earlier version is brought up to this
 * one. The `corpus` it was printed from, where there is one. Whether `doc` changed.
 */
export function setLayout(doc: Document, corpus?: Corpus): boolean {
  const earlier = doc.head.querySelector(`style[${LAYOUT_ATTR}]`);
  if (earlier?.getAttribute(LAYOUT_ATTR) === LAYOUT_VERSION) return false;
  const lead = leadFold(doc);
  if (earlier) {
    if (lead) setBesideLead(lead, corpus);
    earlier.setAttribute(LAYOUT_ATTR, LAYOUT_VERSION);
    earlier.textContent = layoutCss;
    return true;
  }
  if (!lead) return false;
  setFolio(doc);
  trimForecast(doc);
  gatherBoxes(lead);
  setOrder(lead);
  setLeadHead(lead);
  setLeadStory(lead, corpus);
  flowFold(lead);
  setColumns(doc, lead, (band) => placeOf(band, lead) === Place.Back, corpus);
  setHeadWords(doc);
  const style = doc.createElement("style");
  style.setAttribute(LAYOUT_ATTR, LAYOUT_VERSION);
  style.textContent = layoutCss;
  doc.head.append(style);
  return true;
}
