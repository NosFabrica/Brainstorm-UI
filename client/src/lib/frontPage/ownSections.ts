/**
 * How a section that is the reader's own is known on a paper: their weather, teams, topics
 * and outlets. By its mark (`data-personal`, ./readerSettings), or by the heading the writer
 * was asked to give it, on a paper printed before there were marks. Read where such a section
 * is taken out of a published copy (./personal) and where it is set on the page (./layout).
 */
import { PERSONAL_ATTR, PERSONAL_SECTIONS, type PersonalSection } from "./readerSettings";

const isSection = (word: string): word is PersonalSection => (PERSONAL_SECTIONS as readonly string[]).includes(word);

/** The sections an element is marked as part of. */
export function sectionsOf(el: Element): PersonalSection[] {
  return (el.getAttribute(PERSONAL_ATTR) ?? "").toLowerCase().split(/\s+/).filter(isSection);
}

/** How the writer was asked to head each section, for a paper that carries no marks. */
export const HEADED: Record<PersonalSection, RegExp> = {
  weather: /^(your )?weather\b/i,
  teams: /^your teams\b/i,
  topics: /^your topics\b/i,
  outlets: /^your outlets\b/i,
};

/** A heading, or a line set as one: where a section says what it is. */
export const HEADINGS = "h1, h2, h3, h4, h5, h6, .box-head, .band-head, .kicker";

export const plain = (el: Element) => (el.textContent ?? "").replace(/\s+/g, " ").trim();

/** An element, and the shells it leaves empty: a rail that held only this box goes with it. */
export function takeOut(el: Element): void {
  let parent = el.parentElement;
  el.remove();
  while (parent && parent.localName !== "body" && parent.childElementCount === 0 && plain(parent) === "") {
    const next = parent.parentElement;
    parent.remove();
    parent = next;
  }
}
