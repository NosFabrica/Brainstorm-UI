/**
 * Who a printed paper's words are from. The brief has the writer cite with one word,
 * "Source", so a reader can't tell one from another, and it seldom links the people it
 * names. The app knows who wrote every post it read, so it says so here, after the check.
 *
 * Done once, when a paper is printed: only then is it known who wrote what.
 */
import type { NostrEvent } from "nostr-tools";
import { highlightAuthor, highlightUrl, type Corpus } from "./corpus";
import { shortNpub, tagValue } from "./desks";
import { BRAINSTORM_LINKS } from "./links";
import { tellsItsPost } from "./mend";
import { anyCitedEvent, corpusIndex, isQuoted, linksOf, normalize, quoteText } from "./validate";

/** The word the brief gives a citation. */
const SOURCE = /^sources?$/i;

const nameOf = (pubkey: string, corpus: Corpus) => corpus.profiles[pubkey]?.name?.trim() || shortNpub(pubkey);

const citedBy = (a: Element, corpus: Corpus) => anyCitedEvent(a.getAttribute("href") ?? "", corpus) ?? null;

const authorOf = (a: Element, corpus: Corpus) => citedBy(a, corpus)?.pubkey ?? null;

/** The site at `url`, as a reader would say it; null when it is no web address. */
function siteOf(url: string | null): string | null {
  try {
    const { protocol, hostname } = new URL(url ?? "");
    return /^https?:$/.test(protocol) ? hostname.replace(/^www\./, "") : null;
  } catch {
    return null;
  }
}

/**
 * Who the words of `event` are from. A highlight's are not its sender's: they are from the
 * author it names, else from the site it marked them on.
 */
function sourceName(event: NostrEvent, corpus: Corpus): string {
  const sender = nameOf(event.pubkey, corpus);
  if (event.kind !== 9802) return sender;
  const from = highlightAuthor(event, corpus.profiles) ?? siteOf(highlightUrl(event));
  if (from === sender) return sender;
  return from ? `${from} (marked by ${sender})` : `Marked by ${sender}`;
}

/** What may stand between two sources that are side by side: no word but "and". */
const BESIDE = /^[\s,;·+&()[\]]*(?:and)?[\s,;·+&()[\]]*$/;

/** The text between `a` and `b` when they are side by side; null when anything else parts them. */
function between(a: Element, b: Element): Text[] | null {
  const texts: Text[] = [];
  for (let node = a.nextSibling; node !== b; node = node.nextSibling) {
    if (!(node instanceof Text)) return null;
    texts.push(node);
  }
  return BESIDE.test(texts.map((t) => t.data).join("")) ? texts : null;
}

/** Names each of `run`, sources set side by side: "Sources: Luxas, TheBitcoinManual". */
function nameRun(run: { a: Element; name: string }[]): void {
  const times = new Map<string, number>();
  run.forEach(({ a, name }, i) => {
    const nth = (times.get(name) ?? 0) + 1;
    times.set(name, nth);
    a.textContent = nth > 1 ? `${name} (${nth})` : name;
    if (i === 0) return a.before("Sources: ");
    between(run[i - 1].a, a)?.forEach((text) => text.remove());
    a.before(", ");
  });
}

const WORDS = /[\p{L}\p{N}]/u;
/** What a writer may close a quote with that its post didn't. */
const CLOSING = /[\s.,;:!?\u2026]+$/;

/** The text on the page from the end of `a` to the start of `b`. */
function textBetween(a: Element, b: Element): string {
  const range = a.ownerDocument.createRange();
  range.setStartAfter(a);
  range.setEndBefore(b);
  return range.toString();
}

/**
 * The sources of `quote`: those in its own attribution, else those right after it in its own
 * paragraph, no word between. A link that isn't called a source is a name or a title, which
 * often opens the next item; one in a paragraph of its own may be the whole story's.
 */
function sourcesOf(quote: Element, links: Element[], corpus: Corpus): Element[] {
  const inside = links.filter((a) => quote.contains(a) && authorOf(a, corpus));
  if (inside.length > 0) return inside;
  const paragraph = quote.closest(PROSE);
  const run: Element[] = [];
  for (const a of links) {
    if (!paragraph?.contains(a) || quote.compareDocumentPosition(a) !== Node.DOCUMENT_POSITION_FOLLOWING) continue;
    const text = textBetween(run.at(-1) ?? quote, a);
    const beside = run.length > 0 ? BESIDE.test(text) : !WORDS.test(text);
    if (!beside || !SOURCE.test(a.textContent?.trim() ?? "") || !authorOf(a, corpus)) break;
    run.push(a);
  }
  return run;
}

