/**
 * The store's tag index, kept up to date as events come and go.
 *
 * applesauce-core 6.2.0 builds a tag value's index the first time it is asked
 * for, by walking every event it holds: one walk per new value. A page of
 * notes asks for hundreds (`#e` of each note, for its replies, its reactions,
 * its tags), so with 10,000 events held the walks alone froze it. And each ask
 * that also names kinds, as they all do, copied every event of those kinds
 * into a set to intersect the few the tag had found.
 *
 * Here every event is filed under its tags when it is added and taken out when
 * it is removed, whichever way it goes: replaced, deleted, expired, pruned
 * (lib/storePruning removes from the memory directly). Everything that leaves
 * goes through `memory.remove`, everything that arrives through `memory.add`.
 *
 * Two economies, since most tag values name one event and are never asked for:
 *
 * - a value with one event holds that event, not a set of one;
 * - an event with more than `WIDE` tag values (a follow list, a mute list) is
 *   not filed. Those are few and hold most of the values in the store, and are
 *   looked at one by one instead: a lookup each, not a walk of their tags.
 *
 * A filter with a tag in it starts from the events filed under the tag and
 * checks the rest of the filter on each. One with a time window, or no tag,
 * is the library's to answer.
 */
import type { EventMemory } from "applesauce-core/event-store";
import { getIndexableTags, INDEXABLE_TAGS, type Filter } from "applesauce-core/helpers/filter";
import type { NostrEvent } from "nostr-tools";

/** Past this many tag values an event is looked at on every ask instead of filed under each. */
const WIDE = 100;

type OneOrMore = NostrEvent | Set<NostrEvent>;
const NONE: ReadonlySet<NostrEvent> = new Set();

/** The library's own read methods, which its typings keep private or protected. */
interface TagIndexed {
  getTagIndex: (tagAndValue: string) => ReadonlySet<NostrEvent>;
  getEventsForFilter: (filter: Filter) => Set<NostrEvent>;
}

/**
 * What a filter asks of an event's tags: one of each list, as the library reads it. A `&` tag
 * (NIP-91) asks for every one of its values, which its `#` tag then needn't repeat; an empty
 * list asks nothing.
 */
function tagConditions(filter: Filter): string[][] {
  const lists = filter as Record<string, string[] | undefined>;
  const conditions: string[][] = [];
  for (const key in lists) {
    const letter = key.slice(1);
    if (!lists[key]?.length || !INDEXABLE_TAGS.has(letter)) continue;
    if (key[0] === "&") conditions.push(...lists[key].map((value) => [`${letter}:${value}`]));
    if (key[0] !== "#") continue;
    const every = lists[`&${letter}`];
    const rest = every ? lists[key].filter((value) => !every.includes(value)) : lists[key];
    if (rest.length) conditions.push(rest.map((value) => `${letter}:${value}`));
  }
  return conditions;
}

/** Give `memory`, still empty, an index that is always current in place of the one built per ask. */
export function keepTagIndex(memory: EventMemory): void {
  const filed = new Map<string, OneOrMore>();
  const wide = new Map<NostrEvent, ReadonlySet<string>>();

  const file = (event: NostrEvent) => {
    const tags = getIndexableTags(event);
    if (tags.size > WIDE) {
      wide.set(event, tags);
      return;
    }
    for (const tag of tags) {
      const held = filed.get(tag);
      if (!held) filed.set(tag, event);
      else if (held instanceof Set) held.add(event);
      else filed.set(tag, new Set([held, event]));
    }
  };

  const unfile = (event: NostrEvent) => {
    if (wide.delete(event)) return;
    for (const tag of getIndexableTags(event)) {
      const held = filed.get(tag);
      if (held === event) filed.delete(tag);
      else if (held instanceof Set) {
        held.delete(event);
        if (!held.size) filed.delete(tag);
      }
    }
  };

  const sizeOf = (tag: string) => {
    const held = filed.get(tag);
    return held instanceof Set ? held.size : held ? 1 : 0;
  };

  const reads = memory as unknown as TagIndexed;
  // The library files a new event only under values already asked for, and here nothing is ever
  // asked of its own index, which stays empty: `getTagIndex` is the one way in.
  reads.getTagIndex = (tagAndValue) => {
    const held = filed.get(tagAndValue);
    let found: Set<NostrEvent> | undefined;
    for (const [event, tags] of wide) {
      if (!tags.has(tagAndValue)) continue;
      found ??= new Set(held instanceof Set ? held : held ? [held] : []);
      found.add(event);
    }
    return found ?? (held instanceof Set ? held : held ? new Set([held]) : NONE);
  };

  const libraryRead = reads.getEventsForFilter;
  reads.getEventsForFilter = (filter) => {
    const { ids, kinds, authors } = filter;
    const conditions =
      filter.search || filter.since !== undefined || filter.until !== undefined ? [] : tagConditions(filter);
    if (!conditions.length) return libraryRead.call(memory, filter);
    // Start from whichever condition names the fewest: a namespace tag names thousands, a person a few.
    const sizes = conditions.map((tags) => tags.reduce((sum, tag) => sum + sizeOf(tag), 0));
    const [start] = conditions.splice(sizes.indexOf(Math.min(...sizes)), 1);
    const found = new Set<NostrEvent>();
    const consider = (event: NostrEvent) => {
      if (kinds && !kinds.includes(event.kind)) return;
      if (authors && !authors.includes(event.pubkey)) return;
      if (ids && !ids.includes(event.id)) return;
      const tags = getIndexableTags(event);
      if (conditions.every((some) => some.some((tag) => tags.has(tag)))) found.add(event);
    };
    for (const tag of start) {
      const held = filed.get(tag);
      if (held instanceof Set) held.forEach(consider);
      else if (held) consider(held);
    }
    for (const [event, tags] of wide)
      if ((!kinds || kinds.includes(event.kind)) && start.some((tag) => tags.has(tag))) consider(event);
    return found;
  };

  const { add, remove, reset } = memory;
  memory.add = (event) => {
    const isNew = !memory.hasEvent(event.id);
    const kept = add.call(memory, event);
    if (isNew) file(kept);
    return kept;
  };
  memory.remove = (eventOrId) => {
    const id = typeof eventOrId === "string" ? eventOrId : eventOrId.id;
    // The held object, not a copy a caller passes: the indexes hold objects.
    const held = memory.hasEvent(id) ? memory.getEvent(id) : undefined;
    if (!held) return false;
    unfile(held);
    return remove.call(memory, held);
  };
  memory.reset = () => {
    filed.clear();
    wide.clear();
    reset.call(memory);
  };
}
