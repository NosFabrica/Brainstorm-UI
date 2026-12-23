/**
 * What answers an event: the one ask a page's thread (components/share/EventThread) and the chat,
 * reading the conversation on screen (services/assistant/screen), share.
 */
import type { Filter } from "applesauce-core/helpers/filter";
import type { MinimalEvent } from "@/lib/noteRefs";
import { fetchEventsByFilter } from "@/services/nostr";
import { fetchCommentsByAddress } from "@/services/search";

/** What threads by NIP-22 scopes: comments (1111) and voice replies (1244). */
export const NIP22_KINDS = [1111, 1244];
export const REPLIES_WINDOW = { minMs: 60_000 };
export const repliesKey = (eventId: string, addressCoord?: string) => `thread-replies:${eventId}:${addressCoord ?? ""}`;

/**
 * kind-1 = NIP-10 replies (notes); kind-1111 = NIP-22 comments (pictures, videos, articles, …);
 * kind-1244 = voice replies (NIP-A0), which thread by the same NIP-22 tags. NIP-22 tags the parent
 * with lowercase `#e`/`#a` and the root scope with uppercase `#E`/`#A` — query each so every kind of
 * thread fills in. Addressable roots (articles) are referenced by their coordinate.
 */
export function replyFilters(eventId: string, addressCoord?: string): Filter[] {
  const filters: Filter[] = [
    { "#e": [eventId], kinds: [1, ...NIP22_KINDS], limit: 150 },
    { "#E": [eventId], kinds: NIP22_KINDS, limit: 150 },
  ];
  if (addressCoord) {
    filters.push({ "#A": [addressCoord], kinds: NIP22_KINDS, limit: 150 });
    filters.push({ "#a": [addressCoord], kinds: NIP22_KINDS, limit: 150 });
  }
  return filters;
}

/**
 * Asks these relays AND the search relay: marketplace apps publish comments to their own relays,
 * which the search relay indexes and the profile relays never see. One conversation, deduped by id.
 */
export async function askReplies(eventId: string, addressCoord: string | undefined, relays: string[]) {
  const [results, indexed] = await Promise.all([
    Promise.all(
      replyFilters(eventId, addressCoord).map((f) => fetchEventsByFilter(f as Record<string, unknown>, relays, 7000)),
    ),
    fetchCommentsByAddress(addressCoord ?? null, eventId).catch(() => [] as MinimalEvent[]),
  ]);
  return [...results.flat(), ...indexed] as MinimalEvent[];
}
