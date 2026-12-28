/**
 * What code can see in a draft before its writer does (./mend puts it right): a number nobody gave,
 * a stretch of an older post or article of theirs, the shapes models lean on and people seldom write, and a
 * dash they don't use. Each is a `Look` of its own in `LOOKS`: take one out, or add one, there.
 *
 * It names no more than it can tell. Made-up feelings and opinions have no mark code could find; and
 * a list of words "only a model uses" isn't here, as people were found to use nearly all of them as often.
 */
import { lengthOf, wordsIn } from "@/lib/assistant/writing/words";

/** What a draft is held to. */
export interface Against {
  /** What the person said in the conversation, and any words of theirs being changed. */
  said: string;
  /** What was read in it: posts, articles, search results. */
  read: string;
  /** Older posts of theirs, as the model was shown them for how they write. */
  mine: readonly string[];
  /** Articles they published, the same. */
  articles?: readonly string[];
  /** The draft is an article. */
  article?: boolean;
}

/** One thing seen: where, and what the model is told of it. */
export interface Fault {
  at: number;
  to: number;
  why: string;
}

export type Look = (draft: string, against: Against) => Fault[];

/** A stretch to put right: whole sentences, and all that was seen in them. */
export interface Passage {
  at: number;
  to: number;
  whys: string[];
}

/** Passages named of one draft, at most: past that the model is writing it again. */
const PASSAGES_MOST = 8;

/** The same text with what matches gone and every place in it kept. */
const without = (text: string, what: RegExp) => text.replace(what, (m) => " ".repeat(m.length));

// Numbers.

const NUMBER =
  /(?<!\p{Nd})\p{Nd}+(?:[.,:]\p{Nd}+)*(?:\s?(?:(?:am|pm|a\.m\.|p\.m\.|k|m|thousand|million|uhr|h)(?![\p{L}\p{N}])|時(?!間)))?/giu;
const LINKS = /(?:https?:\/\/|nostr:|www\.)\S+/giu;
const TAGS_AND_NAMES = /(?<![\p{L}\p{N}_])[@#][\p{L}\p{N}_]+/gu;
/** "1." before a line of a list; "2/5" where a thread's post says which it is. */
const MARKS = [/^[ \t]*\p{Nd}+[.)](?=\s)/gmu, /^\s*\(?\p{Nd}+\/\p{Nd}*\)?(?=\s)/u, /\(?\p{Nd}+\/\p{Nd}+\)?\s*$/u];
const IN_WORDS = "zero one two three four five six seven eight nine ten eleven twelve".split(" ");

/** Said without a number as often as with one: a month ago, both, twice, half. */
const SMALL = /^[12]$/;

/** A digit of any script as 0 to 9: each script has its ten in a row. */
const digit = (one: string) => {
  let n = 0;
  while (/\p{Nd}/u.test(String.fromCodePoint(one.codePointAt(0)! - n - 1))) n++;
  return String(n % 10);
};
const inPlainDigits = (number: string) => number.normalize("NFKC").replace(/(?!\d)\p{Nd}/gu, digit);

/** Every number one could be another way of saying: 7pm is 7 and 19, 5k is 5000. */
function meant(number: string): string[] {
  const [, digits, after = ""] = /^([\d.,:]+)\s*(.*)$/s.exec(inPlainDigits(number).toLowerCase()) ?? [];
  if (!digits) return [];
  // As it stands too: an address or a version is no number, and the same said again is the same.
  const all = new Set([digits]);
  const add = (n: number) => void (Number.isFinite(n) && all.add(String(n)));
  const [hour, minutes] = digits.split(":");
  if (minutes !== undefined) {
    const late = after.startsWith("p") && +hour < 12 ? +hour + 12 : +hour;
    for (const h of [late, late % 12 || 12]) {
      all.add(`${h}:${minutes}`);
      if (/^0+$/.test(minutes)) add(h);
    }
    return [...all];
  }
  // One separator with three digits after it may be of thousands or of decimals.
  const ways = [
    ...(/^\d{1,3}(?:[.,]\d{3})+$/.test(digits) ? [digits.replace(/[.,]/g, "")] : []),
    // With both, the last is of decimals.
    ...(/^\d{1,3}(?:([.,])\d{3})+(?!\1)[.,]\d+$/.test(digits)
      ? [digits.replace(/[.,](?=.*[.,])/g, "").replace(",", ".")]
      : []),
    digits.replace(",", "."),
  ];
  for (const way of ways) {
    add(+way);
    if (/^(k|thousand)/.test(after)) add(+way * 1e3);
    if (/^(m$|million)/.test(after)) add(+way * 1e6);
    if (/^p/.test(after)) add((+way % 12) + 12);
    if (/^(時|uhr|h)/.test(after) && +way > 12 && +way < 24) add(+way - 12);
  }
  // A date with dots: its parts.
  if (/^\d+\.\d+\.\d+$/.test(digits)) digits.split(".").forEach((part) => add(+part));
  return [...all];
}

