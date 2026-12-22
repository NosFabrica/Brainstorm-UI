/**
 * The way a newspaper puts a face to a quotation: a small portrait set into the paragraph
 * where the person is quoted, their name beneath. One to a story, one per person on the
 * page, and only for people the paper quotes who have a name and an https picture.
 *
 * A printed paper names the note a quotation is from (`/e/nevent1…`), not who wrote it,
 * so placing a face takes two readings: `quotedSources` says which notes and people the
 * stories quote, and `setFaces` is given who wrote those notes and what each person looks
 * like (services/paperFaces finds out). Both read the markup the same way.
 *
 * A story is a `.story` on the front or a `.cell` of a band. The small print (`.agate`)
 * and the boxes are too narrow for a portrait, and a caption has its picture already.
 *
 * Behind the face is what is known of the person. Under a pointer the face is the link to
 * their page it always was, with a card that shows while the pointer is on it. Under a
 * finger a new tab is a long way from the paper, so the face opens a sheet over the foot of
 * the page instead: the browser's own popover, opened and shut by its buttons, since the
 * frame runs no script. The stylesheet shows one face or the other (look.css). All of it is
 * set inside the paragraph, so it is made of what a paragraph can hold: spans, never blocks,
 * or the page would not read back the way it was written.
 */
import { BRAINSTORM_LINKS, LEGACY_JUMBLE_LINKS, PAPER_LINK_ORIGIN } from "../links";

/** A person as the paper shows them. */
export interface PaperPerson {
  name: string;
  picture: string;
  /** Their own account of themselves, as they wrote it. */
  about?: string;
  /** What the app knows of them from the reader's side, already in words: "You follow them", "Verified". */
  standing?: string[];
}

/** Who wrote the notes a paper cites, and how the people it quotes are shown. */
export interface PaperFaces {
  /** Event id to its author's pubkey. */
  authors: Record<string, string>;
  /** Pubkey to the person to print. */
  people: Record<string, PaperPerson>;
}

export const FACE = "bs-face";
const STORIES = ".fold .story, .band .cell";
const NOT_PROSE = ".kicker, .byline, .dek, .note";
const HEX64 = /^[0-9a-f]{64}$/;
const MAX_NAME = 40;
const MAX_ABOUT = 280;
const MAX_STANDING = 4;
export const PERSON = "bs-person";
/** A paper cites a few dozen notes; this is a ceiling for a page that is not one of ours. */
const MAX_SOURCES = 80;

const LINK_SETS = [BRAINSTORM_LINKS, LEGACY_JUMBLE_LINKS];

/** What a quoting paragraph points at: the note it cites (or that note's author, when the link names them) and the person it names. */
interface Source {
  event?: string;
  author?: string;
  named?: string;
}

function sourceOf(p: Element): Source {
  const source: Source = {};
  for (const a of Array.from(p.querySelectorAll("a[href]"))) {
    const href = a.getAttribute("href") ?? "";
    for (const links of LINK_SETS) {
      const cited = links.cited(href);
      if (cited && source.event === undefined && source.author === undefined) {
        if (cited.type === "naddr") source.author = cited.pubkey;
        else source.event = cited.id;
      }
      source.named ??= links.profiled(href) ?? undefined;
    }
  }
  return source;
}

/** Each story's quoting paragraphs, in the order printed. */
function quoting(doc: Document): Element[][] {
  return Array.from(doc.body.querySelectorAll(STORIES)).map((story) =>
    Array.from(story.querySelectorAll("p")).filter(
      (p) =>
        // A cell inside a story is its own story, and is read on its own turn.
        p.closest(STORIES) === story && !!p.querySelector("q") && !p.matches(NOT_PROSE) && !p.closest("figcaption"),
    ),
  );
}

/** The notes and the people [doc]'s stories quote: what has to be known before a face can be set. */
export function sourcesIn(doc: Document): { events: string[]; people: string[] } {
  const events = new Set<string>();
  const people = new Set<string>();
  for (const p of quoting(doc).flat()) {
    const { event, author, named } = sourceOf(p);
    if (event && events.size < MAX_SOURCES) events.add(event);
    for (const pubkey of [author, named]) if (pubkey && people.size < MAX_SOURCES) people.add(pubkey);
  }
  return { events: Array.from(events), people: Array.from(people) };
}

const NEW_TAB = { target: "_blank", rel: "noopener noreferrer" };

function el(doc: Document, tag: string, className: string, attrs: Record<string, string> = {}, text?: string) {
  const made = doc.createElement(tag);
  if (className) made.className = className;
  for (const [name, value] of Object.entries(attrs)) made.setAttribute(name, value);
  if (text !== undefined) made.textContent = text;
  return made;
}

const picture = (doc: Document, className: string, src: string) =>
  el(doc, "img", className, { src, alt: "", loading: "lazy", referrerpolicy: "no-referrer" });

