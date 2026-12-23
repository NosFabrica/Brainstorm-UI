/**
 * The streams, listings and events of a paper's columns, set by the app from the posts. The
 * writer picks them, by id, and heads the column; asked to copy a price, a start or an address
 * too, it got some wrong, and no check could tell. So, as with a picture (./resolve), it names
 * the post and the app prints what the post says.
 *
 * Its own words for a thing are left out too: asked for two to eight of them, it called a meetup
 * a tea house. A story about one of these posts is the writer's, like any other story.
 */
import type { NostrEvent } from "nostr-tools";
import { daySpan, timeSpan, type Corpus } from "./corpus";
import { tagValue, tagsNamed } from "./desks";
import type { EditionClock } from "./edition";
import { HEADINGS, takeOut } from "./ownSections";
import { PERSONAL_ATTR } from "./readerSettings";
import { anyCitedEvent, linksOf } from "./validate";

const STREAM = 30311;
const LISTING = 30402;
const DAYS = 31922;
const HOURS = 31923;
const KINDS = new Set([STREAM, LISTING, DAYS, HOURS]);
const isEvent = (event: NostrEvent) => event.kind === DAYS || event.kind === HOURS;

/** Where the writer names a post for the app to set: `<div class="wire-item" data-post="its id"></div>`. */
const POST_ATTR = "data-post";

/** What a column is set in. */
const COLUMN = ".cell, .box, .agate, .band, .wire-item";
/** Never one: somebody's words, and the sections written for the reader (a mark on one passage is not a section). */
const NOT_OURS = `blockquote, figure, header, [${PERSONAL_ATTR}]:not(p, li, dd, td)`;
/** Nor a story, but for a line in it set as a column's. */
const NOT_COLUMN = `.story, ${NOT_OURS}`;

const TITLE_CHARS = 120;
const PLACE_CHARS = 140;
const LINE_CHARS = 200;

const tidy = (text: string | null | undefined, max: number): string => {
  const line = (text ?? "").replace(/\s+/g, " ").trim();
  return line.length <= max ? line : `${line.slice(0, max).replace(/\s+\S*$/, "")}\u2026`;
};

// --- what a post says ----------------------------------------------------------

interface Reading {
  corpus: Corpus;
  clock: EditionClock;
  language: string;
}

/** The marks English papers write the half of the day with. */
const halves = (text: string, language: string) =>
  /^en\b/i.test(language) ? text.replace(/\bAM\b/g, "a.m.").replace(/\bPM\b/g, "p.m.") : text;

const yearIn = (sec: number, timeZone: string) =>
  new Intl.DateTimeFormat("en", { year: "numeric", timeZone }).format(sec * 1000);

/** From `from` to `to`, as `language` writes it; the year only when it isn't this paper's. */
function span(from: number, to: number, timeZone: string, options: Intl.DateTimeFormatOptions, r: Reading): string {
  const thisYear = yearIn(r.corpus.until, r.clock.zoneId);
  const year = [from, to].some((sec) => yearIn(sec, timeZone) !== thisYear) ? ({ year: "numeric" } as const) : {};
  const format = new Intl.DateTimeFormat(r.language, { month: "short", day: "numeric", ...year, ...options, timeZone });
  const text = to > from ? format.formatRange(from * 1000, to * 1000) : format.format(from * 1000);
  return halves(text.replace(/[\s\u2009\u202f]+/g, " "), r.language);
}

const TIME = { hour: "numeric", minute: "2-digit" } as const;

/** When an event is, on its own clock; null when it doesn't say. */
function whenOf(event: NostrEvent, r: Reading): string | null {
  if (event.kind === DAYS) {
    const days = daySpan(event);
    return days && span(days.first, days.last, "UTC", { weekday: "short" }, r);
  }
  const time = timeSpan(event);
  if (!time) return null;
  const zone = r.clock.elsewhere(tagValue(event, "start_tzid"))?.zoneId ?? r.clock.zoneId;
  const named = zone === r.clock.zoneId ? {} : ({ timeZoneName: "short" } as const);
  return span(time.at, time.until ?? time.at, zone, { weekday: "short", ...TIME, ...named }, r);
}

/** When a stream started, by its own `starts`; null when it gives none, or one still to come. */
function startOf(event: NostrEvent, r: Reading): string | null {
  const starts = Number(tagValue(event, "starts") || NaN);
  if (!(starts > 0 && starts <= event.created_at)) return null;
  const today = r.clock.day(starts) === r.clock.day(r.corpus.until);
  const text = today
    ? halves(
        new Intl.DateTimeFormat(r.language, { ...TIME, timeZone: r.clock.zoneId }).format(starts * 1000),
        r.language,
      )
    : span(starts, starts, r.clock.zoneId, TIME, r);
  // Under "On Air", in any language, a time on its own is when it began.
  return (/^en\b/i.test(r.language) ? `since ${text}` : text).replace(/\s+/g, " ");
}

