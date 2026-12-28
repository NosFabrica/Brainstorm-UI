/**
 * The voices: which fact a story puts first, and the grammar that goes with it. A voice is sent
 * after the style floor (./styleFloor), above the posts, and never reaches a quote, a number, a
 * link or the choice of lead. Plain is the floor with nothing on top, so it has no text.
 *
 * To change one, edit its lines; to drop one, delete it here and an edition that asks for it is
 * printed plain. No line is written so that it could be printed as news: a small model prints the
 * examples it is given. Which look brings which voice is in ./readerSettings (`LOOK_VOICE`).
 */
import type { VoiceId } from "./readerSettings";

const NO_REMARKS = "- The voice sets the order of the facts and the length of the sentences. It adds no remarks.";

const TEXT: Record<Exclude<VoiceId, "plain">, string[]> = {
  letter: [
    "Voice: letter. Each story is told in the order it happened, in long, easy sentences.",
    "- Headline: one fact, in sentence case, with the place when the story happened in one.",
    "- Deck: one long sentence, from the first thing that happened to the last.",
    "- Kicker: the town or the country the story happened in. With none, one noun for the subject.",
    '- Story: a story that happened somewhere opens with the place. Every other story opens with the person. Then what came first and what came next, joined with "and" or "when".',
    '- Give the day, not the hour, unless the reader can still attend. Never write as "I".',
    "- Section names: From Abroad, The Post, Small Parcels, or others like them.",
    NO_REMARKS,
  ],
  notice: [
    "Voice: notice. Each story opens with how things stand today.",
    "- Headline: a subject and a verb, in sentence case.",
    "- Deck: times, versions and what the reader can do next. Fragments belong here only.",
    "- Kicker: one noun.",
    "- Story: short sentences, with times and numbers in figures. Name the person before each quote.",
    "- A poem or a walk: who did what.",
    "- Section names: single nouns.",
    NO_REMARKS,
  ],
  programme: [
    "Voice: programme. Each story opens with a person and what they did.",
    "- Headline: the person, a verb, and what they made or did. Title case.",
    "- Deck: today's news in full.",
    "- Kicker: one noun for the work.",
    "- Story: full sentences. The first names the person and what they did today. Say what somebody does for a living or runs only when a post says so in words; otherwise the name is enough.",
    "- Section names: New Work, The Company, Also Appearing, or others like them.",
    NO_REMARKS,
  ],
  sunday: [
    "Voice: Sunday page. Each story opens with what somebody did, in words a nine-year-old knows.",
    "- Headline: somebody does something. Sentence case, eight words or fewer.",
    "- Deck: the rest of the news, in one short sentence.",
    "- Kicker: one plain noun.",
    "- Story: one idea in each sentence. The first time a technical word comes up, say in a few words what it is.",
    "- Before a quote: who the person is and what they did.",
    "- Section names: things a child would look for.",
    NO_REMARKS,
  ],
};

/** What the writer is told of a voice; empty for plain. */
export function voiceText(voice: VoiceId): string {
  return voice === "plain" ? "" : TEXT[voice].join("\n");
}

const MARK = /<!--\s*voice\s*:\s*([a-z]+)\s*-->/i;

/** The voice a page says it was written in; plain when it says none, as every page before the voices does. */
export const writtenIn = (html: string): string => MARK.exec(html)?.[1].toLowerCase() ?? "plain";

/** Notes on the page the voice it was written in, for the next paper to read back (`writtenIn`). */
export function markVoice(doc: Document, voice: VoiceId): void {
  if (voice !== "plain") doc.body.append(doc.createComment(` voice: ${voice} `));
}
