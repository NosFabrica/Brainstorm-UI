/**
 * What answers an event: the one ask a page's thread (components/share/EventThread) and the chat,
 * reading the conversation on screen (services/assistant/screen), share.
 */
import type { Filter } from "applesauce-core/helpers/filter";
import { replyRefs, type MinimalEvent } from "@/lib/noteRefs";
import { askAnswer, isDue } from "@/lib/askOnce";
import { eventStore } from "@/lib/eventStore";
import { PROFILE_RELAYS, SEARCH_RELAY } from "@/lib/relays";
import { missingParent } from "@/lib/threadTree";
import { fetchEventsByFilter, fetchEventsByIds, fetchFromSearchRelayByFilters } from "@/services/nostr";
import { fetchCommentsByAddress } from "@/services/search";

/** What threads by NIP-22 scopes: comments (1111) and voice replies (1244). */
export const NIP22_KINDS = [1111, 1244];
export const REPLIES_WINDOW = { minMs: 60_000 };
/** Which events these are, as a value. */
export const idsKey = (events: MinimalEvent[]) =>
  events
    .map((e) => e.id)
    .sort()
    .join(",");
/** What is under a page's own comments: one ask, shared by the page and the chat open over it. */
export const belowKey = (pageId: string, onPage: MinimalEvent[]) =>
  onPage.length ? `thread-under:${pageId}:${idsKey(onPage)}` : null;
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
  if (addressCoord) filters.push(...addressFilters(addressCoord));
  return filters;
}

const addressFilters = (coord: string): Filter[] => [
  { "#A": [coord], kinds: NIP22_KINDS, limit: 150 },
  { "#a": [coord], kinds: NIP22_KINDS, limit: 150 },
];

/** The search relay is among most lists of relays, and here is always asked on its own: not twice. */
const besideSearch = (relays: string[]) => relays.filter((url) => url !== SEARCH_RELAY);

/**
 * Several filters in one REQ. Each keeps its own `limit`, and a relay counts one subscription
 * against a client where a REQ apiece spent two to four of the twenty most allow. Five at most
 * (`MOST` comments in batches of `UNDER_BATCH`): the relays that state a cap on filters allow more.
 */
const askTogether = (filters: Filter[], relays: string[]) =>
  fetchEventsByFilter(filters as unknown as Record<string, unknown>, relays, 7000);

/** Where a page's thread asks: the relays its link names, and the app's own. */
export const threadRelays = (hints: string[]) => Array.from(new Set([...hints, ...PROFILE_RELAYS]));

/**
 * A page's replies, asked for by its id alone while the event itself is still on its way. The
 * thread asks under the same key, so it joins this one. An event with an address is asked about
 * by that too, once it is known.
 */
export function askRepliesEarly(eventId: string, hints: string[]): void {
  askAnswer(repliesKey(eventId), REPLIES_WINDOW, () => askReplies(eventId, undefined, threadRelays(hints))).catch(
    () => undefined,
  );
}

/**
 * Asks these relays AND the search relay: marketplace apps publish comments to their own relays,
 * which the search relay indexes and the profile relays never see. One conversation, deduped by id.
 * Where the event was already asked about by its id (`askRepliesEarly`), only its address is asked now.
 */
export async function askReplies(
  eventId: string,
  addressCoord: string | undefined,
  relays: string[],
): Promise<MinimalEvent[]> {
  if (addressCoord && !isDue(repliesKey(eventId))) {
    const [byId, byAddress] = await Promise.all([
      askAnswer(repliesKey(eventId), REPLIES_WINDOW, () => askReplies(eventId, undefined, relays)),
      askThread(addressFilters(addressCoord), relays),
    ]);
    return [...(byId ?? []), ...byAddress];
  }
  const others = besideSearch(relays);
  const [results, indexed] = await Promise.all([
    askTogether(replyFilters(eventId, addressCoord), others),
    fetchCommentsByAddress(addressCoord ?? null, eventId).catch(() => [] as MinimalEvent[]),
  ]);
  return [...results, ...indexed] as MinimalEvent[];
}

/** What a conversation is made of: notes, comments and voice replies. */
const SAID_KINDS = [1, ...NIP22_KINDS];
/** Comments one filter asks the replies of: relays turn down very long ones. */
const UNDER_BATCH = 100;
/** How many levels below a page's own comments are asked for, one ask after another. */
const LEVELS = 6;
/** Past this many comments, no more are looked for. */
const MOST = 500;

/** Asks for whatever names one of these comments: its replies, and what only mentions it. */
export function underFilters(ids: string[]): Filter[] {
  const filters: Filter[] = [];
  for (let i = 0; i < ids.length; i += UNDER_BATCH)
    filters.push({ "#e": ids.slice(i, i + UNDER_BATCH), kinds: SAID_KINDS, limit: 300 });
  return filters;
}

/** These filters, asked of the relays and of the search relay. */
export async function askThread(filters: Filter[], relays: string[]): Promise<MinimalEvent[]> {
  const others = besideSearch(relays);
  const [results, indexed] = await Promise.all([
    askTogether(filters, others),
    fetchFromSearchRelayByFilters(filters as Record<string, unknown>[], 7000).catch(() => []),
  ]);
  return [...results, ...indexed];
}

/**
 * The rest of a conversation, from the comments its page's own ask found. A reply may name only the
 * comment it answers, and a comment's own page finds only what answers it directly, so each level is
 * asked about in turn until one brings nothing new; and a comment that one of them answers, but that
 * didn't come, is asked for by its id.
 */
export async function askBelow(pageId: string, onPage: MinimalEvent[], relays: string[]): Promise<MinimalEvent[]> {
  const known = new Map(onPage.map((e) => [e.id, e]));
  const found: MinimalEvent[] = [];
  let level = onPage;
  for (let n = 0; n < LEVELS && level.length && known.size < MOST; n++) {
    const missing = level.flatMap((e) => missingParent(e, pageId, known) ?? []);
    const [below, above] = await Promise.all([
      askThread(underFilters(level.map((e) => e.id)), relays),
      missing.length ? fetchEventsByIds(missing, relays) : [],
    ]);
    const answers = below.filter((e) => known.has(replyRefs(e).parentId ?? ""));
    level = [];
    for (const e of [...answers, ...above]) {
      if (e.id === pageId || known.has(e.id) || !SAID_KINDS.includes(e.kind)) continue;
      known.set(e.id, e);
      level.push(e);
    }
    found.push(...level);
  }
  return found;
}

/** The same, of what has already come: for a reader who can't wait for the slowest relay at every level. */
export function heldBelow(pageId: string, onPage: MinimalEvent[]): MinimalEvent[] {
  const known = new Set([pageId, ...onPage.map((e) => e.id)]);
  const found: MinimalEvent[] = [];
  let level = onPage;
  while (level.length) {
    const above = new Set(level.map((e) => e.id));
    level = (eventStore.getByFilters(underFilters([...above])) as MinimalEvent[]).filter(
      (e) => !known.has(e.id) && above.has(replyRefs(e).parentId ?? ""),
    );
    level.forEach((e) => known.add(e.id));
    found.push(...level);
  }
  return found;
}
