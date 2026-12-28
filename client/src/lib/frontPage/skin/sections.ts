/**
 * Inside today: the paper's sections in one row under its nameplate, each a link to its
 * place on the page. What a newspaper's front carries there: its sections, not its stories.
 *
 * Read from the markup the house stylesheet names, in the order it is printed:
 *   the first `.fold`                          "Front page"
 *   a `.box` (or an `.agate .cell`) with a `.box-head`   that head
 *   a `.band` with a `.band-head`              its heading
 *   a `.band` with none                        each `.cell` that opens on a `.kicker`
 * Nothing is added to a paper that names fewer than three, or that has no nameplate to
 * sit under.
 *
 * The frame runs no script and is a document of its own (`srcdoc`), whose relative links
 * resolve against the app's address, not its own: a plain `#id` would load the app into
 * the frame. `about:srcdoc#id` is the frame's own address, so the browser only scrolls.
 */

export const SECTION_BAR = "bs-sections";
const TARGET = "data-bs-section";
const OWN_ID = /^bs-section-\d+$/;
const MIN_SECTIONS = 3;
const MAX_LABEL = 32;

const direct = (el: Element, selector: string) => Array.from(el.children).find((child) => child.matches(selector));

/** A head's words: the part before a `·` for a page name, after it for a band's heading. */
function label(el: Element | null | undefined, part: "first" | "last"): string | null {
  const parts = (el?.textContent ?? "")
    .replace(/\s+/g, " ")
    .split("·")
    .map((p) => p.trim())
    .filter(Boolean);
  const text = part === "first" ? parts[0] : parts[parts.length - 1];
  if (!text) return null;
  return text.length > MAX_LABEL ? `${text.slice(0, MAX_LABEL - 1).trimEnd()}…` : text;
}

function nameOf(el: Element, state: { front: boolean }): string | null {
  if (el.matches(".fold")) {
    if (state.front) return null;
    state.front = true;
    return "Front page";
  }
  if (el.matches(".band")) {
    const head = direct(el, ".band-head");
    return label(head?.querySelector("h2") ?? direct(el, "h2"), "last");
  }
  // What stands under a section's heading is part of it, and is found there.
  if (el.closest(".band")?.querySelector(":scope > .band-head, :scope > h2")) return null;
  // Nor a box beside the lead: it is on the front page.
  if (el.parentElement?.closest(".fold") === el.ownerDocument.querySelector(".fold")) return null;
  if (el.matches(".box")) return label(direct(el, ".box-head"), "first");
  // A cell: one column of the small print, or one page of a band that has no heading.
  const head = direct(el, ".box-head");
  if (head) return label(head, "first");
  if (!el.closest(".band")) return null;
  const opener = el.firstElementChild;
  return opener?.matches(".kicker") ? label(opener, "first") : null;
}

/** Takes the section bar off [doc], and the places on the page it was given. */
export function takeOffSectionBar(doc: Document): void {
  doc.querySelectorAll(`nav.${SECTION_BAR}`).forEach((el) => el.remove());
  for (const el of Array.from(doc.querySelectorAll(`[${TARGET}]`))) {
    el.removeAttribute(TARGET);
    if (OWN_ID.test(el.id)) el.removeAttribute("id");
  }
}

/**
 * Sets the section bar into [doc], or leaves it as it is. Idempotent. [page] is the address
 * its links are on: the frame's, or none for a page that stands at an address of its own.
 */
export function setSectionBar(doc: Document, page = "about:srcdoc"): void {
  takeOffSectionBar(doc);

  const masthead = doc.querySelector(".masthead");
  if (!masthead) return;

  const state = { front: false };
  const seen = new Set<string>();
  const entries: { el: Element; text: string }[] = [];
  for (const el of Array.from(doc.body.querySelectorAll(".fold, .band, .box, .cell"))) {
    const text = nameOf(el, state);
    if (!text || seen.has(text.toLowerCase())) continue;
    seen.add(text.toLowerCase());
    entries.push({ el, text });
  }
  if (entries.length < MIN_SECTIONS) return;

  const nav = doc.createElement("nav");
  nav.className = SECTION_BAR;
  nav.setAttribute("aria-label", "Inside today");
  entries.forEach(({ el, text }, i) => {
    if (!el.id) el.id = `bs-section-${i + 1}`;
    el.setAttribute(TARGET, "");
    const a = doc.createElement("a");
    a.setAttribute("href", `${page}#${el.id}`);
    a.textContent = text;
    nav.append(a);
  });

  // Under the folio and the dateline when the writer set them, else straight under the nameplate.
  let above = masthead;
  while (above.nextElementSibling?.matches(".folio, .dateline")) above = above.nextElementSibling;
  above.after(nav);
}
