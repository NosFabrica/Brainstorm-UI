/**
 * Where the paper's links lead while it is read in this app.
 *
 * A paper is published with its people and its notes on Brainstorm's production pages
 * (`PAPER_LINK_ORIGIN`), so that it reads the same from the Observer site, a download or
 * another app. Read here, those pages are this app's own: the same person and the same
 * note, at the address the reader is signed in to. Only the frame's copy is pointed there.
 */
import { BRAINSTORM_LINKS, PAPER_LINK_ORIGIN } from "../links";

/** The app a paper is read in. */
export interface PaperApp {
  /** The app's own address (`location.origin`): where the reader's session is. */
  origin: string;
  /** Running as an installed app, not a browser tab. */
  installed: boolean;
}

const isOurs = (href: string) => BRAINSTORM_LINKS.cited(href) !== null || BRAINSTORM_LINKS.profiled(href) !== null;

const WAS_HREF = "data-published-href";
const WAS_TARGET = "data-published-target";

/**
 * Puts back the links [doc] was published with. The dress reads a paper by them (a face is
 * found by the note its paragraph cites), so a paper dressed before is read as it was printed.
 */
export function restoreLinks(doc: Document): void {
  for (const a of Array.from(doc.querySelectorAll(`[${WAS_HREF}]`))) {
    a.setAttribute("href", a.getAttribute(WAS_HREF) ?? "");
    const target = a.getAttribute(WAS_TARGET);
    if (target) a.setAttribute("target", target);
    else a.removeAttribute("target");
    a.removeAttribute(WAS_HREF);
    a.removeAttribute(WAS_TARGET);
  }
}

/** A link that stays in the frame (a place on the page) or opens a new tab: all a paper's own link may do. */
const keepsToItself = (target: string | null) => target === null || /^(_blank|_self|)$/i.test(target);

/**
 * Points [doc]'s links to a person or a note at [app]'s own pages, and lets no other link
 * take the window: the installed app's frame may be left by a link (the page's sandbox says
 * so), and a paper printed elsewhere was never checked here.
 */
export function setLinks(doc: Document, app: PaperApp | undefined): void {
  if (!app) return;
  // A `<base target>` would decide for every link that names no target of its own.
  doc.querySelectorAll("base").forEach((base) => base.remove());
  for (const a of Array.from(doc.querySelectorAll("a[href], area[href]"))) {
    const href = a.getAttribute("href") ?? "";
    if (!isOurs(href)) {
      if (!keepsToItself(a.getAttribute("target"))) {
        a.setAttribute("target", "_blank");
        a.setAttribute("rel", "noopener noreferrer");
      }
      continue;
    }
    a.setAttribute(WAS_HREF, href);
    a.setAttribute(WAS_TARGET, a.getAttribute("target") ?? "");
    a.setAttribute("href", app.origin + href.slice(PAPER_LINK_ORIGIN.length));
    // A browser's new tab is still the reader's session. An installed app has no tabs: a
    // new one opens outside it, signed out, so the link takes the app's own window.
    if (app.installed) a.setAttribute("target", "_top");
  }
}
