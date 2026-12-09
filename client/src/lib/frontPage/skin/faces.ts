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
 */
import { BRAINSTORM_LINKS, LEGACY_JUMBLE_LINKS } from "../links";

/** Who wrote the notes a paper cites, and how the people it quotes are shown. */
export interface PaperFaces {
  /** Event id to its author's pubkey. */
  authors: Record<string, string>;
  /** Pubkey to the name and picture to print. */
  people: Record<string, { name: string; picture: string }>;
}

export const FACE = "bs-face";
const STORIES = ".fold .story, .band .cell";
const NOT_PROSE = ".kicker, .byline, .dek, .note";
const HEX64 = /^[0-9a-f]{64}$/;
const MAX_NAME = 40;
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

function faceFor(doc: Document, pubkey: string, person: { name: string; picture: string } | undefined) {
  const name = (person?.name ?? "").replace(/\s+/g, " ").trim().slice(0, MAX_NAME).trimEnd();
  if (!name || !HEX64.test(pubkey) || !/^https:\/\//i.test(person?.picture ?? "")) return null;
  const face = doc.createElement("a");
  face.className = FACE;
  face.setAttribute("href", BRAINSTORM_LINKS.profile(pubkey));
  face.setAttribute("target", "_blank");
  face.setAttribute("rel", "noopener noreferrer");
  const img = doc.createElement("img");
  img.setAttribute("src", person!.picture);
  img.setAttribute("alt", "");
  img.setAttribute("loading", "lazy");
  img.setAttribute("referrerpolicy", "no-referrer");
  const caption = doc.createElement("span");
  caption.className = `${FACE}-name`;
  caption.textContent = name;
  face.append(img, caption);
  return face;
}

/** Sets [faces] into [doc]'s stories. Idempotent. */
export function setFaces(doc: Document, faces: PaperFaces | undefined): void {
  doc.querySelectorAll(`a.${FACE}`).forEach((el) => el.remove());
  if (!faces) return;
  const shown = new Set<string>();
  for (const story of quoting(doc)) {
    for (const p of story) {
      const { event, author, named } = sourceOf(p);
      // The note's author is the one quoted; failing that, the person the paragraph names.
      const pubkey = (author ?? (event ? faces.authors[event] : undefined) ?? named)?.toLowerCase();
      if (!pubkey || shown.has(pubkey)) continue;
      const face = faceFor(doc, pubkey, faces.people[pubkey]);
      if (!face) continue;
      shown.add(pubkey);
      p.prepend(face);
      break;
    }
  }
}
