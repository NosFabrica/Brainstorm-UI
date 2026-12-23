/**
 * What a reply offers to choose from, read out of its words, to be shown as buttons and picked by
 * number. The model is told how to write them (brainstorm-assistant-skills/core/choosing.md), and
 * what it writes in its own way is read too: a person's own model may be any, and heed as little.
 *
 * In the reply's words and not a tool: a tool's call is another call to the model before the person
 * has anything to press, and words read the same whichever model wrote them.
 */
export interface Choice {
  /** What it is. */
  label: string;
  /** What it means, where that was said. */
  about?: string;
  /** What the person says by picking it. */
  says: string;
}

export interface Choices {
  /** What the reply says before it asks. */
  before: string;
  /** What it asks. */
  asks: string;
  options: Choice[];
}

const OPTIONS_MOST = 9;
/** Longer than this, a line is something told and not something to pick. */
const OPTION_LONGEST = 400;
/** What is asked is short: past this, the reply went on to something else. */
const ASKS_LONGEST = 200;
const LABEL_LONGEST = 80;

const ITEM = /^\s{0,3}(?:(\d{1,2})[.)]|[-*•])\s+(.+)$/;
const QUESTION = /[^.!?？؟\n]*[?？؟]/g;
/** Asks for one of several. A list that isn't numbered needs it said. */
const ASKS_WHICH =
  /\b(?:which|pick|choose|prefer|rather|either|what (?:would|should|do you (?:want|need))|how (?:would|should|do you want))\b/i;
/** Asks for one with no question mark: "Pick one:". */
const TELLS_TO_PICK = /\b(?:pick|choose) (?:one|from|between|a|an|the|which)\b/i;
/** A yes or no, or an opinion, after a list of something else. */
const ASKS_ELSE =
  /^\W*(?:does|did|do|is|are|was|were|has|have|can|could|want|any|anything|make|sound|look|ok|okay|ready|shall|what do you think|how (?:does|do|did))\b/i;

function asksToChoose(words: string, numbered: boolean): boolean {
  if (TELLS_TO_PICK.test(words)) return true;
  const questions = words.match(QUESTION) ?? [];
  return questions.some((q) => ASKS_WHICH.test(q) || (numbered && !ASKS_ELSE.test(q)));
}

function choiceOf(line: string): Choice {
  const words = line.replace(/\*\*|__/g, "").trim();
  const named = /^(.+?)(?::\s+|\s+[—–-]\s+)(.+)$/.exec(words);
  if (named && named[1].length <= LABEL_LONGEST) return { label: named[1], about: named[2], says: named[1] };
  const sentence = /^(.+?[.!])\s+(.+)$/.exec(words);
  return sentence ? { label: sentence[1], about: sentence[2], says: sentence[1] } : { label: words, says: words };
}

/** The choices a reply ends on; null where it offers none. */
export function choicesIn(reply: string): Choices | null {
  if (reply.includes("```")) return null;
  const lines = reply.trim().split("\n");
  // Its last list, from the end: what follows it, then its lines up to where it began.
  const last = lines.findLastIndex((line) => ITEM.test(line));
  if (last < 0) return null;
  const numbered = !!ITEM.exec(lines[last])?.[1];
  const items: { at: number; text: string }[] = [];
  let end = last + 1;
  // A line broken in two goes on indented.
  while (end < lines.length && /^\s{2,}\S/.test(lines[end])) end++;
  let more = lines.slice(last + 1, end);
  for (let at = last; at >= 0; at--) {
    const item = ITEM.exec(lines[at]);
    if (item && !!item[1] === numbered) {
      items.unshift({ at, text: [item[2], ...more.map((l) => l.trim())].join(" ").trim() });
      more = [];
    } else if (/^\s{2,}\S/.test(lines[at])) more.unshift(lines[at]);
    else if (lines[at].trim()) break;
  }
  const options = items.map((item) => item.text);
  if (options.length < 2 || options.length > OPTIONS_MOST || options.some((o) => o.length > OPTION_LONGEST))
    return null;
  if (numbered && items.some((item, i) => Number(ITEM.exec(lines[item.at])?.[1]) !== i + 1)) return null;

  const after = lines.slice(end).join("\n").trim();
  if (after.length > ASKS_LONGEST) return null;
  const told = lines.slice(0, items[0].at).join("\n").trim();
  const read = options.map(choiceOf);
  const choices = read.map((choice, i) =>
    read.some((other, j) => j !== i && other.says === choice.says) ? { ...choice, says: options[i] } : choice,
  );
  if (asksToChoose(after, numbered)) return { before: told, asks: after, options: choices };
  // Asked before them: in the last line there.
  const cut = told.lastIndexOf("\n") + 1;
  const asked = told.slice(cut);
  if (after || !asksToChoose(asked, numbered)) return null;
  // A line that says more than the question stays with what came before it, but for the question.
  const question = asked.length > ASKS_LONGEST ? (asked.match(QUESTION)?.at(-1)?.trim() ?? asked) : asked;
  return {
    before: told.slice(0, told.length - question.length).trim(),
    asks: question.replace(/\*\*|__/g, ""),
    options: choices,
  };
}

/** Which of so many choices a number typed alone picks; -1 for none. */
export function pickedBy(said: string, count: number): number {
  const number = /^\s*(?:option\s*|#)?(\d)[.)]?\s*$/i.exec(said)?.[1];
  return number && Number(number) >= 1 && Number(number) <= count ? Number(number) - 1 : -1;
}
