/**
 * The paper's look inside Brainstorm: the reader's copy, dressed for the frame.
 *
 * An edition is validated, saved, downloaded and published in the house look, the one
 * every printer and every other reader shares. `dressPaper` takes that edition and
 * returns the copy this app's frame shows: the same markup, with Brainstorm's type and
 * colours set over the house stylesheet (./skin/look.css) and the app's theme stamped on
 * it. Nothing here is stored or sent anywhere, so the two never drift: a dressed page
 * that loses its look block is the edition again.
 *
 * The frame's policy is the paper's own plus one thing, `font-src data:`, so the fonts
 * the look carries inside the page can load. It lets in no address: the paper still
 * fetches nothing but its art.
 */
import lookCss from "./skin/look.css?raw";
import { PAPER_CSP, parsePage, serialize } from "./validate";

export type PaperTheme = "light" | "dark";

/** The look's stylesheet, as it is set into the page. */
export const skinCss: string = lookCss;

/** The paper's own policy, plus fonts carried in the page. Written by the app, never by a model. */
export const FRAME_CSP = PAPER_CSP.replace("style-src 'unsafe-inline';", "style-src 'unsafe-inline'; font-src data:;");

/** The look's `--paper` in each theme: what the frame's own margin is painted in. */
export const PAPER_GROUND: Record<PaperTheme, string> = { light: "#f2f3f0", dark: "#0a0e18" };

const LOOK = "data-brainstorm-look";

const isPolicy = (el: Element | null | undefined, content?: string): el is Element =>
  el?.localName === "meta" &&
  el.getAttribute("http-equiv")?.toLowerCase() === "content-security-policy" &&
  (content === undefined || el.getAttribute("content") === content);

/**
 * [html] as the frame shows it: [fonts] and the look after the paper's own styles, the
 * frame's policy first in `<head>`, [theme] on the root. Idempotent.
 */
export function dressPaper(html: string, { theme, fonts }: { theme: PaperTheme; fonts: string }): string {
  const doc = parsePage(html);

  // This app's own policy becomes the frame's. Any other policy the paper brought stays:
  // a browser enforces every one it is given, so nothing that one forbade is let back in.
  const first = doc.head.firstElementChild;
  if (isPolicy(first, PAPER_CSP)) first.setAttribute("content", FRAME_CSP);
  else if (!isPolicy(first, FRAME_CSP)) {
    const meta = doc.createElement("meta");
    meta.setAttribute("http-equiv", "Content-Security-Policy");
    meta.setAttribute("content", FRAME_CSP);
    doc.head.prepend(meta);
  }

  doc.head.querySelectorAll(`style[${LOOK}]`).forEach((el) => el.remove());
  const look = doc.createElement("style");
  look.setAttribute(LOOK, "");
  look.textContent = `${fonts}\n${skinCss}`;
  doc.head.append(look);

  doc.documentElement.setAttribute("data-theme", theme);
  return serialize(doc);
}

// --- the fonts ---------------------------------------------------------------

let loaded: string | undefined;
let loading: Promise<string> | undefined;

/**
 * The paper's fonts, as a block of `@font-face` rules ready for `dressPaper`. Loaded once,
 * apart from the page that asks (./skin/fonts.ts says why it is heavy). A load that fails
 * gives no fonts and no error: the look names fallbacks, and a paper in Georgia is still
 * the paper.
 */
export function loadPaperFonts(): Promise<string> {
  loading ??= import("./skin/fonts").then(
    (m) => (loaded = m.paperFonts),
    () => (loaded = ""),
  );
  return loading;
}

/** The fonts if they have loaded, without waiting. */
export function paperFontsNow(): string | undefined {
  return loaded;
}
