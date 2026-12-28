/**
 * Which answers a card shows first: the ones to the post itself, the most trusted people's first and
 * then whoever answered first. Somebody further down a conversation only makes sense under the one
 * they answered, so they show only where nobody nearer is known.
 */
import { addrCoord, addressCoordOf, replyRefs, type MinimalEvent } from "@/lib/noteRefs";

export function firstAnswers(
  post: MinimalEvent,
  answers: MinimalEvent[],
  trustOf: (pubkey: string) => number | null | undefined,
  room: number,
): MinimalEvent[] {
  const address = addressCoordOf(post);
  const direct = answers.filter((a) => {
    const { parentId, parentAddr } = replyRefs(a);
    return parentId === post.id || (!!address && !!parentAddr && addrCoord(parentAddr) === address);
  });
  const trust = (e: MinimalEvent) => trustOf(e.pubkey) ?? 0;
  return [...(direct.length ? direct : answers)]
    .sort((a, b) => trust(b) - trust(a) || a.created_at - b.created_at)
    .slice(0, room);
}
