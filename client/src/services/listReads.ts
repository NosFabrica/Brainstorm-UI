/**
 * How every Dictionary read reaches relays — concept headers, copies, list
 * items, URL templates: our own index first, the tag hub beside it.
 *
 * The index is the search relay (`VITE_SEARCH_RELAY_URL`, Brainstorm's own,
 * next to the server), which indexes everything and answers under the
 * `include:spam` lens. The hub (`dictionaryRelays()`, dcosl) is where list
 * events are published. Both are asked at once and the answers merged: the
 * index can lag — on 2026-10-02 its newest kind-39998 was five days behind
 * the hub's — and asking it alone, or first with the hub only on an empty
 * answer, would hide a copy published since, because "not indexed yet" and
 * "doesn't exist" look the same. In parallel, a list event shows wherever
 * it already is, at no extra wait.
 *
 * The index is asked on the Dictionary's own socket (lib/searchRelay `leaseListRelay`), so a list
 * of 1–2 MB is never in front of a search.
 *
 * Never rejects: a relay that fails is an empty answer from that relay.
 */
import type { NostrEvent } from "nostr-tools";
import { EMPTY } from "rxjs";
import type { Relay } from "applesauce-relay";
import { matchFilters, type Filter } from "applesauce-core/helpers/filter";
import { isReplaceable } from "applesauce-core/helpers/event";
import { dictionaryRelays } from "@/config/dictionary";
import { fetchEventsByFilter, fetchFromSearchRelayByFilters } from "@/services/nostr";
import { besideSearch } from "@/services/search/sideSocket";
import { isBlankEvent } from "@/lib/blankEvent";
import { eventStore, isDeleted } from "@/lib/eventStore";
import { keepList, keptList, listCacheGeneration } from "@/lib/listCache";
import { requestAllWithReach } from "@/lib/relayRequest";
import { leaseListRelay, searchRelay } from "@/lib/searchRelay";
import { inSlices } from "@/lib/slices";

/** The index, on the Dictionary's own socket while that answers. */
const listSocket = {
  req: ((filters) => {
    const main = searchRelay();
    return main ? besideSearch(main, leaseListRelay).req(filters) : EMPTY;
  }) as Relay["req"],
};

export async function readListEvents(
  filters: Record<string, unknown>[],
  timeoutMs = 8000,
  hubRelays: string[] = dictionaryRelays(),
  /**
   * Handed the first relay's answer the moment it lands (when it holds anything): a heavy list —
   * books, 1–2 MB — shows from the faster relay instead of waiting for the slower one. The merged
   * answer is still what this resolves to.
   */
  onFirst?: (events: NostrEvent[]) => void,
): Promise<NostrEvent[]> {
  return (await readBoth(filters, timeoutMs, hubRelays, onFirst)).events;
}

/** `answered`: the index finished its answer. `hubHad`: the hub had one, so what is missing from both is gone. */
async function readBoth(
  filters: Record<string, unknown>[],
  timeoutMs: number,
  hubRelays: string[],
  onFirst?: (events: NostrEvent[]) => void,
): Promise<{ events: NostrEvent[]; answered: boolean; hubHad: boolean }> {
  if (!filters.length) return { events: [], answered: false, hubHad: false };
  let answered = false;
  let handed = false;
  const early = (events: NostrEvent[]) => {
    const kept = dedupe(events);
    if (onFirst && !handed && kept.length) {
      handed = true;
      onFirst(kept);
    }
    return events;
  };
  const [indexed, hub] = await Promise.all([
    fetchFromSearchRelayByFilters(filters, timeoutMs, { relay: listSocket, onAnswered: () => (answered = true) })
      .catch(() => [] as NostrEvent[])
      .then(early),
    (fetchEventsByFilter(filters as never, hubRelays, timeoutMs) as Promise<NostrEvent[]>)
      .catch(() => [] as NostrEvent[])
      .then(early),
  ]);
  return { events: dedupe([...indexed, ...hub]), answered, hubHad: hub.length > 0 };
}

/** Whether the hub says it has none of these. The read above can't tell that from a hub that didn't answer. */
async function hubHasNone(filters: Filter[], hubRelays: string[], timeoutMs: number): Promise<boolean> {
  const said = await Promise.all(filters.map((f) => requestAllWithReach(hubRelays, { ...f, limit: 1 }, timeoutMs)));
  return said.every(
    ({ events, reach }) => !events.length && !!reach.asked.length && reach.answered.length === reach.asked.length,
  );
}

