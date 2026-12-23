/**
 * What can be said to something where it is read: an answer to it (a reply, or a comment on what
 * isn't a post), and a quote. Nothing for what can't be answered from here (lib/postTemplate
 * `cantAnswer`), for what its author emptied, or for what is switched off.
 */
import type { NostrEvent } from "nostr-tools";
import { FEATURES } from "@/config/featureFlags";
import { isBlankEvent } from "@/lib/blankEvent";
import { kindLabel } from "@/lib/kindLabel";
import { COMMENT_KIND, VOICE_REPLY_KIND, type MinimalEvent } from "@/lib/noteRefs";
import { cantAnswer, type PostOn } from "@/lib/postTemplate";

export type AnswerAs = "reply" | "comment" | "quote";

export function answerWays(shown: MinimalEvent): AnswerAs[] {
  // As relays served it, its signature with it: MinimalEvent only leaves that out of the type.
  if (cantAnswer(shown as NostrEvent) || isBlankEvent(shown)) return [];
  const answer = shown.kind === 1 ? "reply" : "comment";
  return [
    ...((answer === "reply" ? FEATURES.chatReplies : FEATURES.chatComments) ? [answer as AnswerAs] : []),
    ...(FEATURES.chatQuotes ? (["quote"] as const) : []),
  ];
}

/** Whether answering it is replying, as a reader would call it: to a post, and to a comment too. */
export const isReplyTo = (shown: MinimalEvent): boolean =>
  shown.kind === 1 || shown.kind === COMMENT_KIND || shown.kind === VOICE_REPLY_KIND;

/** What a comment is on, in words: "Ana's article". */
export const commentedOn = ({ event, author }: { event: MinimalEvent; author: string }): string => {
  const kind = kindLabel(event);
  return `${author}'s ${kind.charAt(0).toLowerCase()}${kind.slice(1)}`;
};

/** What it is, in words: "Replying to Ana". */
export const answeringWhat = (as: AnswerAs, on: PostOn): string =>
  as === "quote"
    ? `Quoting ${on.author}`
    : isReplyTo(on.event)
      ? `Replying to ${on.author}`
      : `Commenting on ${commentedOn(on)}`;
