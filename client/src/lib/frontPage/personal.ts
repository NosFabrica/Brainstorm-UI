/**
 * The parts of a paper that are about its reader: their weather (and so where they are),
 * their teams, their topics and the outlets they follow (and so what they read). A reader
 * may keep any of them out of the copy they publish
 * (./readerSettings `privateSections`): the paper they read here is the whole one, and the
 * one on their public Observer is that paper with those parts taken out.
 *
 * A part is known by its mark, `data-personal`, naming the sections it belongs to. The
 * writer is asked to mark each section's outermost element (./writer), and the print marks
 * any passage outside one that cites a post found only for the reader's topics, teams or outlets
 * (`markPersonal`), so the mark doesn't rest on a model remembering it. A paper printed
 * before there were marks is read by its headings, as the writer was asked to head them.
 *
 * Brainstorm's own: a paper printed by Amethyst or by the Assistant carries no such parts.
 */
import { INTERESTS_DESK, type Corpus } from "./corpus";
import { flowFold } from "./flow";
import { mightSpan, setGrid } from "./grid";
import type { InterestKind } from "./interests";
import { PERSONAL_ATTR, PERSONAL_SECTIONS, type PersonalSection } from "./readerSettings";

export { PERSONAL_ATTR };
import { anyCitedEvent, parsePage, serialize } from "./validate";

export { PERSONAL_SECTIONS, type PersonalSection };

const isSection = (word: string): word is PersonalSection => (PERSONAL_SECTIONS as readonly string[]).includes(word);

/** The sections an element is marked as part of. */
function sectionsOf(el: Element): PersonalSection[] {
  return (el.getAttribute(PERSONAL_ATTR) ?? "").toLowerCase().split(/\s+/).filter(isSection);
}

/** How the writer was asked to head each section, for a paper that carries no marks. */
const HEADED: Record<PersonalSection, RegExp> = {
  weather: /^(your )?weather\b/i,
  teams: /^your teams\b/i,
  topics: /^your topics\b/i,
  outlets: /^your outlets\b/i,
};

/** A heading, or a line set as one: where a section says what it is. */
const HEADINGS = "h1, h2, h3, h4, h5, h6, .box-head, .band-head, .kicker";
/** What a section is set in: the element that goes when its heading names it. */
const CONTAINERS = ".box, .band, section, aside, article";

const plain = (el: Element) => (el.textContent ?? "").replace(/\s+/g, " ").trim();

/** An element, and the shells it leaves empty: a rail that held only this box goes with it. */
function takeOut(el: Element): void {
  let parent = el.parentElement;
  el.remove();
  while (parent && parent.localName !== "body" && parent.childElementCount === 0 && plain(parent) === "") {
    const next = parent.parentElement;
    parent.remove();
    parent = next;
  }
}

/**
 * [html] as it is published: every element marked as part of a section in [keptPrivate]
 * taken out, with whatever that leaves empty, and a front page left with a gap beside its
 * lead set across the page (./flow). For a section the paper marks nowhere, the
 * element its heading sits in. A column across a width the house stylesheet has no rule for
 * gets one (./grid). `removed` names the sections something was taken out for; with none and
 * no such column, `html` is the paper itself, unchanged.
 */
export function publishedCopy(
  html: string,
  keptPrivate: readonly PersonalSection[],
): { html: string; removed: PersonalSection[] } {
  if (keptPrivate.length === 0 && !mightSpan(html)) return { html, removed: [] };
  const doc = parsePage(html);
  // A paper printed before ./grid goes out with the rule for any width the house sheet lacks.
  const gridded = setGrid(doc);
  const removed = new Set<PersonalSection>();
  // The front pages something was taken out of, to be set again if that left a gap.
  const folds = new Set<Element>();
  const remove = (el: Element) => {
    const fold = el.closest(".fold");
    if (fold) folds.add(fold);
    takeOut(el);
  };

  const marked = new Set<PersonalSection>();
  for (const el of Array.from(doc.querySelectorAll(`[${PERSONAL_ATTR}]`))) {
    const sections = sectionsOf(el);
    sections.forEach((s) => marked.add(s));
    const hit = sections.filter((s) => keptPrivate.includes(s));
    if (hit.length === 0 || !el.isConnected) continue;
    hit.forEach((s) => removed.add(s));
    remove(el);
  }

  for (const section of keptPrivate) {
    if (marked.has(section)) continue;
    for (const heading of Array.from(doc.querySelectorAll(HEADINGS))) {
      if (!heading.isConnected || !HEADED[section].test(plain(heading))) continue;
      const container = heading.closest(CONTAINERS);
      if (!container) continue;
      removed.add(section);
      remove(container);
    }
  }

  if (removed.size === 0) return { html: gridded ? serialize(doc) : html, removed: [] };
  folds.forEach((fold) => fold.isConnected && flowFold(fold));
  return { html: serialize(doc), removed: PERSONAL_SECTIONS.filter((s) => removed.has(s)) };
}

/** The section each kind of interest belongs to. */
const SECTION_OF: Record<InterestKind, PersonalSection> = { topic: "topics", team: "teams", outlet: "outlets" };

/** A passage: the smallest block a citation sits in. */
const PASSAGES = "p, li, blockquote, figure, dd, td";

/**
 * Marks [doc], a page the check passed, so `publishedCopy` can tell what is the reader's own.
 * A mark the writer set keeps the sections it names and loses anything else it said. A
 * passage that cites a post found only for the reader's topics, teams or outlets (the corpus's own
 * desk for them), outside an element already marked for it, is marked itself: those posts
 * are in the paper because of what the reader follows, wherever the writer used them.
 */
export function markPersonal(doc: Document, corpus: Corpus): void {
  for (const el of Array.from(doc.querySelectorAll(`[${PERSONAL_ATTR}]`))) {
    const sections = sectionsOf(el);
    if (sections.length > 0) el.setAttribute(PERSONAL_ATTR, [...new Set(sections)].join(" "));
    else el.removeAttribute(PERSONAL_ATTR);
  }

  const onlyForReader = new Set((corpus.desks[INTERESTS_DESK] ?? []).map((e) => e.id));
  if (onlyForReader.size === 0) return;
  const foundFor = new Map<string, Set<PersonalSection>>();
  for (const { interest, events } of corpus.interests ?? []) {
    const section = SECTION_OF[interest.kind];
    for (const event of events) {
      if (!onlyForReader.has(event.id)) continue;
      const sections = foundFor.get(event.id) ?? new Set<PersonalSection>();
      sections.add(section);
      foundFor.set(event.id, sections);
    }
  }

  for (const link of Array.from(doc.querySelectorAll("a[href]"))) {
    const cited = anyCitedEvent(link.getAttribute("href") ?? "", corpus);
    const sections = cited && foundFor.get(cited.id);
    if (!sections) continue;
    const covered = new Set<PersonalSection>();
    for (let el: Element | null = link; el; el = el.parentElement) sectionsOf(el).forEach((s) => covered.add(s));
    const missing = [...sections].filter((s) => !covered.has(s));
    if (missing.length === 0) continue;
    const passage = link.closest(PASSAGES) ?? link.parentElement;
    if (!passage) continue;
    const all = new Set([...sectionsOf(passage), ...missing]);
    passage.setAttribute(PERSONAL_ATTR, PERSONAL_SECTIONS.filter((s) => all.has(s)).join(" "));
  }
}
