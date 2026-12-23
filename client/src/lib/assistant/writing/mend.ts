/**
 * Putting right what ./check saw in a draft, and nothing else. The draft is held as the pieces that
 * stay and the sentences that were flagged; a model gives new words for those by their number, and
 * no answer of its own can reach the rest. New words that would lose something, or bring in
 * something nobody gave, are not taken: the sentence stands as it was.
 */
import { passagesToMend, type Against } from "./check";

/** One flagged sentence, as the model is asked about it. */
export interface Asked {
  n: number;
  says: string;
  why: string;
}

export interface Mend {
  asked: Asked[];
  /** Takes new words for the sentences named, each once: the texts as they then stand, and those kept, with why. */
  put(changes: { n: number; say: string }[]): { texts: string[]; kept: { n: number; why: string }[] };
}

/** A piece of a text: one that stays, or a flagged sentence (`n`). */
interface Piece {
  words: string;
  n?: number;
}

/** What has to be there after as before, and none other: links, addresses, names, hashtags. */
const FIXED = /(?:https?:\/\/|nostr:|www\.)[^\s)\]]+|(?<![\p{L}\p{N}_])[@#][\p{L}\p{N}_]+/giu;
const fixedIn = (text: string) =>
  (text.match(FIXED) ?? []).map((f) => f.replace(/[.,!?;:]+$/, "").toLowerCase()).sort();

/** How much longer than what they replace new words may be: a sentence said plainer, not a paragraph. */
const roomFor = (was: string) => was.length * 1.5 + 60;

/** Why new words can't take a sentence's place, or null where they can. */
function refusal(was: string, say: string, against: Against, names: readonly string[]): string | null {
  const [before, after] = [fixedIn(was), fixedIn(say)];
  // One that nobody said or was read is the draft's own, and may go.
  const known = fixedIn(`${against.said}\n${against.read}`);
  const tagged = names.some((name) => was.includes(`@${name}`) && !say.includes(`@${name}`));
  if (tagged || before.some((f) => known.includes(f) && !after.includes(f)))
    return "it has a link, a name or a hashtag that the new words lose";
  if (after.some((f) => !before.includes(f))) return "the new words have a link, a name or a hashtag it didn't";
  if (say.length > roomFor(was)) return "the new words say much more than it did";
  if (say && passagesToMend(say, against).length) return "the same can be said of the new words";
  return null;
}

/** The sentences of a text, near enough to compare: with the marks that end them. */
const sentences = (text: string) =>
  text
    .match(/[^.!?。！？\n]+[.!?。！？]*/gu)
    ?.map((s) => s.trim())
    .filter(Boolean) ?? [];

/** New words without the sentences beside them said over: a model gives those too, to say where its own go. */
function alone(say: string, before = "", after = ""): string {
  const [had, has] = [sentences(before), sentences(after)];
  let words = say;
  for (let n = Math.min(has.length, sentences(words).length); n > 0; n--) {
    const all = sentences(words);
    if (all.slice(-n).join("\n") !== has.slice(0, n).join("\n")) continue;
    words = words.slice(0, words.lastIndexOf(all[all.length - n]));
    break;
  }
  for (let n = Math.min(had.length, sentences(words).length); n > 0; n--) {
    const all = sentences(words);
    if (all.slice(0, n).join("\n") !== had.slice(-n).join("\n")) continue;
    const last = all[n - 1];
    words = words.slice(words.indexOf(last) + last.length);
    break;
  }
  return words.trim();
}

/** Takes a sentence out of its text (`at`), with the space it leaves behind, and joins what it stood between. */
function takeOut(pieces: Piece[], at: number) {
  pieces.splice(at, 1);
  const [before, after] = [pieces[at - 1] as Piece | undefined, pieces[at] as Piece | undefined];
  // Only the text's own first and last piece are its start and its end: between two sentences there may be a space alone.
  const starts = !before || /\n[ \t]*$/.test(before.words) || (at === 1 && !before.words.trim());
  const ends = !after || (at === pieces.length - 1 && !after.words.trim());
  const alone = ends || /^[ \t]*\n/.test(after!.words);
  // Alone after a list's or a heading's mark, the mark goes too.
  const mark = before && /(?:^|\n)[ \t]*(?:[-*•>]|#{1,6}|\p{Nd}+[.)])[ \t]+$/u.exec(before.words);
  if (before && mark && alone) before.words = before.words.slice(0, mark.index + (mark[0].startsWith("\n") ? 1 : 0));
  if (ends) {
    if (after) after.words = "";
    if (before && before.n === undefined) before.words = before.words.trimEnd();
  } else if (starts || mark) after!.words = after!.words.replace(alone ? /^\s+/ : /^[ \t]+/, "");
  else {
    after!.words = after!.words.replace(/^[ \t]+/, "");
    if (before && alone) before.words = before.words.replace(/[ \t]+$/, "");
  }
  if (before && after && before.n === undefined && after.n === undefined) {
    before.words += after.words;
    pieces.splice(at, 1);
  }
}

/** `names`: people it tags, whose names have to stay whole ("Ana Costa"). */
export function openMend(texts: string[], against: Against, names: readonly string[] = []): Mend | null {
  let n = 0;
  const asked: Asked[] = [];
  const held: Piece[][] = texts.map((text) => {
    const pieces: Piece[] = [];
    let at = 0;
    for (const passage of passagesToMend(text, against)) {
      const says = text.slice(passage.at, passage.to);
      if (passage.at > at) pieces.push({ words: text.slice(at, passage.at) });
      pieces.push({ words: says, n: ++n });
      asked.push({ n, says, why: passage.whys.join("; ") });
      at = passage.to;
    }
    if (at < text.length) pieces.push({ words: text.slice(at) });
    return pieces;
  });
  if (!asked.length) return null;
  const said = (pieces: Piece[]) => pieces.map((p) => p.words).join("");

  return {
    asked,
    put(changes) {
      const kept: { n: number; why: string }[] = [];
      for (const { n: which, say } of changes) {
        const pieces = held.find((all) => all.some((p) => p.n === which));
        const at = pieces?.findIndex((p) => p.n === which) ?? -1;
        if (!pieces || at < 0) {
          kept.push({ n: which, why: "there is none by that number still to change" });
          continue;
        }
        const piece = pieces[at];
        const words = alone(say.trim(), pieces[at - 1]?.words, pieces[at + 1]?.words);
        const why = refusal(piece.words, words, against, names);
        const last = !words && !pieces.some((p, i) => i !== at && /[\p{L}\p{N}]/u.test(p.words));
        const no = why ?? (last ? "without it there would be nothing left" : null);
        // Asked for once, whatever came of it.
        delete piece.n;
        if (no) kept.push({ n: which, why: no });
        else if (words) piece.words = words;
        else takeOut(pieces, at);
      }
      return { texts: held.map(said), kept };
    },
  };
}
