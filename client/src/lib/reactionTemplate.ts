/**
 * The event a reaction is (NIP-25): a kind 7 on a post, `+` for a like or an emoji. Pure: whoever
 * calls says at which relay the post can be found.
 */
import type { NostrEvent } from "nostr-tools";
import { addressOf } from "@/lib/postTemplate";

export const LIKE = "+";

/** The reaction a person means by these words: a like where they say none, one emoji, or null for anything else. */
export function reactionOf(said: string): string | null {
  const text = said.trim();
  if (!text || text === LIKE) return LIKE;
  // A letter, a digit or "-" alone is no emoji here: "-" is a dislike, which this app shows nowhere.
  if (!/\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(text)) return null;
  return [...new Intl.Segmenter().segment(text)].length === 1 ? text : null;
}

export function reactionTemplate(
  event: NostrEvent,
  content = LIKE,
  relay = "",
): { kind: number; content: string; tags: string[][] } {
  const address = addressOf(event);
  return {
    kind: 7,
    content,
    tags: [
      ["e", event.id, relay, event.pubkey],
      ...(address ? [["a", address, relay, event.pubkey]] : []),
      ["p", event.pubkey],
      ["k", String(event.kind)],
    ],
  };
}
