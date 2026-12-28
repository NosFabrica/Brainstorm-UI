/**
 * The reader's feed, as the Brainstorm Assistant reads it for them (lib/assistant
 * `read_feed`): the latest posts of the people they follow, the dashboard's
 * "From your network" in its Latest mode (components/dashboard/NetworkThreadModule),
 * read once for a turn and not drawn as it comes.
 *
 * The follows are the reader's kind-3 contact list, less anyone on their mute
 * list. Their posts are asked of each author's own write relays
 * (`fetchEventsByAuthors`), which adds them to the EventStore as they arrive.
 * Replies are left out: a feed read out or summed up is what people posted,
 * not halves of conversations, which the note's own page has whole.
 */
import type { NostrEvent } from "nostr-tools";
import type { FeedRead } from "@/lib/assistant";
import { analyzeNote } from "@/lib/noteRefs";
import { nameOf } from "@/lib/displayName";
import { probeReplaceable } from "@/lib/replaceableDraft";
import { fetchEventsByAuthors, fetchProfileMap } from "@/services/nostr";
import { fetchContactList, fetchMuteList, getFollowedPubkeys, getMutedPubkeys } from "@/services/socialActions";

/** As the dashboard has it: past this many follows, the rest wait for the dashboard's own page. */
const MAX_AUTHORS = 300;
/** One voice should not become the whole feed. */
export const MAX_PER_AUTHOR = 3;
/** How far back a post is still news. */
const WINDOW_S = 2 * 24 * 60 * 60;

/**
 * The posts to show, out of what the relays sent: top-level notes by an author who isn't muted,
 * newest first, each id once, at most `perAuthor` of an author, and `limit` in all.
 */
export function pickFeed(
  events: NostrEvent[],
  { muted, limit, perAuthor = MAX_PER_AUTHOR }: { muted: ReadonlySet<string>; limit: number; perAuthor?: number },
): NostrEvent[] {
  const seen = new Set<string>();
  const byAuthor = new Map<string, number>();
  return [...events]
    .sort((a, b) => b.created_at - a.created_at)
    .filter((e) => {
      if (e.kind !== 1 || seen.has(e.id) || muted.has(e.pubkey) || !e.content.trim()) return false;
      if (analyzeNote(e).isReply) return false;
      const count = byAuthor.get(e.pubkey) ?? 0;
      if (count >= perAuthor) return false;
      seen.add(e.id);
      byAuthor.set(e.pubkey, count + 1);
      return true;
    })
    .slice(0, limit);
}

/**
 * Their follow list, or null where they have none. Relays that didn't answer are not "none": that
 * throws, so the reader is told it couldn't be read, never that they follow no one.
 */
async function followListOf(pubkey: string): Promise<object | null> {
  const held = await fetchContactList(pubkey);
  if (held) return held;
  const probe = await probeReplaceable(3, pubkey);
  if (probe.event) return probe.event;
  if (probe.provenAbsent) return null;
  throw new Error("their follow list couldn't be read from their relays");
}

/** Whom they follow, less anyone they mute and themselves. Throws where their relays didn't answer. */
export async function followsOf(pubkey: string): Promise<{ follows: string[]; muted: Set<string> }> {
  const [contacts, mutes] = await Promise.all([followListOf(pubkey), fetchMuteList(pubkey).catch(() => null)]);
  const muted = getMutedPubkeys(mutes as never);
  return {
    follows: [...getFollowedPubkeys(contacts as never)].filter((pk) => !muted.has(pk) && pk !== pubkey),
    muted,
  };
}

/** The latest posts of the people `pubkey` follows, at most `limit`, each with its author's name. */
export async function readFeed(pubkey: string, { limit }: { limit: number }): Promise<FeedRead> {
  const { follows, muted } = await followsOf(pubkey);
  if (!follows.length) return { notes: [], follows: 0 };
  const since = Math.floor(Date.now() / 1000) - WINDOW_S;
  const events = (await fetchEventsByAuthors(follows.slice(0, MAX_AUTHORS), {
    kinds: [1],
    since,
    limit: 400,
  })) as NostrEvent[];
  const picked = pickFeed(events, { muted, limit });
  const profiles = await fetchProfileMap([...new Set(picked.map((e) => e.pubkey))], 4000, { warm: false }).catch(
    () => new Map(),
  );
  return {
    notes: picked.map((event) => ({ event, author: nameOf(event.pubkey, profiles) })),
    follows: follows.length,
  };
}