/** A listing's price as the seller wrote it, in figures the paper's language uses; null for none, for nothing, or for a number of no currency. */
function priceOf(event: NostrEvent, r: Reading): string | null {
  const [, raw = "", currency = "", per = ""] = tagsNamed(event, "price")[0] ?? [];
  const written = tidy(raw, 30);
  const amount = Number(written);
  const unit = tidy(currency, 12);
  if (!written || amount === 0 || (!unit && !Number.isNaN(amount))) return null;
  let text = `${written} ${unit}`.trim();
  if (Number.isFinite(amount)) {
    const digits = { minimumFractionDigits: Number.isInteger(amount) ? 0 : 2, maximumFractionDigits: 8 };
    if (/^sats?$/i.test(unit)) text = `${amount.toLocaleString(r.language, digits)} sats`;
    else if (/^(USD|EUR|GBP|CHF|CAD|AUD|JPY|BRL|MXN)$/i.test(unit)) {
      text = amount.toLocaleString(r.language, { style: "currency", currency: unit.toUpperCase(), ...digits });
    }
  }
  return per ? `${text} / ${tidy(per, 20)}` : text;
}

/** A place, short enough for a line: a map's full address loses its numbers and its middle. */
function placeOf(event: NostrEvent): string | null {
  const parts = tidy(tagValue(event, "location"), 400)
    .split(/\s*,\s*/)
    .filter(Boolean);
  if (parts.length <= 5) return tidy(parts.join(", "), PLACE_CHARS) || null;
  const named = [...new Set(parts.filter((part) => /\p{L}/u.test(part)))];
  const kept = named.length > 5 ? [...named.slice(0, 2), ...named.slice(-3)] : named;
  return tidy(kept.join(", "), PLACE_CHARS);
}

/** Whose it is, by name: a stream's host where the paper knows them, else who posted it. */
function whoseOf(event: NostrEvent, { corpus }: Reading): string | null {
  const host = event.kind === STREAM ? tagsNamed(event, "p").find((t) => /^host$/i.test(t[3] ?? ""))?.[1] : undefined;
  const name = (host && corpus.profiles[host]?.name) || corpus.profiles[event.pubkey]?.name;
  return tidy(name, 60) || null;
}

