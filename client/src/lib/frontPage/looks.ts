/**
 * The looks a reader can give their paper, in the app and where it is published: the same
 * words, set in another stylesheet after the paper's own.
 *
 * An edition is printed, checked and kept in the house look (Newsprint). The look is put on
 * the copy that goes out (services/printJob `publishPaper`) and on the one this app shows
 * (./skin `dressPaper`), so nothing else has to know about it. The archive page and papers
 * printed elsewhere stay in the house look.
 *
 * Brainstorm's own look is the standing one, and more than a stylesheet: it carries its fonts
 * in the page, lists the page's sections and sets a face beside a quotation (./skin). The
 * others are CSS alone, in typefaces people already have: the published page's policy
 * (./validate `PAPER_CSP`) lets in no address but pictures over https. All are loaded when one
 * is needed, never with the page.
 */
import houseCss from "./house.css?raw";
import { setLayout } from "./layout";
import { LOOKS, type LookId } from "./readerSettings";
import { publicFaces, setFaces, type PaperFaces } from "./skin/faces";
import { setSectionBar, takeOffSectionBar } from "./skin/sections";
import { PAPER_CSP, PAPER_FONTS_CSP, isPaperCsp, parsePage, serialize, withPaperCsp } from "./validate";

const SHEETS: Record<Exclude<LookId, "brainstorm" | "newsprint">, () => Promise<{ default: string }>> = {
  airmail: () => import("./looks/airmail.css?raw"),
  metro: () => import("./looks/metro.css?raw"),
  "night-wire": () => import("./looks/night-wire.css?raw"),
  velvet: () => import("./looks/velvet.css?raw"),
  funnies: () => import("./looks/funnies.css?raw"),
};

/** A look's stylesheet, with the finish the new ones share, or its fonts for Brainstorm's; none for the house look. */
export async function loadLook(id: LookId): Promise<string> {
  if (id === "newsprint") return "";
  if (id === "brainstorm") {
    // Without its fonts it is still the look: the stylesheet names what stands in for each.
    const fonts = import("./skin/fonts").then(
      (m) => m.paperFonts,
      () => "",
    );
    const look = await import("./skin/look.css?raw");
    return `${await fonts}\n${look.default}`;
  }
  const [finish, sheet] = await Promise.all([import("./looks/finish.css?raw"), SHEETS[id]()]);
  return `${finish.default}\n${sheet.default}`;
}

/** What each look's page stands on: the frame's own margin is painted in it. Brainstorm's has two, by theme (./skin). */
export const LOOK_GROUND: Record<Exclude<LookId, "brainstorm">, string> = {
  newsprint: "#faf8f3",
  airmail: "#cfdce8",
  metro: "#ffffff",
  "night-wire": "#0f232c",
  velvet: "#2c0f1f",
  funnies: "#fdf1d8",
};

/** The mark on the style element a look is set in, naming it. */
const LOOK_ATTR = "data-paper-look";

/** Takes off whatever look `doc` wears, with all it brought; whether there was one. */
export function takeOffLook(doc: Document): boolean {
  const worn = doc.querySelectorAll(`style[${LOOK_ATTR}]`);
  if (worn.length === 0) return false;
  worn.forEach((el) => el.remove());
  takeOffSectionBar(doc);
  setFaces(doc, undefined);
  setPolicy(doc, PAPER_CSP);
  return true;
}

/** The look `html` wears; null for a paper in the house look, or in one this app doesn't know. */
export function wornLook(html: string): LookId | null {
  const id = new RegExp(`<style ${LOOK_ATTR}="([a-z-]+)">`).exec(html)?.[1];
  return LOOKS.find((look) => look === id) ?? null;
}

/** The app's own policy on `doc`, where it carries one, as `policy`. */
function setPolicy(doc: Document, policy: string): void {
  const first = doc.head.firstElementChild;
  if (isPaperCsp(first)) first.setAttribute("content", policy);
}

/** Sets the stylesheet of the look `id` on `doc`, after every other. */
export function setLook(doc: Document, id: LookId, css: string): void {
  const style = doc.createElement("style");
  style.setAttribute(LOOK_ATTR, id);
  style.textContent = css;
  doc.head.append(style);
}

/**
 * The paper in the look `id`, in place of any it wore. The house look on a paper that wore none
 * is the paper itself. `faces` are the people it quotes, for Brainstorm's look; `framed` for a
 * copy shown in a frame of this app, whose links to a place on the page need the frame's address.
 */
export async function wearLook(
  html: string,
  id: LookId,
  { faces, framed = false }: { faces?: PaperFaces; framed?: boolean } = {},
): Promise<string> {
  const css = await loadLook(id);
  const doc = parsePage(html);
  const wore = takeOffLook(doc);
  if (!css) return wore ? serialize(doc) : html;
  setLook(doc, id, css);
  if (id === "brainstorm") {
    setPolicy(doc, PAPER_FONTS_CSP);
    setSectionBar(doc, framed ? undefined : "");
    if (faces) setFaces(doc, publicFaces(faces, window.location.origin));
  }
  return serialize(doc);
}

/** The top of a front page, for a small picture of a look: the paper's markup, nobody's news. */
const SAMPLE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>${houseCss}
html { overflow: hidden; }</style></head><body><div class="sheet">
<div class="folio"><span>Vol. I · No. 1</span><span>This morning</span></div>
<header class="masthead"><h1></h1><p class="motto">News from the people you trust</p></header>
<section class="fold"><article class="col span-8"><div class="story"><p class="kicker">The Lead</p>
<h2 class="lead-head">Good Morning, Here Is Your Paper</h2>
<p class="dek">What the people you trust were talking about while you slept.</p></div></article>
<article class="col span-4"><div class="story"><p class="kicker">Your topics</p><h3 class="sub-head">The Story You Were Waiting For</h3>
<p>It was shared overnight by the people you trust.</p></div></article></section>
</div></body></html>`;

/** A small front page called `name`, in the look `id`. */
export function lookSample(id: LookId, name: string): Promise<string> {
  const doc = parsePage(SAMPLE);
  doc.querySelector("h1")!.textContent = name;
  setLayout(doc);
  return wearLook(withPaperCsp(serialize(doc)), id);
}