/**
 * Points the source of a quote at the post its words are from, where the writer cited
 * another: the check knows some post says them, not that it is the one cited. Only a link
 * called a source that is plainly the quote's (`sourcesOf`), and only when the words tell which
 * post it is, by being in no other, or in one other by the person cited.
 *
 * It comes before every step that goes by what a passage cites: what is the reader's own
 * (./personal), the lead's picture (./layout) and who the sources are (`setSources`).
 */
export function setQuoteSources(doc: Document, corpus: Corpus): void {
  const links = Array.from(doc.body.querySelectorAll("a[href]"));
  const events = Array.from(corpusIndex(corpus).events.values());
  // Most sources are right, so a post's words are only read when a quote needs them.
  const texts = new Map<NostrEvent, string[]>();
  const textOf = (event: NostrEvent) => {
    const text = texts.get(event) ?? [normalize(event.content || "")];
    texts.set(event, text);
    return text;
  };
  const quotes = Array.from(doc.body.querySelectorAll("q, blockquote"), (quote) => ({
    quote,
    words: quoteText(quote).replace(CLOSING, ""),
    sources: sourcesOf(quote, links, corpus),
  }));
  for (const { quote, words, sources } of quotes) {
    const [source] = sources;
    if (sources.length !== 1 || !SOURCE.test(source.textContent?.trim() ?? "") || !tellsItsPost(words)) continue;
    const cited = anyCitedEvent(source.getAttribute("href") ?? "", corpus)!;
    if (isQuoted(words, textOf(cited))) continue;
    // Another quote in the paragraph, with no source of its own, may be what it is cited for.
    const paragraph = quote.closest(PROSE);
    const shared = quotes.some(
      (other) =>
        other.sources.length === 0 &&
        other.words &&
        paragraph?.contains(other.quote) &&
        isQuoted(other.words, textOf(cited)),
    );
    if (shared) continue;
    const said = events.filter((event) => isQuoted(words, textOf(event)));
    const own = said.filter((event) => event.pubkey === cited.pubkey);
    const [from] = said.length === 1 ? said : own.length === 1 ? own : [];
    if (from) source.setAttribute("href", linksOf(corpus).citation(from));
  }
}

/** The words of `text`, whatever its marks and case. */
const wordsIn = (text: string): string[] =>
  normalize(text)
    .toLowerCase()
    .match(/[\p{L}\p{N}\p{M}]+/gu) ?? [];

/** Fewer words than this are a word in passing ("the market"), not a title. */
const TITLE_WORDS = 2;

/** Whether the words of one stand together, in order, in the other. */
function sameTitle(a: string[], b: string[]): boolean {
  const [few, many] = a.length <= b.length ? [a, b] : [b, a];
  return few.length >= TITLE_WORDS && ` ${many.join(" ")} `.includes(` ${few.join(" ")} `);
}

/** Whether `event` has to do with `words`: at least half of them are its title's, its author's or its own. */
function tellsOf(event: NostrEvent, words: string[], corpus: Corpus): boolean {
  const own = new Set(wordsIn([nameOf(event.pubkey, corpus), event.content, ...event.tags.map((t) => t[1])].join(" ")));
  return words.filter((word) => own.has(word)).length * 2 >= words.length;
}

/**
 * Points a link that names a post by its title at that post, where the writer linked another:
 * the check knows a linked post was read, not that it is the one named. Only when the linked
 * post has nothing to do with the name and another has it for a title. When several do (a
 * weekly meetup), nothing says which is meant, and the name stands without a link.
 */
export function setNamedLinks(doc: Document, corpus: Corpus): void {
  const titled = Array.from(corpusIndex(corpus).events.values(), (event) => ({
    event,
    title: wordsIn(tagValue(event, "title") ?? tagValue(event, "name") ?? ""),
  }));
  for (const a of Array.from(doc.body.querySelectorAll("a[href]"))) {
    const cited = anyCitedEvent(a.getAttribute("href") ?? "", corpus);
    const words = wordsIn(a.textContent ?? "");
    if (!cited || words.length < TITLE_WORDS || tellsOf(cited, words, corpus)) continue;
    const meant = titled.filter(({ title }) => sameTitle(words, title));
    if (meant.length === 1) a.setAttribute("href", linksOf(corpus).citation(meant[0].event));
    else if (meant.length > 1) a.replaceWith(...Array.from(a.childNodes));
  }
}

/** One story: what a name must be cited in to be linked there. */
const STORY = ".story, .cell, .box, .band, .fold";
/** Where a name can be a link: a byline, and running text. */
const BYLINE = ".byline";
const PROSE = "p, li, td, dd";
/** Not the paper's own running text: headings, what someone else said, a link already. */
const NOT_PROSE =
  "a, q, blockquote, figure, h1, h2, h3, h4, h5, h6, .kicker, .dek, .note, .folio, .dateline, .forecast, [data-scores]";

