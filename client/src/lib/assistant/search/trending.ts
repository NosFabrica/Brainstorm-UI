/**
 * What's trending, as the chat's search counts it (./search `sort: "trending"`): the posts the
 * relay ranks highest through the person's trust over a span, ordered here by how much each was
 * talked about: the replies, reposts, reactions and zaps it has from people in their web of trust,
 * as the relays have them. The relay has no such order of its own (lib/searchSyntax: recent, rank,
 * followers, text), so it is counted in the browser, with the weights of the dashboard's Trending
 * (components/dashboard/NetworkThreadModule).
 *
 * Counting only: who asks the relays is the caller's (`SearchBench` `engagement`).
 */
import type { NostrEvent } from "nostr-tools";
import { readZap } from "@/lib/activity";

/**
 * What is asked of the relays about the posts: replies (kind 1, and NIP-22 comments, kind 1111, the
 * replies to threads and to everything that isn't a note), reposts (6, and 16 for what isn't a
 * note), reactions and zap receipts.
 */
export const ENGAGEMENT_KINDS = [1, 6, 7, 16, 1111, 9735] as const;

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

const HEX64 = /^[0-9a-f]{64}$/i;

/**
 * The address a post is talked about by, where it has one: an addressable event (NIP-01,
 * 30000–39999) is replied to and reacted to by its `a` tag, which names every version of it.
 */
export function addressOf(post: NostrEvent): string | null {
  if (post.kind < 30000 || post.kind >= 40000) return null;
  const d = post.tags.find((t) => t[0] === "d")?.[1] ?? "";
  return `${post.kind}:${post.pubkey.toLowerCase()}:${d}`;
}

/** An address with its key lower-cased, as `addressOf` writes it. */
const normalAddr = (addr: string) => {
  const [kind, pubkey = "", ...d] = addr.split(":");
  return [kind, pubkey.toLowerCase(), ...d].join(":");
};

/** The people an engagement event speaks for: its author, or a zap's payer where the payer signed the request. */
function whoOf(ev: NostrEvent): string | null {
  if (ev.kind !== 9735) return ev.pubkey;
  const zap = readZap(ev);
  // A receipt is the wallet's word; the payer is known only from a request they signed (NIP-57).
  return zap?.payer && !zap.payerClaimed ? zap.payer : null;
}

/** Who took part in these events: whose trust decides whether they count (`engagementOf` `counts`). */
export function talkersOf(events: readonly NostrEvent[]): string[] {
  return [...new Set(events.map(whoOf).filter((who): who is string => !!who))];
}

/**
 * Each post's engagement, out of what the relays sent about them: each event once, however many
 * relays sent it; each person once for each way they took part in a post (two reactions are one);
 * a post's own author never, so a thread of their own replies isn't talk; a "-" reaction never
 * (NIP-25: a thumbs-down); a zap only where its payer signed the request it carries, since a
 * receipt can name anyone. A reply, a repost, a reaction or a zap is about the post its last `e`
 * names (NIP-10, NIP-25, NIP-57), or its `a`, for an addressable post; a comment (NIP-22) is about
 * its parent, its last lowercase `e` or `a`.
 *
 * `counts`: whose engagement is counted. Anyone's would let a handful of new keys, or a spam
 * account's reactions, put any post on top: the caller passes the person's web of trust.
 */
export function engagementOf(
  events: readonly NostrEvent[],
  posts: readonly NostrEvent[],
  counts: (pubkey: string) => boolean = () => true,
): Map<string, Engagement> {
  const author = new Map(posts.map((p) => [p.id, p.pubkey]));
  const byAddress = new Map<string, string>();
  for (const p of posts) {
    const addr = addressOf(p);
    if (addr) byAddress.set(addr, p.id);
  }
  const talk = new Map<string, Engagement>(posts.map((p) => [p.id, { ...NONE }]));
  /** The post a tag names, where it is one of these. */
  const postOf = (t: string[] | undefined): string | undefined => {
    if (!t?.[1]) return undefined;
    if (t[0] === "e" && HEX64.test(t[1])) {
      const id = t[1].toLowerCase();
      return talk.has(id) ? id : undefined;
    }
    if (t[0] === "a") return byAddress.get(normalAddr(t[1]));
    return undefined;
  };
  const last = (ev: NostrEvent, name: string) => ev.tags.filter((t) => t[0] === name).at(-1);
  const seen = new Set<string>();
  const took = new Set<string>();
  for (const ev of events) {
    if (seen.has(ev.id)) continue;
    seen.add(ev.id);
    let id: string | undefined;
    if (ev.kind === 9735) {
      const target = readZap(ev)?.target;
      id = target?.id && talk.has(target.id) ? target.id : target?.addr ? byAddress.get(target.addr) : undefined;
    } else if (ev.kind === 1111) {
      // The parent, which a top-level comment names as its root too.
      const parent = [...ev.tags].reverse().find((t) => (t[0] === "e" || t[0] === "a") && t[1]);
      id = postOf(parent);
    } else {
      // The `e` names one version of an addressable post; its `a` names them all.
      id = postOf(last(ev, "e")) ?? postOf(last(ev, "a"));
    }
    const of = id ? talk.get(id) : undefined;
    const who = whoOf(ev);
    if (!id || !of || !who || who === author.get(id) || !counts(who)) continue;
    const way =
      ev.kind === 1 || ev.kind === 1111
        ? "replies"
        : ev.kind === 6 || ev.kind === 16
          ? "reposts"
          : ev.kind === 7
            ? "reactions"
            : ev.kind === 9735
              ? "zaps"
              : null;
    if (!way || (way === "reactions" && ev.content.trim() === "-")) continue;
    if (took.has(`${id} ${way} ${who}`)) continue;
    took.add(`${id} ${way} ${who}`);
    of[way]++;
    if (way === "zaps") {
      const zap = readZap(ev);
      if (zap?.unit === "sats" && zap.amount) of.sats += Math.floor(zap.amount);
    }
  }
  return talk;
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
