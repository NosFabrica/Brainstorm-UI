/**
 * The streams, listings and events of a paper's columns, set by the app from the posts. The
 * writer picks them, by id, and heads the column; asked to copy a price, a start or an address
 * too, it got some wrong, and no check could tell. So, as with a picture (./resolve), it names
 * the post in an empty line and the app prints what the post says there. Nothing else on the
 * page is touched: a line with anything in it is the writer's.
 *
 * Its own words for a thing are left out too: asked for two to eight of them, it called a meetup
 * a tea house. A story about one of these posts is the writer's, like any other story.
 */
import type { NostrEvent } from "nostr-tools";
import { tagValue, tagsNamed } from "./desks";
import type { EditionClock } from "./edition";
import { HEADINGS } from "./ownSections";
import { corpusEvents, daySpan, streamHost, timeSpan, type Corpus } from "./corpus";
import { linksOf } from "./validate";

const STREAM = 30311;
const LISTING = 30402;
const DAYS = 31922;
const HOURS = 31923;
const KINDS = new Set([STREAM, LISTING, DAYS, HOURS]);
const isEvent = (event: NostrEvent) => event.kind === DAYS || event.kind === HOURS;

/** Where the writer names a post for the app to set: `<div class="wire-item" data-post="its id"></div>`. */
const POST_ATTR = "data-post";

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
  const own = r.clock.elsewhere(tagValue(event, "start_tzid"))?.zoneId;
  const zone = own ?? r.clock.zoneId;
  // Named unless it is the reader's own: with none given, theirs would read as the place's.
  const named = own === r.clock.zoneId ? {} : ({ timeZoneName: "short" } as const);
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
  const host = streamHost(event);
  const name = (host && corpus.profiles[host]?.name) || corpus.profiles[event.pubkey]?.name;
  return tidy(name, 60) || null;
}

const PAY_WARNING = /\b(?:do not|don['\u2019]?t|never)\b[^.!?]{0,40}\b(?:pay|send|zap|transfer)\b/i;

/**
 * The line in which a seller says how not to pay, as they wrote it, with whether anything was left
 * out before and after: one too long for a column is cut to the words around the warning.
 */
function warningOf(event: NostrEvent): { words: string; before: boolean; after: boolean } | null {
  const line = event.content
    .split(/\n|(?<=[.!?])\s/)
    .find((text) => PAY_WARNING.test(text))
    ?.trim();
  const found = line && PAY_WARNING.exec(line);
  if (!found) return null;
  if (line.length <= LINE_CHARS) return { words: line, before: false, after: false };
  const lead = Math.max(0, found.index - LINE_CHARS / 4);
  const from = lead === 0 ? 0 : line.indexOf(" ", lead) + 1;
  const start = from > found.index ? found.index : from;
  const end = Math.max(found.index + found[0].length, start + LINE_CHARS);
  const to = end >= line.length ? line.length : Math.max(found.index + found[0].length, line.lastIndexOf(" ", end));
  return { words: line.slice(start, to), before: start > 0, after: to < line.length };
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

/** What a line may be; any other element is filled as a few words in its passage. */
const BLOCKS = "div, li, dd, td";

/** The line on a post: its title, linked, then its facts and a seller's warning. */
function lineOf(doc: Document, event: NostrEvent, r: Reading): Node[] {
  const a = doc.createElement("a");
  a.href = linksOf(r.corpus).citation(event);
  a.target = "_blank";
  a.rel = "noopener noreferrer";
  a.textContent = titleOf(event);
  const line: Node[] = [a, ...factsOf(event, r).map((fact) => doc.createTextNode(` \u00b7 ${fact}`))];
  const warning = event.kind === LISTING ? warningOf(event) : null;
  if (warning) {
    const q = doc.createElement("q");
    q.textContent = warning.words;
    line.push(doc.createTextNode(warning.before ? " \u00b7 \u2026 " : " \u00b7 "), q);
    if (warning.after) line.push(doc.createTextNode(" \u2026"));
  }
  return line;
}

/** Fills the empty `el` with the line on `event`; the element it is then set in. */
function fill(doc: Document, el: Element, event: NostrEvent, r: Reading): Element {
  let line = el;
  // A paragraph can't hold the one a line is set in.
  if (el.localName === "p") {
    line = doc.createElement("div");
    for (const { name, value } of Array.from(el.attributes)) line.setAttribute(name, value);
    el.replaceWith(line);
  }
  if (!line.matches(BLOCKS)) {
    line.append(...lineOf(doc, event, r));
    return line;
  }
  const p = doc.createElement("p");
  p.append(...lineOf(doc, event, r));
  line.append(p);
  line.classList.add("wire-item");
  return line;
}

/** How high a heading stands: a band's over a box's. */
const rankOf = (heading: Element): number =>
  heading.matches(".band-head")
    ? 2
    : heading.matches(".box-head")
      ? 4
      : Number(/^h([1-6])$/.exec(heading.localName)?.[1] ?? 5);

/** Takes `el` out, with a heading and a container it leaves with nothing. */
function drop(el: Element): void {
  const { parentElement: parent, previousElementSibling: head, nextElementSibling: next } = el;
  const wasHeading = el.matches(HEADINGS);
  el.remove();
  const bare = !next || (next.matches(HEADINGS) && head !== null && rankOf(next) <= rankOf(head));
  if (head?.matches(HEADINGS) && (bare || (wasHeading && head.matches(".kicker")))) drop(head);
  else if (parent && parent.localName !== "body" && parent.childElementCount === 0 && !parent.textContent?.trim())
    drop(parent);
}

/** Puts events that follow one another in the order they happen; any other line stays where the writer set it. */
function inOrder(lines: Map<Element, NostrEvent>): void {
  const at = (el: Element) => {
    const event = lines.get(el)!;
    return timeSpan(event)?.at ?? daySpan(event)?.first ?? 0;
  };
  for (const first of Array.from(lines.keys())) {
    if (first.previousElementSibling && lines.has(first.previousElementSibling)) continue;
    const run = [first];
    for (let el = first.nextElementSibling; el && lines.has(el); el = el.nextElementSibling) run.push(el);
    if (!run.every((el) => isEvent(lines.get(el)!))) continue;
    const place = first.ownerDocument.createComment("");
    first.before(place);
    place.after(...run.sort((a, b) => at(a) - at(b)));
    place.remove();
  }
}

/**
 * Sets each empty line of `doc` that names a stream, a listing or an event by its id. One that
 * names any other post goes, as does a second on the same one, and what they leave empty.
 */
export function setColumns(doc: Document, corpus: Corpus, clock: EditionClock, language: string | null): void {
  const r: Reading = { corpus, clock, language: language ?? "en" };
  const posts = new Map(corpusEvents(corpus).map((event) => [event.id, event]));
  const lines = new Map<Element, NostrEvent>();
  const set = new Set<string>();
  const gone: Element[] = [];
  for (const el of Array.from(doc.body.querySelectorAll(`[${POST_ATTR}]`))) {
    const id = /[0-9a-f]{64}/i.exec(el.getAttribute(POST_ATTR) ?? "")?.[0].toLowerCase() ?? "";
    el.removeAttribute(POST_ATTR);
    if (el.childElementCount > 0 || el.textContent?.trim()) continue;
    const event = posts.get(id);
    if (!event || !KINDS.has(event.kind) || set.has(id) || unusable(event, r) || el.closest("blockquote, q, figure")) {
      gone.push(el);
      continue;
    }
    set.add(id);
    lines.set(fill(doc, el, event, r), event);
  }
  gone.forEach(drop);
  inOrder(lines);
}
