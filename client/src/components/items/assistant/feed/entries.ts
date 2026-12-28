/** What the conversation holds of a feed read (lib/assistant/feed), and how much of it is kept. */
import type { NostrEvent } from "nostr-tools";
import type { FeedRead } from "@/lib/assistant";
import { unsigned } from "@/components/items/assistant/kept";

/**
 * The feed as a turn read it: its posts, newest first, as they were then. Only the latest reads of
 * a conversation keep their posts; an earlier one keeps which they were (`ids`).
 */
export type FeedEntry = { kind: "feed"; notes: NostrEvent[]; ids?: string[] };

/** This many feed reads of a conversation keep their posts. Each is up to twenty, and the browser's room is small. */
const FEEDS_KEPT = 3;

export const feedEntries = (feed: FeedRead | null): FeedEntry[] =>
  feed?.notes.length ? [{ kind: "feed", notes: feed.notes.map((n) => n.event) }] : [];

/** The latest feed reads with their posts, unsigned; an earlier one with only which posts it showed. */
export function keepFeeds<E extends { kind: string }>(entries: E[]): E[] {
  let seen = 0;
  return entries
    .slice()
    .reverse()
    .map((entry): E => {
      if (entry.kind !== "feed") return entry;
      const feed = entry as unknown as FeedEntry;
      if (!feed.notes.length) return entry;
      seen++;
      const kept: FeedEntry =
        seen > FEEDS_KEPT
          ? { kind: "feed", notes: [], ids: feed.notes.map((n) => n.id) }
          : { kind: "feed", notes: unsigned(feed.notes) };
      return kept as unknown as E;
    })
    .reverse();
}
