/**
 * Puts right what a writer got wrong around a quote, when every word of it is right: a comma,
 * an apostrophe or an emoji its post has otherwise, quotation marks of its own around it, a
 * class or a `<span>` on it. The check (./validate) refuses each of those, and the writer often
 * can't fix them when asked, so a paper was lost over punctuation.
 *
 * It runs before the check and decides nothing: a quote is only ever given characters copied
 * from a post, and the check still reads the whole page. A quote with any word changed, added,
 * left out or moved is left as it is, to be refused.
 */
import type { Corpus } from "./corpus";
import { isQuoted, normalize, quoteText } from "./validate";

/** Combining marks are part of a word: Hindi and Arabic vowels are among them. */
const WORD = /[\p{L}\p{N}\p{M}]+/gu;
/** Fewer words than this don't say which post they are from. */
const FEWEST_WORDS = 3;

const OPENING = /^\s*[“„"«]\s*/u;
const CLOSING = /\s*[”“"»]\s*$/u;
const ANY_MARK = /[“„”"«»]/u;

/** What stands against a post's words and is part of what they say: `$12`, `-5`, `5%`, `why?` */
const BEFORE_NUMBER = /[\p{Sc}+\-−]+$/u;
const AFTER = /^(?:[%‰°\p{Sc}]+|[?!]+)/u;

const PAIRS = [
  ["“", "”"],
  ['"', '"'],
  ["«", "»"],
  ["(", ")"],
];

interface Word {
  word: string;
  start: number;
  end: number;
}

const wordsOf = (text: string): Word[] =>
  Array.from(text.matchAll(WORD), (m) => ({
    word: m[0].normalize("NFKC").toLowerCase(),
    start: m.index,
    end: m.index + m[0].length,
  }));

/** Whether `text` has words enough to say which post it is from. */
export const tellsItsPost = (text: string): boolean => wordsOf(text).length >= FEWEST_WORDS;

interface Post {
  text: string;
  words: Word[];
}

/** `text` from `start` to `end`, and the other half of a pair the cut would leave open. */
function withPairs(text: string, start: number, end: number): string {
  for (const [open, close] of PAIRS) {
    const cut = text.slice(start, end);
    const opened = cut.split(open).length - 1;
    const closed = cut.split(close).length - 1;
    const odd = open === close && opened % 2 === 1;
    const after = /^[.,;:!?…]*(.)/u.exec(text.slice(end));
    if ((odd || opened > closed) && after?.[1] === close) end += after[0].length;
    else if ((odd || closed > opened) && text[start - 1] === open) start--;
  }
  return text.slice(start, end);
}

/** The post's own characters for `said`, the same words in the same order, or null when none has them. */
function asPosted(said: string, posts: Post[]): string | null {
  const wanted = wordsOf(said).map((w) => w.word);
  if (wanted.length < FEWEST_WORDS) return null;
  for (const { text, words } of posts) {
    for (let i = 0; i + wanted.length <= words.length; i++) {
      if (!wanted.every((word, j) => words[i + j].word === word)) continue;
      const { start } = words[i];
      const { end } = words[i + wanted.length - 1];
      const before = /^\p{N}/u.test(words[i].word) ? (BEFORE_NUMBER.exec(text.slice(0, start))?.[0] ?? "") : "";
      const after = AFTER.exec(text.slice(end))?.[0] ?? "";
      return withPairs(text, start - before.length, end + after.length).replace(/\s+/g, " ");
    }
  }
  return null;
}

/** The text nodes of `quote` that hold what was said: not its attribution, not the space between tags. */
function saidIn(quote: Element): Text[] {
  const walker = quote.ownerDocument.createTreeWalker(quote, NodeFilter.SHOW_TEXT);
  const found: Text[] = [];
  while (walker.nextNode()) {
    const text = walker.currentNode as Text;
    if (text.data.trim() && !text.parentElement?.closest("cite, footer")) found.push(text);
  }
  return found;
}

/** Takes off what the check refuses on a quote and its words don't need. */
function takeOffStyling(quote: Element): void {
  for (const span of Array.from(quote.querySelectorAll("span"))) span.replaceWith(...Array.from(span.childNodes));
  for (const el of [quote, ...Array.from(quote.querySelectorAll("[class]"))]) el.removeAttribute("class");
  quote.normalize();
}

/** Takes off quotation marks around the whole of a quote: a `<q>` draws its own. */
function takeOffMarks(quote: Element): void {
  const texts = saidIn(quote);
  const first = texts[0];
  const last = texts.at(-1);
  if (!first || !last || !OPENING.test(first.data) || !CLOSING.test(last.data)) return;
  const [opened, closed] = [first.data, last.data];
  first.data = first.data.replace(OPENING, "");
  last.data = last.data.replace(CLOSING, (marks) => /\s*$/u.exec(marks)?.[0] ?? "");
  // Marks inside belong to the words: `"One" and "two"` opens and closes with them.
  if (texts.some((t) => ANY_MARK.test(t.data))) [first.data, last.data] = [opened, closed];
}

/**
 * Mends the quotes of `doc` in place, and says how many. All or nothing: a quote is changed only
 * when the check will then find it in a post, so one with a wrong word, or one never closed with
 * half the page inside it, stays exactly as its writer left it.
 */
export function mendQuotes(doc: Document, corpus: Corpus): number {
  // The desks only, as in the check: the control run is not the paper's to quote.
  const events = Object.values(corpus.desks).flat();
  const haystack = events.map((e) => normalize(e.content || ""));
  const passes = (quote: Element) => isQuoted(quoteText(quote), haystack);
  let posts: Post[] | null = null;
  let mended = 0;
  for (const quote of Array.from(doc.querySelectorAll("q, blockquote"))) {
    const copy = quote.cloneNode(true) as Element;
    takeOffStyling(copy);
    if (!passes(copy)) takeOffMarks(copy);
    if (!passes(copy)) {
      const [said, ...more] = saidIn(copy);
      posts ??= events.map((e) => ({ text: e.content || "", words: wordsOf(e.content || "") }));
      const posted = said && more.length === 0 ? asPosted(said.data, posts) : null;
      if (posted) said.data = said.data.replace(/^(\s*)[\s\S]*?(\s*)$/, (_, lead, trail) => `${lead}${posted}${trail}`);
    }
    if (!passes(copy) || copy.isEqualNode(quote)) continue;
    quote.replaceWith(copy);
    mended++;
  }
  return mended;
}

/** A post's bold, which a quote prints as asterisks: `**so**`, or half of a pair. Not a sum's `2**8`. */
const BOLD = /(?<![\p{L}\p{N}*])\*\*(?=[^\s*]|$)|(?<=[^\s*]|^)\*\*(?![\p{L}\p{N}*])/gu;

/** Takes a `<q>` that is the whole of a set-out quote away from around its words. */
function takeOffInnerQuote(quote: Element): void {
  const inner = quote.localName === "blockquote" ? quote.querySelector("q") : null;
  if (!inner || !saidIn(quote).every((text) => inner.contains(text))) return;
  inner.replaceWith(...Array.from(inner.childNodes));
  quote.normalize();
}

/**
 * Prints the quotes of `doc` without marks that aren't words: a post's `**` for bold, and
 * quotation marks around a quote that is set as one already. Whether any had them.
 *
 * After the check, which reads a quote as its post has it, and after the steps that find a
 * quote's post by its words (./sources).
 */
export function tidyQuotes(doc: Document): boolean {
  let changed = false;
  for (const quote of Array.from(doc.body.querySelectorAll("q, blockquote"))) {
    const before = quote.innerHTML;
    for (const text of saidIn(quote)) text.data = text.data.replace(BOLD, "");
    takeOffMarks(quote);
    takeOffInnerQuote(quote);
    changed ||= quote.innerHTML !== before;
  }
  return changed;
}
