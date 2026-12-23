/**
 * What can be said to something where it is read: an answer to it (a reply, or a comment on what
 * isn't a post), and a quote. Nothing for what can't be answered from here (lib/postTemplate
 * `cantAnswer`), for what its author emptied, or for what is switched off.
 */
import type { NostrEvent } from "nostr-tools";
import { FEATURES } from "@/config/featureFlags";
import { isBlankEvent } from "@/lib/blankEvent";
import { kindLabel } from "@/lib/kindLabel";
import { DLIST_ITEM_KINDS } from "@/lib/dlistFields";
import { analyzeNote, COMMENT_KIND, VOICE_REPLY_KIND, type MinimalEvent } from "@/lib/noteRefs";
import { cantAnswer, type PostOn } from "@/lib/postTemplate";

export type AnswerAs = "reply" | "comment" | "quote";
/** What can be done under a post: an answer to it, or passing it on as it is. */
export type UnderAs = AnswerAs | "repost";

export function answerWays(shown: MinimalEvent): AnswerAs[] {
  // As relays served it, its signature with it: MinimalEvent only leaves that out of the type.
  if (cantAnswer(shown as NostrEvent) || isBlankEvent(shown)) return [];
  const answer = shown.kind === 1 ? "reply" : "comment";
  return [
    ...((answer === "reply" ? FEATURES.chatReplies : FEATURES.chatComments) ? [answer as AnswerAs] : []),
    ...(FEATURES.chatQuotes ? (["quote"] as const) : []),
  ];
}

/** Those, and a repost, in the order a menu has them. */
export function underWays(shown: MinimalEvent): UnderAs[] {
  const ways = answerWays(shown);
  if (!FEATURES.reposts || cantAnswer(shown as NostrEvent) || isBlankEvent(shown)) return ways;
  return [...ways.filter((as) => as !== "quote"), "repost", ...ways.filter((as) => as === "quote")];
}

/** Whether the chat can be asked about it: what someone said, and not a thing on a list. */
export const canAsk = (shown: MinimalEvent): boolean =>
  !cantAnswer(shown as NostrEvent) &&
  !isBlankEvent(shown) &&
  !(DLIST_ITEM_KINDS as readonly number[]).includes(shown.kind);

/** What a reader answers in what is shown: a repost is the post in it, or nothing until that is in hand. */
export const answeredIn = (shown: MinimalEvent): MinimalEvent | null =>
  shown.kind === 6 || shown.kind === 16 ? (analyzeNote(shown).repostEvent ?? null) : shown;

/** Whether answering it is replying, as a reader would call it: to a post, and to a comment too. */
export const isReplyTo = (shown: MinimalEvent): boolean =>
  shown.kind === 1 || shown.kind === COMMENT_KIND || shown.kind === VOICE_REPLY_KIND;

/** How many answered it, in words: "3 replies", "1 comment". */
export const saidCount = (shown: MinimalEvent, n: number): string =>
  `${n} ${isReplyTo(shown) ? (n === 1 ? "reply" : "replies") : n === 1 ? "comment" : "comments"}`;

/** A count as a card has room for it. */
export const shortCount = (n: number): string => (n > 99 ? "99+" : String(n));

/** What a comment is on, in words: "Ana's article". */
export const commentedOn = ({ event, author }: { event: MinimalEvent; author: string }): string => {
  const kind = kindLabel(event);
  return `${author}'s ${kind.charAt(0).toLowerCase()}${kind.slice(1)}`;
};

/** What it is, in words: "Replying to Ana". */
export const answeringWhat = (as: UnderAs, on: PostOn): string =>
  as === "repost"
    ? `Repost ${on.event.kind === 1 ? `${on.author}'s post` : commentedOn(on)}?`
    : as === "quote"
      ? `Quoting ${on.author}`
      : isReplyTo(on.event)
        ? `Replying to ${on.author}`
        : `Commenting on ${commentedOn(on)}`;
