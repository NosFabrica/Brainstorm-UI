/**
 * What's trending, as the chat's search counts it (./search `sort: "trending"`): the posts the
 * relay ranks highest through the person's trust over a span, ordered here by how much each was
 * talked about: the replies, reposts, reactions and zaps it has from anyone, as the relays have
 * them. The relay has no such order of its own (lib/searchSyntax: recent, rank, followers, text),
 * so it is counted in the browser, as the dashboard's Trending is (components/dashboard/
 * NetworkThreadModule), with the same weights.
 *
 * Counting only: who asks the relays is the caller's (`SearchBench` `engagement`).
 */
import type { NostrEvent } from "nostr-tools";
import { readZap, targetOf } from "@/lib/activity";

/** Replies, reposts, reactions and zap receipts: what is asked of the relays about the posts. */
export const ENGAGEMENT_KINDS = [1, 6, 7, 9735] as const;

/** How much one post was talked about. A person counts once for each way they took part. */
export interface Engagement {
  replies: number;
  reposts: number;
  reactions: number;
  zaps: number;
  /** What the zaps came to, where a receipt says. */
  sats: number;
}

/** As the dashboard weighs them: a reply says most, a reaction least; a zap is a repost's worth. */
const WEIGHT = { replies: 3, reposts: 2, reactions: 1, zaps: 2 } as const;

/** How much a post was talked about, as one number to order by. */
export function talkOf(e: Engagement): number {
  return (
    e.replies * WEIGHT.replies + e.reposts * WEIGHT.reposts + e.reactions * WEIGHT.reactions + e.zaps * WEIGHT.zaps
  );
}

const NONE: Engagement = { replies: 0, reposts: 0, reactions: 0, zaps: 0, sats: 0 };

/**
 * Each post's engagement, out of what the relays sent about them: each event once, however many
 * relays sent it; each person once for each way they took part in a post (two reactions are one);
 * a post's own author never, so a thread of their own replies isn't talk; a "-" reaction never
 * (NIP-25: a thumbs-down). The target is the last `e` (NIP-10, NIP-25, NIP-57).
 */
export function engagementOf(events: readonly NostrEvent[], posts: readonly NostrEvent[]): Map<string, Engagement> {
  const author = new Map(posts.map((p) => [p.id, p.pubkey]));
  const counts = new Map<string, Engagement>(posts.map((p) => [p.id, { ...NONE }]));
  const seen = new Set<string>();
  const took = new Set<string>();
  for (const ev of events) {
    if (seen.has(ev.id)) continue;
    seen.add(ev.id);
    if (ev.kind === 9735) {
      const zap = readZap(ev);
      const id = zap?.target?.id;
      const of = id ? counts.get(id) : undefined;
      if (!zap || !id || !of) continue;
      // A zap's payer is the request's, where it can be read; a receipt without one counts as its own.
      const who = zap.payer ?? `receipt:${ev.id}`;
      if (who === author.get(id) || took.has(`${id} zap ${who}`)) continue;
      took.add(`${id} zap ${who}`);
      of.zaps++;
      if (zap.unit === "sats" && zap.amount) of.sats += Math.floor(zap.amount);
      continue;
    }
    const id = targetOf(ev)?.id;
    const of = id ? counts.get(id) : undefined;
    if (!id || !of || ev.pubkey === author.get(id)) continue;
    const way = ev.kind === 1 ? "replies" : ev.kind === 6 ? "reposts" : ev.kind === 7 ? "reactions" : null;
    if (!way || (way === "reactions" && ev.content.trim() === "-")) continue;
    if (took.has(`${id} ${way} ${ev.pubkey}`)) continue;
    took.add(`${id} ${way} ${ev.pubkey}`);
    of[way]++;
  }
  return counts;
}

/**
 * Posts ordered by how much each was talked about, the most first; posts talked about alike keep
 * the order they came in (the relay's, through the person's trust).
 */
export function byTalk<T extends { event: NostrEvent }>(
  found: readonly T[],
  counts: ReadonlyMap<string, Engagement>,
): (T & { engagement: Engagement })[] {
  return found
    .map((f, i) => ({ f: { ...f, engagement: counts.get(f.event.id) ?? { ...NONE } }, i }))
    .sort((a, b) => talkOf(b.f.engagement) - talkOf(a.f.engagement) || a.i - b.i)
    .map(({ f }) => f);
}