/** A kept list is read whole again this often: an item gone without a trace shows only then. */
export const WHOLE_EVERY_MS = 24 * 3600_000;
/** How far before the last whole read a refresh starts: the index was seen five days behind the hub. */
const OVERLAP_S = 7 * 86400;
/** More authors than this and their deletions aren't asked for: the list is read whole. */
const MAX_AUTHORS = 100;

/**
 * A list as this device keeps it (lib/listCache), into the store, then what changed since from the
 * relays: the filters again from a week before the list was last read whole, and what its authors
 * wrote or deleted in that time, since an item deleted or overwritten no longer names its list. Read
 * whole when the device has none, or its copy is a day old. `key` names the list.
 */
export async function readKeptList(
  key: string,
  filters: Record<string, unknown>[],
  timeoutMs: number,
  hubRelays: string[],
  onFirst?: (events: NostrEvent[]) => void,
): Promise<NostrEvent[]> {
  const generation = listCacheGeneration();
  const row = await keptList(key);
  const held = row ? await intoStore(row.events) : [];
  if (held.length) onFirst?.(held);
  const authors = [...new Set(held.map((e) => e.pubkey))];
  const startedAt = Date.now();
  if (!row || !held.length || startedAt - row.wholeAt > WHOLE_EVERY_MS || authors.length > MAX_AUTHORS) {
    const { events, answered, hubHad } = await readBoth(
      filters,
      timeoutMs,
      hubRelays,
      held.length ? undefined : onFirst,
    );
    const now = standing(events);
    const settle = () => {
      void keepList(key, now, startedAt, generation);
      // Not cut off, so a held item missing from it is gone: off the page too.
      if (filters.some((f) => f.limit && events.length >= (f.limit as number))) return;
      const found = new Set(now.map((e) => e.id));
      const settledBy = Math.floor(startedAt / 1000) - OVERLAP_S;
      for (const e of held) if (!found.has(e.id) && e.created_at < settledBy) eventStore.remove(e);
    };
    if (answered && hubHad) {
      settle();
      return now;
    }
    // A list only our index has is kept too, once the hub has said so. Nobody waits for that.
    if (answered && now.length)
      void hubHasNone(filters as Filter[], hubRelays, timeoutMs)
        .then((none) => none && settle())
        .catch(() => undefined);
    return standing([...held, ...events]);
  }
  const since = Math.floor(row.wholeAt / 1000) - OVERLAP_S;
  const kinds = [5, ...new Set(filters.flatMap((f) => (f.kinds as number[] | undefined) ?? []))];
  const { events } = await readBoth(
    [...filters.map((f) => ({ ...f, since })), { kinds, authors, since, limit: 500 }],
    timeoutMs,
    hubRelays,
  );
  // A deletion that names an item by its id alone took it out of the store, and only there says so.
  const left = held.filter((e) => eventStore.hasEvent(e.id));
  const now = standing([...left, ...events.filter((e) => matchFilters(filters as Filter[], e))]);
  const before = new Set(row.events.map((e) => e.id));
  if (now.length !== before.size || now.some((e) => !before.has(e.id)))
    void keepList(key, now, row.wholeAt, generation);
  return now;
}

/** Each kept event as the store has it, its signature checked, a few at a time so the page keeps its turns. */
async function intoStore(events: NostrEvent[]): Promise<NostrEvent[]> {
  const kept: NostrEvent[] = [];
  await inSlices(events, (event) => {
    const added = eventStore.add(event);
    if (added) kept.push(added);
  });
  return standing(kept);
}

/** Of these, the ones nobody deleted, blanked or replaced since. */
function standing(events: NostrEvent[]): NostrEvent[] {
  return dedupe(events).filter((e) => {
    if (isDeleted(e)) return false;
    if (!isReplaceable(e.kind)) return true;
    const newest = eventStore.getReplaceable(e.kind, e.pubkey, e.tags.find((t) => t[0] === "d")?.[1]);
    return !newest || newest.id === e.id || newest.created_at < e.created_at;
  });
}

/** Each event once, blank ones (lib/blankEvent) left out. */
function dedupe(events: NostrEvent[]): NostrEvent[] {
  const byId = new Map<string, NostrEvent>();
  for (const ev of events) if (!isBlankEvent(ev)) byId.set(ev.id, ev);
  return [...byId.values()];
}
