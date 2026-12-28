/**
 * Finding the instructions that bear on what someone said (docs/agents/assistant-instructions.md),
 * in the browser, with no model: a keyword search over each instruction's summary, its asks and
 * its id. Before a turn's first call the best few are told to the model (lib/assistant/guide);
 * after it, the model can look for more (`find_instructions`) and read one whole (`read_instruction`).
 *
 * Only the instructions read when asked about are searched: those told on every call are told.
 * An instruction is found only where all of its tools are offered.
 */
import type { Instruction, InstructionMeta } from "./format";

/** Words that say nothing of what an instruction is for. */
const STOP = new Set(
  (
    "a an and are as at be but by can could do does for from has have how i if in into is it its me my of on or " +
    "our please show so than that the their them then there these they this to us was we what when where which " +
    "who why will with would you your about tell give get want see let make just some any all"
  ).split(" "),
);

/** A word as it is matched: lowercase, and the commonest endings off, so "hashtags" finds "hashtag". */
function stem(word: string): string {
  if (word.length > 5 && word.endsWith("ing")) return word.slice(0, -3);
  if (word.length > 4 && word.endsWith("ies")) return `${word.slice(0, -3)}y`;
  if (word.length > 4 && word.endsWith("ed")) return word.slice(0, -2);
  if (word.length >= 3 && word.endsWith("s") && !word.endsWith("ss")) return word.slice(0, -1);
  return word;
}

export function terms(text: string): string[] {
  return (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter((w) => !STOP.has(w)).map(stem);
}

/** An instruction as it is searched: its words by where they are, weighed by how much they say. */
interface Searched {
  meta: InstructionMeta;
  asks: Set<string>;
  summary: Set<string>;
  id: Set<string>;
}

/** What the search found, best first, and how well it matched. */
export interface Found {
  meta: InstructionMeta;
  score: number;
}

/** A word in what it's asked by says most; in its summary, less; in its id, least. */
const WEIGHTS = { asks: 3, summary: 2, id: 1 } as const;
/**
 * Below this, a match is a word in common, not an instruction for what was said. A word's rarity is
 * counted against the most a word can have in this library, so the bar is the same however many
 * instructions are offered: a word only one instruction asks by clears it, as does one only its
 * summary says; a word only its id has, or one many share, does not.
 */
export const FOUND_LEAST = 1.5;

/** The instructions a search can find: the ones read when asked about. */
export interface Library {
  /** Every one there is to find, in id order. */
  readonly all: readonly InstructionMeta[];
  /** The best of them for what was said, at most `most`, best first. */
  find: (said: string, most?: number) => Found[];
  /** One whole, by id. Undefined for one that isn't in the library. */
  read: (id: string) => Promise<Instruction | undefined>;
}

export function libraryOf(
  instructions: readonly InstructionMeta[],
  read: (id: string) => Promise<Instruction | undefined>,
): Library {
  const searched: Searched[] = instructions.map((meta) => ({
    meta,
    asks: new Set(meta.asks.flatMap(terms)),
    summary: new Set(terms(meta.summary)),
    id: new Set(terms(meta.id.replace(/[.-]/g, " "))),
  }));
  // A word most instructions have tells them apart least.
  const seen = new Map<string, number>();
  for (const s of searched)
    for (const word of new Set([...s.asks, ...s.summary, ...s.id])) seen.set(word, (seen.get(word) ?? 0) + 1);
  const rarest = Math.log(1 + searched.length);
  const rarity = (word: string) => Math.log(1 + searched.length / (seen.get(word) ?? searched.length)) / rarest;
  const ids = new Set(instructions.map((i) => i.id));
  return {
    all: instructions,
    find: (said, most = 3) => {
      const words = [...new Set(terms(said))];
      if (!words.length) return [];
      return searched
        .map((s) => ({
          meta: s.meta,
          score: words.reduce((n, w) => {
            const weight = s.asks.has(w)
              ? WEIGHTS.asks
              : s.summary.has(w)
                ? WEIGHTS.summary
                : s.id.has(w)
                  ? WEIGHTS.id
                  : 0;
            return n + weight * rarity(w);
          }, 0),
        }))
        .filter((f) => f.score >= FOUND_LEAST)
        .sort((a, b) => b.score - a.score || a.meta.id.localeCompare(b.meta.id))
        .slice(0, most);
    },
    read: async (id) => (ids.has(id.trim()) ? read(id.trim()) : undefined),
  };
}
