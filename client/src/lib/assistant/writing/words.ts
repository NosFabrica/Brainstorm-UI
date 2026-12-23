/** A text as its words, wherever they are written: what the check and the asking compare by. */

/** The scripts that don't space their words. */
const RUNNING =
  "[\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}ー\\p{Script=Thai}\\p{Script=Lao}\\p{Script=Khmer}]";
const UNSPACED = new RegExp(`^${RUNNING}$`, "u");
/** A word with the marks written on its letters, or one character of such a script, beside a word or not. */
const LETTER = `(?:(?!${RUNNING})[\\p{L}\\p{N}\\p{M}])`;
const WORD = new RegExp(`${RUNNING}|${LETTER}+(?:['’]${LETTER}+)?`, "gu");
/** How much of a word one unspaced character is. */
const OF_A_WORD = 0.4;

export interface Word {
  at: number;
  to: number;
  word: string;
}

export const isUnspaced = (word: string) => UNSPACED.test(word);

export const wordsIn = (text: string): Word[] =>
  [...text.matchAll(WORD)].map((m) => ({
    at: m.index,
    to: m.index + m[0].length,
    word: m[0].toLowerCase().replace("’", "'"),
  }));
/** How long it is, in words: an unspaced script's characters count for part of one. */
export const lengthOf = (words: Word[]) => words.reduce((n, { word }) => n + (isUnspaced(word) ? OF_A_WORD : 1), 0);
