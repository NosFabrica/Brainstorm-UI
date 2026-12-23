/**
 * A post written out in the reply, where the person has nothing to publish it from: a model shown how
 * they write does it now and then. It is held as a claim is (lib/assistant/claims): told once, the
 * model drafts it, and where it was an answer after all the reply stands.
 *
 * Seen by what it says over: a post made from their words has much of them in runs, and an answer or
 * a question about them hardly any. What they asked in another language than it is written in isn't seen.
 */
import type { Claim } from "@/lib/assistant/claims";
import { lengthOf, wordsIn } from "@/lib/assistant/writing/words";

/** Words in a row that are a run of theirs. */
const RUN = 3;
/** Of their runs, how many a reply has that is made from them. Of 250 replies, posts had .25 to .9 and answers .2 at most. */
const SHARE = 0.25;
/** Words they have to have said for it to tell: of a short ask, any answer repeats much. */
const ENOUGH = 12;

/** Every run of a text, each from a word on until it is long enough. */
function runsOf(text: string): Set<string> {
  const words = wordsIn(text);
  const runs = new Set<string>();
  for (let from = 0, to = 0; from < words.length; from++) {
    to = Math.max(to, from);
    while (to < words.length && lengthOf(words.slice(from, to)) < RUN - 1e-9) to++;
    if (lengthOf(words.slice(from, to)) < RUN - 1e-9) break;
    runs.add(
      words
        .slice(from, to)
        .map((w) => w.word)
        .join(" "),
    );
  }
  return runs;
}

export function saysOver(reply: string, said: string): boolean {
  if (lengthOf(wordsIn(said)) < ENOUGH) return false;
  const [theirs, its] = [runsOf(said), runsOf(reply)];
  return [...theirs].filter((run) => its.has(run)).length >= SHARE * theirs.size;
}

/** And by what it says of itself, where it is made of other words than theirs. English, as the claims are. */
const HANDED =
  /\bhere(?:['’]s| is) (?:a|the|your|my) (?:(?:short|quick|first) )?draft\b|\b(?:the|your) draft(?:['’]s| is) (?:ready|waiting)\b/i;

export const writtenOut = (said: string): Claim => ({
  said: { test: (reply) => HANDED.test(reply) || saysOver(reply, said) },
  // Any tool: a reply that tells of what one did says their words over too.
  by: /./,
  not: "if that was something for them to publish, it isn't on a card, and they can't publish it from your reply",
});