const PAY_WARNING = /\b(?:do not|don['\u2019]?t|never)\b[^.!?]{0,40}\b(?:pay|send|zap|transfer)\b/i;

/** The line in which a seller says how not to pay, whole, as they wrote it. */
function warningOf(event: NostrEvent): string | null {
  const line = event.content
    .split(/\n|(?<=[.!?])\s/)
    .find((text) => PAY_WARNING.test(text) && text.length <= LINE_CHARS);
  return line?.trim() ?? null;
}

/** What is printed after the title. */
function factsOf(event: NostrEvent, r: Reading): string[] {
  const facts =
    event.kind === STREAM
      ? [startOf(event, r), whoseOf(event, r)]
      : event.kind === LISTING
        ? [priceOf(event, r), tidy(tagValue(event, "condition"), 60), placeOf(event), whoseOf(event, r)]
        : [whenOf(event, r), placeOf(event)];
  return facts.filter((fact): fact is string => !!fact);
}

const titleOf = (event: NostrEvent) =>
  tidy(tagValue(event, "title") ?? tagValue(event, "name") ?? tagValue(event, "d"), TITLE_CHARS);

/** Not for a column: without a name, sold already, or an event that doesn't say when. */
const unusable = (event: NostrEvent, r: Reading) =>
  !titleOf(event) || /^sold$/i.test(tagValue(event, "status") ?? "") || (isEvent(event) && whenOf(event, r) === null);

// --- the page ------------------------------------------------------------------

interface Entry {
  event: NostrEvent;
  /** The mark on the passage it stood in (./personal), which its line keeps. */
  personal: string | null;
}

/** The line for one post, a list's own item in a list. */
function lineOf(doc: Document, { event, personal }: Entry, inList: boolean, r: Reading): Element {
  const item = doc.createElement(inList ? "li" : "div");
  item.className = "wire-item";
  if (personal) item.setAttribute(PERSONAL_ATTR, personal);
  const p = doc.createElement("p");
  const a = doc.createElement("a");
  a.href = linksOf(r.corpus).citation(event);
  a.target = "_blank";
  a.rel = "noopener noreferrer";
  a.textContent = titleOf(event);
  p.append(a, ...factsOf(event, r).map((fact) => ` \u00b7 ${fact}`));
  const warning = event.kind === LISTING ? warningOf(event) : null;
  if (warning) {
    const q = doc.createElement("q");
    q.textContent = warning;
    p.append(" \u00b7 ", q);
  }
  item.append(p);
  return item;
}

/** The posts cited in `els`, each once; null when one isn't for a column. */
function entriesIn(els: Element[], corpus: Corpus): Entry[] | null {
  const found = new Map<string, Entry>();
  for (const el of els) {
    for (const a of [...(el.matches("a[href]") ? [el] : []), ...Array.from(el.querySelectorAll("a[href]"))]) {
      const event = anyCitedEvent(a.getAttribute("href") ?? "", corpus);
      if (!event) continue;
      if (!KINDS.has(event.kind)) return null;
      const personal = a.closest(`[${PERSONAL_ATTR}]`)?.getAttribute(PERSONAL_ATTR) ?? null;
      if (!found.has(event.id)) found.set(event.id, { event, personal });
    }
  }
  return found.size > 0 ? Array.from(found.values()) : null;
}

/** The children of `el`, parted by its headings. */
function runsOf(el: Element): { head: Element | null; els: Element[] }[] {
  const runs: { head: Element | null; els: Element[] }[] = [{ head: null, els: [] }];
  for (const child of Array.from(el.children)) {
    if (child.matches(HEADINGS)) runs.push({ head: child, els: [] });
    else runs.at(-1)!.els.push(child);
  }
  return runs;
}

/** An item of its own that links to nothing: other news, which stays. */
const isOther = (el: Element) => el.matches(".wire-item") && !el.querySelector("a[href]");
const holdsOther = (el: Element) => isOther(el) || Array.from(el.querySelectorAll(".wire-item")).some(isOther);

/** Sets `entries` in the place of `els`, events in the order they happen; with none left to print, `head` goes too. */
function replace(doc: Document, els: Element[], head: Element | null, entries: Entry[], r: Reading): void {
  const shown = entries.filter(({ event }) => !unusable(event, r));
  if (shown.every(({ event }) => isEvent(event))) {
    const at = ({ event }: Entry) => timeSpan(event)?.at ?? daySpan(event)?.first ?? 0;
    shown.sort((a, b) => at(a) - at(b));
  }
  els[0].before(...shown.map((entry) => lineOf(doc, entry, els[0].matches("li"), r)));
  if (shown.length === 0 && head) els.push(head);
  els.forEach(takeOut);
}

/** Gives each post named by its id a link to it; one that names no post for a column goes, unless it says something. */
function nameLinks(doc: Document, corpus: Corpus): void {
  const posts = new Map<string, NostrEvent>();
  for (const event of Object.values(corpus.desks).flat()) if (KINDS.has(event.kind)) posts.set(event.id, event);
  for (const el of Array.from(doc.body.querySelectorAll(`[${POST_ATTR}]`))) {
    const event = posts.get((/[0-9a-f]{64}/i.exec(el.getAttribute(POST_ATTR) ?? "")?.[0] ?? "").toLowerCase());
    el.removeAttribute(POST_ATTR);
    if (event) {
      const a = doc.createElement("a");
      a.href = linksOf(corpus).citation(event);
      el.replaceChildren(a);
      el.classList.add("wire-item");
    } else if (!el.textContent?.trim()) {
      const [head, next] = [el.previousElementSibling, el.nextElementSibling];
      takeOut(el);
      // The last under its heading takes the heading along.
      if (head?.matches(HEADINGS) && (!next || next.matches(HEADINGS))) takeOut(head);
    }
  }
}

/**
 * Sets every stream, listing and event in the columns of `doc` from its post. Under a heading
 * that has only these, the whole column is the app's; in a column with other news, the lines
 * that are about nothing else. Before the steps that go by what a passage cites (./sources).
 */
export function setColumns(doc: Document, corpus: Corpus, clock: EditionClock, language: string | null): void {
  const r: Reading = { corpus, clock, language: language ?? "en" };
  nameLinks(doc, corpus);
  // Outermost first: a list inside a column is part of that column.
  for (const el of Array.from(doc.body.querySelectorAll("*"))) {
    if (!el.isConnected || el.closest(NOT_OURS)) continue;
    // A line in a story, or in no column: one in a column was set with it.
    if (el.matches(".wire-item") && (el.closest(".story") || !el.parentElement?.closest(COLUMN))) {
      const lines = entriesIn([el], corpus);
      if (lines) replace(doc, [el], null, lines, r);
      continue;
    }
    if (!el.closest(COLUMN) || el.closest(".story")) continue;
    for (const { head, els } of runsOf(el)) {
      const own = els.filter(
        (child) => !child.matches(NOT_COLUMN) && !child.querySelector(`${HEADINGS}, ${NOT_COLUMN}`),
      );
      if (own.length === 0) continue;
      const whole = own.length === els.length && !own.some((child) => Array.from(child.children).some(holdsOther));
      const all = whole ? entriesIn(own, corpus) : null;
      if (all) {
        const ours = own.filter((child) => !isOther(child));
        replace(doc, ours, ours.length === own.length ? head : null, all, r);
        continue;
      }
      for (const child of own.filter((c) => c.matches(".wire-item, p, li, dd"))) {
        const some = entriesIn([child], corpus);
        if (some) replace(doc, [child], null, some, r);
      }
    }
  }
}