const MIN_NAME = 3;
const literal = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** `name` as a word of its own, with or without the emoji and marks around it. */
function named(name: string): RegExp | null {
  const bare = name.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
  return bare.length < MIN_NAME ? null : new RegExp(`(?<![\\p{L}\\p{N}_])${literal(bare)}(?![\\p{L}\\p{N}_])`, "u");
}

/** The runs of text in `story` a name could be linked in, its bylines apart; not those of a story inside it. */
function textsOf(story: Element): Text[][] {
  const walk = story.ownerDocument.createTreeWalker(story, NodeFilter.SHOW_TEXT);
  const bylines: Text[] = [];
  const prose: Text[] = [];
  while (walk.nextNode()) {
    const text = walk.currentNode as Text;
    const el = text.parentElement!;
    if (el.closest(STORY) !== story || el.closest(NOT_PROSE)) continue;
    if (el.closest(BYLINE)) bylines.push(text);
    else if (el.closest(PROSE)) prose.push(text);
  }
  return [bylines, prose];
}

/** Links the first `word` in `texts` to `href`. */
function linkFirst(texts: Text[], word: RegExp, href: string): void {
  const at = texts.findIndex((t) => word.test(t.data));
  if (at < 0) return;
  const [name] = word.exec(texts[at].data)!;
  const found = texts[at].splitText(texts[at].data.search(word));
  const rest = found.splitText(name.length);
  const a = found.ownerDocument.createElement("a");
  a.href = href;
  a.target = "_blank";
  a.rel = "noopener noreferrer";
  a.title = `${name}\u2019s profile`;
  found.replaceWith(a);
  a.append(found);
  // What follows the link can still name someone else.
  texts.splice(at + 1, 0, rest);
}

/**
 * Links the people each story cites to their pages, in its byline and at the first place it
 * names them. A name is only text, and some are ordinary words ("Bitcoin"): one that also
 * stands in a story that cites nobody of that name is left alone, as is one two people share.
 */
function linkPeople(doc: Document, corpus: Corpus): void {
  const links = corpus.links ?? BRAINSTORM_LINKS;
  const stories = Array.from(doc.body.querySelectorAll(STORY)).map((story) => {
    const cited = new Set<string>();
    const linked = new Set<string>();
    for (const a of Array.from(story.querySelectorAll("a[href]"))) {
      if (a.closest(STORY) !== story) continue;
      const author = authorOf(a, corpus);
      if (author) cited.add(author);
      const person = links.profiled(a.getAttribute("href") ?? "");
      if (person) linked.add(person);
    }
    return { cited, linked, texts: textsOf(story) };
  });

  const byName = new Map<string, Set<string>>();
  for (const pubkey of new Set(stories.flatMap((s) => Array.from(s.cited)))) {
    const name = corpus.profiles[pubkey]?.name?.trim();
    const pattern = name ? named(name)?.source : undefined;
    if (pattern) byName.set(pattern, (byName.get(pattern) ?? new Set()).add(pubkey));
  }
  // The longest first: "Bitcoin Adam" before "Adam".
  for (const [pattern, pubkeys] of Array.from(byName).sort(([a], [b]) => b.length - a.length)) {
    const [pubkey] = pubkeys;
    const word = new RegExp(pattern, "u");
    const elsewhere = stories.some((s) => !s.cited.has(pubkey) && s.texts.flat().some((t) => word.test(t.data)));
    if (pubkeys.size > 1 || elsewhere) continue;
    for (const { cited, linked, texts } of stories) {
      if (!cited.has(pubkey) || linked.has(pubkey)) continue;
      for (const run of texts) linkFirst(run, word, links.profile(pubkey));
    }
  }
}

/** Says who the sources of `doc` are, and links the people it names, from the `corpus` it was printed from. */
export function setSources(doc: Document, corpus: Corpus): void {
  // First, while every citation still stands where the writer set it.
  linkPeople(doc, corpus);
  const runs: { a: Element; name: string }[][] = [];
  for (const a of Array.from(doc.body.querySelectorAll("a[href]"))) {
    const event = SOURCE.test(a.textContent?.trim() ?? "") ? citedBy(a, corpus) : null;
    if (!event) continue;
    const source = { a, name: sourceName(event, corpus) };
    const last = runs.at(-1);
    if (last && between(last.at(-1)!.a, a)) last.push(source);
    else runs.push([source]);
  }
  for (const run of runs) {
    if (run.length > 1) nameRun(run);
    else run[0].a.setAttribute("title", run[0].name);
  }
}