const numbers: Look = (draft, { said, read }) => {
  const known = `${said}\n${read}`;
  const given = new Set([...known.matchAll(NUMBER)].flatMap(([n]) => meant(n)));
  IN_WORDS.forEach((word, n) => new RegExp(`\\b${word}\\b`, "i").test(known) && given.add(String(n)));
  const plain = [LINKS, TAGS_AND_NAMES, ...MARKS].reduce(without, draft);
  return [...plain.matchAll(NUMBER)]
    .filter(([n]) => !SMALL.test(inPlainDigits(n)) && !meant(n).some((one) => given.has(one)))
    .map((m) => ({ at: m.index, to: m.index + m[0].length, why: `nobody gave the number ${m[0].trim()}` }));
};

// What they published before.

/** Words in a row that say it was copied. */
const RUN = 6;

const spaced = (words: { word: string }[]) => ` ${words.map((w) => w.word).join(" ")} `;

/** Older texts as their words, each once: one may have been read twice, and cut short ("…") at another place. */
function apart(mine: readonly string[]): string[] {
  const posts = mine.map((post) => {
    const words = wordsIn(post);
    // A cut may have gone through its last word.
    return { all: spaced(words), sure: post.endsWith("…") ? spaced(words.slice(0, -1)) : null };
  });
  return posts
    .filter(
      ({ all, sure }, i) =>
        !posts.some(
          (other, j) =>
            (other.all === all && j < i) ||
            (sure && other.all !== all && other.all.length >= all.length && other.all.startsWith(sure)),
        ),
    )
    .map(({ all }) => all);
}

const copied: Look = (draft, { said, read, mine, articles = [] }) => {
  if (!mine.length && !articles.length) return [];
  const words = wordsIn(draft);
  const weight = (from: number, to: number) => lengthOf(words.slice(from, to));
  const older = [apart(mine), apart(articles)];
  const known = spaced(wordsIn(`${said}\n${read}`));
  const faults: Fault[] = [];
  for (let from = 0; from < words.length; from++) {
    let to = from;
    while (to < words.length && weight(from, to) < RUN - 1e-9) to++;
    if (weight(from, to) < RUN - 1e-9) break;
    const run = spaced(words.slice(from, to));
    // In two posts of theirs, or two articles, it is something they say, not something they said once.
    // In one of each it may be the article and the post that told of it.
    const found = older.map((texts) => texts.filter((text) => text.includes(run)));
    const source = found.flat()[0];
    if (!source || found.some((texts) => texts.length > 1) || known.includes(run)) continue;
    while (to < words.length && source.includes(spaced(words.slice(from, to + 1)))) to++;
    faults.push({
      at: words[from].at,
      to: words[to - 1].to,
      why: "this is from something they published before, not from what they said now",
    });
    from = to - 1;
  }
  return faults;
};

// The shapes models lean on. English only: another language's are not seen.

const ISNT =
  "(?:(?:it|that|this|there|these|they)(?:['’]s|['’]re| is| are| was| were)? not|(?:is|are|was|were)(?: not|n['’]t))";
