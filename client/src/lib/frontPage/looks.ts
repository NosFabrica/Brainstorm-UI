/**
 * The looks a reader can give the paper they publish: the same words and markup, set in
 * another stylesheet after the paper's own.
 *
 * An edition is printed, checked and kept in the house look (Newsprint). The look is put on
 * the copy that goes out (services/printJob `publishPaper`) and taken off again where this app
 * shows a paper read back (./skin `dressPaper`), so nothing else has to know about it. The
 * archive page and papers printed elsewhere stay in the house look.
 *
 * A look is CSS alone. The published page's policy (./validate `PAPER_CSP`) lets in no font and
 * no file but pictures over https, so each is set in typefaces people already have. They are
 * loaded when one is needed, never with the page.
 */
import houseCss from "./house.css?raw";
import { setLayout } from "./layout";
import { STANDING_LOOK, type LookId } from "./readerSettings";
import { parsePage, serialize, withPaperCsp } from "./validate";

const SHEETS: Record<Exclude<LookId, typeof STANDING_LOOK>, () => Promise<{ default: string }>> = {
  airmail: () => import("./looks/airmail.css?raw"),
  metro: () => import("./looks/metro.css?raw"),
  "night-wire": () => import("./looks/night-wire.css?raw"),
  velvet: () => import("./looks/velvet.css?raw"),
  funnies: () => import("./looks/funnies.css?raw"),
};

/** A look's stylesheet, with the finish the new ones share; none for the house look. */
export async function loadLook(id: LookId): Promise<string> {
  if (id === STANDING_LOOK) return "";
  const [finish, sheet] = await Promise.all([import("./looks/finish.css?raw"), SHEETS[id]()]);
  return `${finish.default}\n${sheet.default}`;
}

/** The mark on the style element a look is set in, naming it. */
const LOOK_ATTR = "data-paper-look";

/** Takes off whatever look `doc` wears; whether there was one. */
export function takeOffLook(doc: Document): boolean {
  const worn = doc.querySelectorAll(`style[${LOOK_ATTR}]`);
  worn.forEach((el) => el.remove());
  return worn.length > 0;
}

/** The paper in the look `id`, in place of any it wore. The house look on a paper that wore none is the paper itself. */
export async function wearLook(html: string, id: LookId): Promise<string> {
  const css = await loadLook(id);
  const doc = parsePage(html);
  const wore = takeOffLook(doc);
  if (!css) return wore ? serialize(doc) : html;
  const style = doc.createElement("style");
  style.setAttribute(LOOK_ATTR, id);
  style.textContent = css;
  doc.head.append(style);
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
