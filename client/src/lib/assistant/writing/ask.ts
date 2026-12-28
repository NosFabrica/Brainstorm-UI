/**
 * Asking before drafting: where a person gave a subject and nothing to say about it, a model fills
 * the post itself, with opinions and feelings nobody told it. A drafting tool hands its new draft to
 * `TurnContext.toAsk` first, and answers with what comes back in place of drafting.
 *
 * In code, and not in an instruction: told to ask, the house model asked one time in six, and
 * asked about posts it had been told enough for.
 */
import { heardIn } from "@/lib/assistant/writing/heard";
import { isUnspaced, lengthOf, wordsIn } from "@/lib/assistant/writing/words";
import type { AgentMessage } from "@/lib/assistant/types";

/** What a text is made of, to compare: its words, and of an unspaced script each two characters running, as one says little. */
const termsIn = (text: string) =>
  wordsIn(text).flatMap(({ word, to }, i, all) => {
    if (!isUnspaced(word)) return [word];
    const next = all[i + 1];
    return next?.at === to && isUnspaced(next.word) ? [word + next.word] : [];
  });

/** Times as long as what they asked with, and of its words how many are nowhere in the conversation: then it is the model's own. */
const LONGER = 2.5;
const NEW_SHARE = 0.55;
/** Words a draft may be of whatever it was asked with: a line is easily read over. */
const A_LINE = 15;

/**
 * Whether a draft says far more than the person gave to say: it is much longer than what they asked
 * with, and most of its words were never said or read. Its length alone doesn't tell ("write that
 * up", after an hour's talk), nor its words (a translation's are all new).
 */
export function mostlyMadeUp(draft: string, asked: string, heard: string): boolean {
  if (lengthOf(wordsIn(draft)) <= Math.max(A_LINE, LONGER * lengthOf(wordsIn(asked)))) return false;
  const known = new Set(termsIn(`${asked}\n${heard}`));
  const words = new Set(termsIn(draft));
  return [...words].filter((word) => !known.has(word)).length > NEW_SHARE * words.size;
}

/** What a tool answers a first draft with that says far more than the person gave to say. */
const NOTHING_TO_SAY =
  "Nothing was drafted: most of this is yours, under their name. If all they gave is a subject, ask them what they want to say about it, in one short question, and end there. If they did tell you what to say, or to write it without asking, draft it again with only that: no longer than what they gave takes, and nothing about them that they didn't say.";

/** The marks a question ends with, in the scripts that have their own. */
const ASKING = /[?？؟\u037e]/;

/** What to answer in place of drafting, or null to go on and draft. */
export type ToAsk = (texts: string[]) => string | null;

/**
 * One turn's. Null once an answer's drafts were held, as they may have said to write it without asking, and
 * where the chat has just asked them something: what they said to that is what there is.
 * `heard`: the conversation; `told`: what the screen says.
 */
export function openAsk(heard: () => AgentMessage[], told: () => string[]): ToAsk {
  /** How long the conversation was at the answer whose drafts were held. */
  let held: number | null = null;
  return (texts) => {
    const all = heard();
    const now = all.findLastIndex((m) => m.role === "user");
    const said = all[now]?.role === "user" ? all[now].text : "";
    const before = all.slice(0, now).findLast((m) => m.role === "assistant" && m.text);
    if (held !== null && held !== all.length) return null;
    if (before?.role === "assistant" && ASKING.test(before.text ?? "")) return null;
    const known = all.map((m) => (m.role === "tool" ? "" : m.text)).join("\n");
    if (!mostlyMadeUp(texts.join("\n"), said, [known, heardIn(all).read, ...told()].join("\n"))) return null;
    held = all.length;
    return NOTHING_TO_SAY;
  };
}