const IT_IS = "(?:it|that|this|they)(?:['’]s|['’]re| is| are| was| were)";
const SHAPES = [
  // "It's not A, it's B" and "It isn't A. It's B."
  new RegExp(`\\b${ISNT} [^.!?;:,\\n]{1,70}(?:[;:,—–]|\\s-|[.!])\\s*${IT_IS}\\b[^.!?\\n]*`, "giu"),
  // "A. Not B."
  /(?<=[.!?]\s+)Not (?!sure|bad|yet|now|really|great|long|much|any|many|only|even|to\b)[^.!?\n]{1,60}[.!?]/gu,
  // "No A. No B."
  /(?<=^|[.!?]\s+)No [^.!?\n]{1,40}[.!?,] [Nn]o [^.!?\n]*/gmu,
  // "That's the whole point."
  /\b(?:that|this|it|which)(?:['’]s| is) the (?:whole |entire )?point\b/giu,
];
/** Words of one that, said by them, make it theirs. */
const THEIRS = 4;

const shapes: Look = (draft, { said }) => {
  const known = spaced(wordsIn(said));
  return SHAPES.flatMap((shape) => [...draft.matchAll(shape)])
    .filter(([m]) => !known.includes(spaced(wordsIn(m).slice(0, THEIRS))))
    .map((m) => ({
      at: m.index,
      to: m.index + m[0].length,
      why: "it says what a thing isn't, or that there is a point: say only what is so",
    }));
};

/** What they published of the draft's own kind; with none of it, of the other. */
const alike = ({ mine, articles = [], article }: Against) => {
  const [own, other] = article ? [articles, mine] : [mine, articles];
  return own.length ? own : other;
};

const dashes: Look = (draft, against) =>
  [against.said, ...alike(against)].some((text) => text.includes("—"))
    ? []
    : [...draft.matchAll(/—/g)].map((m) => ({ at: m.index, to: m.index + 1, why: "they don't write dashes like —" }));

export const LOOKS: readonly Look[] = [numbers, copied, shapes, dashes];

/** Quotations in a draft, of what was in fact said or read: other people's words, and left as they are. */
function quoted(draft: string, { said, read }: Against): { at: number; to: number }[] {
  const known = spaced(wordsIn(`${said}\n${read}`));
  return [...draft.matchAll(/"[^"\n]+"|“[^”\n]+”|«[^»\n]+»|「[^」\n]+」|^>.*$/gmu)]
    .filter(([m]) => known.includes(spaced(wordsIn(m))))
    .map((m) => ({ at: m.index, to: m.index + m[0].length }));
}

/** Where each sentence is, without a list's or a heading's mark before it or the space after. */
function sentencesOf(draft: string): { at: number; to: number }[] {
  return [...draft.matchAll(/[^\n]+?(?:[.!?…]+["”’)\]]*(?=\s|$)|[。！？]+[」）]*|(?=\n)|$)/gu)].flatMap((m) => {
    const lead = /^\s*(?:(?:[-*•>]|#{1,6}|\p{Nd}+[.)])\s+)*/u.exec(m[0])![0].length;
    const at = m.index + lead;
    const to = m.index + m[0].trimEnd().length;
    return to > at ? [{ at, to }] : [];
  });
}

/** What to put right in a draft: the sentences something was seen in, in order. Empty where nothing was. */
export function passagesToMend(draft: string, against: Against): Passage[] {
  const quotes = quoted(draft, against);
  const faults = LOOKS.flatMap((look) => look(draft, against))
    .filter((f) => !quotes.some((q) => q.at <= f.at && f.to <= q.to))
    .sort((a, b) => a.at - b.at);
  if (!faults.length) return [];
  const sentences = sentencesOf(draft);
  const passages: Passage[] = [];
  for (const fault of faults) {
    const within = sentences.filter((s) => s.at < fault.to && fault.at < s.to);
    const at = within[0]?.at ?? fault.at;
    const to = within[within.length - 1]?.to ?? fault.to;
    const last = passages[passages.length - 1];
    if (last && at < last.to) {
      last.to = Math.max(last.to, to);
      if (!last.whys.includes(fault.why)) last.whys.push(fault.why);
    } else passages.push({ at, to, whys: [fault.why] });
  }
  return passages.slice(0, PASSAGES_MOST);
}