const oneLine = (text: string | undefined) => (text ?? "").replace(/\s+/g, " ").trim();

function clipped(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  // At a word's end when there is one near; a single long run is cut where it stands.
  const at = cut.lastIndexOf(" ");
  return `${(at > max * 0.6 ? cut.slice(0, at) : cut).trimEnd()}…`;
}

/** The face itself: the portrait and the name beneath, in whichever element carries it. */
function portrait(doc: Document, tag: "a" | "button", attrs: Record<string, string>, name: string, src: string) {
  const face = el(doc, tag, FACE, attrs);
  face.append(picture(doc, "", src), el(doc, "span", `${FACE}-name`, {}, name));
  return face;
}

/** What is known of the person, for the card and for the sheet: who, how they stand with the reader, their own words. */
function about(doc: Document, name: string, person: PaperPerson): HTMLElement[] {
  const who = el(doc, "span", "bs-about-who");
  who.append(el(doc, "span", "bs-about-name", {}, name));
  const standing = (person.standing ?? []).map(oneLine).filter(Boolean).slice(0, MAX_STANDING);
  if (standing.length) who.append(el(doc, "span", "bs-about-standing", {}, standing.join(" · ")));
  const head = el(doc, "span", "bs-about");
  head.append(picture(doc, "bs-about-pic", person.picture), who);
  const words = oneLine(person.about);
  return words ? [head, el(doc, "span", "bs-about-words", {}, clipped(words, MAX_ABOUT))] : [head];
}

function personFor(doc: Document, pubkey: string, person: PaperPerson | undefined, id: string) {
  const name = oneLine(person?.name).slice(0, MAX_NAME).trimEnd();
  if (!person || !name || !HEX64.test(pubkey) || !/^https:\/\//i.test(person.picture ?? "")) return null;
  const href = BRAINSTORM_LINKS.profile(pubkey);

  // Under a pointer: the link, and a card that is part of it. Read out, it is still just the name.
  const link = portrait(doc, "a", { href, ...NEW_TAB }, name, person.picture);
  const card = el(doc, "span", "bs-card", { "aria-hidden": "true" });
  card.append(...about(doc, name, person), el(doc, "span", "bs-about-go", {}, "Open profile"));
  link.append(card);

  // Under a finger: a button, and the sheet it opens.
  const button = portrait(
    doc,
    "button",
    { type: "button", popovertarget: id, "aria-label": `About ${name}` },
    name,
    person.picture,
  );
  const sheet = el(doc, "span", "bs-sheet", { popover: "", id, role: "dialog", "aria-label": name });
  const hide = { type: "button", popovertarget: id, popovertargetaction: "hide" };
  const acts = el(doc, "span", "bs-sheet-acts");
  acts.append(
    el(doc, "a", "bs-sheet-go", { href, ...NEW_TAB }, "Open profile"),
    el(doc, "button", "bs-sheet-close", hide, "Close"),
  );
  // What is not the sheet is a way out of it: a phone's Safari does not shut a popover for a
  // touch on the plain text beside it, so the page behind is covered by a button that does.
  const body = el(doc, "span", "bs-sheet-body");
  body.append(...about(doc, name, person), acts);
  sheet.append(el(doc, "button", "bs-sheet-shade", { ...hide, "aria-hidden": "true", tabindex: "-1" }), body);

  const whole = el(doc, "span", PERSON);
  whole.append(link, button, sheet);
  return whole;
}

/**
 * [faces] as anyone may see them: without how each person stands with the reader, and with a
 * smaller copy the app at [origin] made of a picture asked of Brainstorm's own site instead.
 */
export function publicFaces(faces: PaperFaces, origin: string): PaperFaces {
  const people = Object.entries(faces.people).map(([pubkey, { name, picture, about }]) => {
    const src = picture.startsWith(`${origin}/`) ? PAPER_LINK_ORIGIN + picture.slice(origin.length) : picture;
    return [pubkey, { name, picture: src, ...(about ? { about } : {}) }] as const;
  });
  return { authors: faces.authors, people: Object.fromEntries(people) };
}

/** Sets [faces] into [doc]'s stories. Idempotent. */
export function setFaces(doc: Document, faces: PaperFaces | undefined): void {
  doc.querySelectorAll(`.${PERSON}, a.${FACE}`).forEach((placed) => placed.remove());
  if (!faces) return;
  const shown = new Set<string>();
  for (const story of quoting(doc)) {
    for (const p of story) {
      const { event, author, named } = sourceOf(p);
      // The note's author is the one quoted; failing that, the person the paragraph names.
      const pubkey = (author ?? (event ? faces.authors[event] : undefined) ?? named)?.toLowerCase();
      if (!pubkey || shown.has(pubkey)) continue;
      const face = personFor(doc, pubkey, faces.people[pubkey], `${PERSON}-${shown.size + 1}`);
      if (!face) continue;
      shown.add(pubkey);
      p.prepend(face);
      break;
    }
  }
}
