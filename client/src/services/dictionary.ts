/**
 * A reader's Dictionary, read from the tag hub: for each concept the app
 * shows (hooks/useDictionaryConcepts), its community header, the copies that point at
 * it — the reader's own, their Tapestry Assistant's, the house's — and the
 * items filed under any of them. lib/conceptResolution decides which copy
 * governs; this only gathers the candidates.
 *
 * Headers first — community and copies, in chunks, one subscription each —
 * then, only when something shows them, the items of every header that may
 * govern: a curated copy's items are the ones filed under it, the
 * community's under the community header. Every read goes to our index and
 * the tag hub at once (services/listReads). A copy of an item
 * (tapestry's curation copies, `d` = `copy-…` with a `q` naming its original)
 * counts as its original, so a list and its curation don't count twice.
 *
 * A relay that fails or times out reads as empty: no copies, no items. The
 * page says what it found, not that the network is down.
 */
import type { Filter } from "applesauce-core/helpers/filter";
import { dictionaryRelays } from "@/config/dictionary";
import { readKeptList, readListEvents } from "@/services/listReads";
import { fetchFromSearchRelayByFilters } from "@/services/nostr";
import { resolveHouseObserver, resolveTrustSource } from "@/services/trustSource";
import { DLIST_ITEM_KINDS, coordinateOf, headerReferenceOf, isDListItem, parseCoordinate } from "@/lib/dlistFields";
import { pointsAt, resolveConcept, type HeaderEvent, type ResolvedConcept } from "@/lib/conceptResolution";

export interface DictionaryReader {
  /** The Active Account, or null for an anonymous reader. */
  pubkey: string | null;
  /** Their Tapestry Assistant, when they have one. */
  taPubkey: string | null;
}

export interface DictionaryItem {
  id: string;
  pubkey: string;
  kind: number;
  created_at: number;
  content: string;
  tags: string[][];
}

export interface DictionaryEntry {
  communityCoordinate: string;
  /** Null when neither the community header nor any copy was found. */
  resolved: ResolvedConcept | null;
  /** The reader's own copy (theirs or their Assistant's) governs — the concept is in their Dictionary. */
  inDictionary: boolean;
  /** Distinct items, newest version of each, newest first. */
  items: DictionaryItem[];
  /**
   * What `resolved` was decided from, kept so a view can resolve the concept
   * for someone else — Settings › Dictionary's "Managed by" (lib/managedDictionary).
   * Absent where an entry is built by hand.
   */
  candidates?: EntryCandidates;
}

export interface EntryCandidates {
  community: HeaderEvent | null;
  house: HeaderEvent | null;
  /** Each copy author's copy of the concept, by pubkey: the reader, their Assistant, every manager asked for. */
  copies: Record<string, HeaderEvent>;
}

const TIMEOUT_MS = 8000;
const ITEM_LIMIT = 500;
/** The most a relay answers to one filter: List Management reads a list's items up to it. */
export const INSPECT_LIMIT = 10_000;
export const INSPECT_TIMEOUT_MS = 20_000;

const zValues = (ev: { tags: string[][] }) => ev.tags.filter((t) => t[0] === "z" && t[1]).map((t) => t[1]);

/**
 * What makes two events one item: a curation copy is its original (its
 * address `q`, else its version `q`); an addressable item is its
 * coordinate; anything else is its id.
 */
export function itemIdentity(ev: DictionaryItem): string {
  const d = ev.tags.find((t) => t[0] === "d")?.[1];
  if (d?.startsWith("copy-")) {
    const q = ev.tags.filter((t) => t[0] === "q" && t[1]);
    const original = q.find((t) => parseCoordinate(t[1])) ?? q[0];
    if (original) return original[1];
  }
  return coordinateOf(ev) ?? ev.id;
}

/** The newest version of each item, newest first. A tie keeps the original over its copy. */
export function distinctItems<T extends DictionaryItem>(events: T[]): T[] {
  const best = new Map<string, T>();
  for (const ev of events) {
    const key = itemIdentity(ev);
    const cur = best.get(key);
    if (!cur || ev.created_at > cur.created_at) best.set(key, ev);
  }
  return [...best.values()].sort((a, b) => b.created_at - a.created_at);
}

function newestPerCoordinate(events: HeaderEvent[]): Map<string, HeaderEvent> {
  const out = new Map<string, HeaderEvent>();
  for (const ev of events) {
    const coord = coordinateOf(ev);
    if (!coord) continue;
    const cur = out.get(coord);
    if (!cur || ev.created_at > cur.created_at) out.set(coord, ev);
  }
  return out;
}

/**
 * One author's copy of a community concept: the header pointing at it,
 * preferring the one sharing its `d` (the convention a copy follows), else
 * the newest.
 */
export function copyBy(author: string | null, community: string, copies: HeaderEvent[]): HeaderEvent | null {
  if (!author) return null;
  const d = parseCoordinate(community)?.d;
  const mine = copies.filter((h) => h.pubkey === author && pointsAt(h, community));
  return (
    mine.find((h) => h.tags.some((t) => t[0] === "d" && t[1] === d)) ??
    mine.sort((a, b) => b.created_at - a.created_at)[0] ??
    null
  );
}

/** Concepts per header read: a filter of thousands of `#d`/`#b` values is one no relay takes. */
const CONCEPT_CHUNK = 100;

/**
 * One chunk's community headers and copies, as ONE subscription with two
 * filters: half the subscriptions on a relay that caps them (the tag hub
 * allows 20), and a failed read becomes visible — the configured concepts'
 * headers always exist, so a read with none of them failed (a relay at its
 * limit answers with nothing), where an empty copies filter alone is the
 * normal answer for a reader with no copies. Retried once, and only then.
 */
async function readHeaders(concepts: string[], copyAuthors: string[], hubRelays: string[]): Promise<HeaderEvent[]> {
  const parsed = concepts.map((c) => parseCoordinate(c)!);
  const filters = [
    { kinds: [39998], authors: [...new Set(parsed.map((c) => c.pubkey))], "#d": [...new Set(parsed.map((c) => c.d))] },
    ...(copyAuthors.length ? [{ kinds: [39998], authors: copyAuthors, "#b": concepts }] : []),
  ];
  const wanted = new Set(concepts);
  const read = () => readListEvents(filters, TIMEOUT_MS, hubRelays) as Promise<HeaderEvent[]>;
  const events = await read();
  return events.some((e) => wanted.has(coordinateOf(e) ?? "")) ? events : read();
}

/** The headers whose items are a concept's list: the community's and every copy on the governing chain. */
export function listHeaders(communityCoordinate: string, resolved: ResolvedConcept | null): string[] {
  return [...new Set([communityCoordinate, ...(resolved?.chain ?? [])])];
}

/** A list's items, and whether a relay's answer reached the read's limit, so more may exist than were read. */
export interface ListItems {
  items: DictionaryItem[];
  truncated: boolean;
}

const HEX_ID = /^[0-9a-f]{64}$/i;

/**
 * The filters for the items filed under these headers; `limit` when given. A
 * header is named by its coordinate (39998) or its event id (9998); a 9998's
 * items name it by `z`, or by `e` when they carry no `z` (lib/dlistFields
 * `headerReferenceOf`).
 */
export function itemFilters(headers: string[], limit?: number): Filter[] {
  const ids = headers.filter((h) => HEX_ID.test(h));
  const cap = limit === undefined ? {} : { limit };
  return [
    { kinds: [...DLIST_ITEM_KINDS], "#z": headers, ...cap },
    ...(ids.length ? [{ kinds: [...DLIST_ITEM_KINDS], "#e": ids, ...cap }] : []),
  ];
}

/** Of these events, the list items filed under these headers: newest version of each, newest first. */
export function filedItems<T extends DictionaryItem>(events: T[], headers: string[]): T[] {
  const filed = new Set(headers);
  const isFiled = (ev: T) => {
    const z = zValues(ev);
    return z.length ? z.some((v) => filed.has(v)) : filed.has(headerReferenceOf(ev) ?? "");
  };
  return distinctItems(events.filter(isDListItem).filter(isFiled));
}

/**
 * The items filed under these headers, as a reader's page shows them: up to ITEM_LIMIT. `onFirst`
 * is handed the first relay's items the moment they land (services/listReads), before the merge.
 */
export async function loadListItems(
  headers: string[],
  hubRelays: string[] = dictionaryRelays(),
  onFirst?: (items: DictionaryItem[]) => void,
): Promise<ListItems> {
  if (!headers.length) return { items: [], truncated: false };
  const events = (await readListEvents(
    itemFilters(headers, ITEM_LIMIT),
    TIMEOUT_MS,
    hubRelays,
    onFirst && ((first) => onFirst(filedItems(first as DictionaryItem[], headers))),
  )) as DictionaryItem[];
  // Index and hub answers arrive merged, so a full answer from either can't be told apart from two
  // partial ones adding up: this errs toward saying more may exist.
  return { items: filedItems(events, headers), truncated: events.length >= ITEM_LIMIT };
}

/**
 * A concept's items, from the headers its list is filed under — read only when
 * something shows them (an entry, a row on screen), never with the
 * Dictionary's headers, so a Dictionary of thousands of concepts costs its
 * headers and nothing more. This device keeps the list between visits
 * (services/listReads `readKeptList`).
 */
export async function loadConceptItems(
  headers: string[],
  hubRelays: string[] = dictionaryRelays(),
  onFirst?: (items: DictionaryItem[]) => void,
): Promise<DictionaryItem[]> {
  if (!headers.length) return [];
  const events = await readKeptList(
    headers.join(" "),
    itemFilters(headers, ITEM_LIMIT),
    TIMEOUT_MS,
    hubRelays,
    onFirst && ((first) => onFirst(filedItems(first as DictionaryItem[], headers))),
  );
  return filedItems(events as DictionaryItem[], headers);
}

/**
 * The items filed under these headers that sit at these addresses (`d`), whoever wrote them: for
 * asking whether one thing is on a list too long to read whole. Food and Drink Places' items are
 * addressed by the map's id for the place, so one place is one question.
 */
export async function loadItemsAt(
  headers: string[],
  ds: readonly string[],
  hubRelays: string[] = dictionaryRelays(),
): Promise<DictionaryItem[]> {
  if (!headers.length || !ds.length) return [];
  const filters = itemFilters(headers).map((filter) => ({ ...filter, "#d": [...ds] }));
  const events = (await readListEvents(filters, TIMEOUT_MS, hubRelays)) as DictionaryItem[];
  return filedItems(events, headers);
}

/**
 * The items filed under these headers that name one of these things on the web (NIP-73, `i`),
 * whoever filed them and wherever they sit: a list whose items have no address of their own.
 */
export async function loadItemsNaming(
  headers: string[],
  urls: readonly string[],
  hubRelays: string[] = dictionaryRelays(),
): Promise<DictionaryItem[]> {
  if (!headers.length || !urls.length) return [];
  const filters = itemFilters(headers).map((filter) => ({ ...filter, "#i": [...urls] }));
  const events = (await readListEvents(filters, TIMEOUT_MS, hubRelays)) as DictionaryItem[];
  return filedItems(events, headers);
}

/** How many items a word search of one list asks the search relay for. */
const MATCH_LIMIT = 200;

/**
 * The items filed under these headers whose text has these words, from the whole list: the search
 * relay matches them over every item it holds, where a page's own read stops at ITEM_LIMIT.
 * Food and Drink Places holds 7,954 items, and neither of its two named PubKey was among the first
 * 500 either relay sent (2026-10-23); asked by the word, the relay finds both. The hub isn't
 * asked: it has no full-text search. Every word must match, as on the page (lib/listSearch).
 */
export async function searchListItems(
  headers: string[],
  words: readonly string[],
  limit = MATCH_LIMIT,
): Promise<DictionaryItem[]> {
  if (!headers.length || !words.length) return [];
  const search = words.join(" ");
  const filters = itemFilters(headers, limit).map((filter) => ({ ...filter, search }));
  const events = (await fetchFromSearchRelayByFilters(filters, TIMEOUT_MS)) as DictionaryItem[];
  return filedItems(events, headers);
}

/**
 * Whose copies are Brainstorm's own definitions: the house observer — the
 * deployment's default observer, `VITE_HOUSE_OBSERVER` (services/trustSource)
 * — then the Assistant its kind-10040
 * names, as a reader's own copy comes before their Assistant's. What a reader
 * with no copy of their own sees, signed in or not. Empty when the house
 * can't be found: the community's definition governs.
 */
export async function houseCopyAuthors(): Promise<string[]> {
  const house = await resolveHouseObserver().catch(() => null);
  if (!house) return [];
  const assistant = (await resolveTrustSource(house).catch(() => null))?.taPubkey;
  return assistant && assistant !== house ? [house, assistant] : [house];
}

/** Who may hold a copy of the concepts for this reader: themselves, their Assistant, the house's, any managers. */
export function copyAuthorsOf(
  reader: DictionaryReader,
  house: readonly string[],
  managers: readonly string[] = [],
): string[] {
  return [...new Set([reader.pubkey, reader.taPubkey, ...house, ...managers].filter((a): a is string => !!a))];
}

/** Only kind-39998 headers are concepts. */
export const conceptsOf = (concepts: readonly string[]): string[] =>
  concepts.filter((c) => parseCoordinate(c)?.kind === 39998);

/**
 * The headers a Dictionary is decided from, as the store is asked for them:
 * the concepts' community headers and every copy by `copyAuthors` that
 * points at one. One filter each, unchunked — the store takes any size; the
 * relays are asked in chunks (readDictionaryHeaders).
 */
export function dictionaryFilters(concepts: readonly string[], copyAuthors: readonly string[]): Filter[] {
  const parsed = conceptsOf(concepts).map((c) => parseCoordinate(c)!);
  if (!parsed.length) return [];
  return [
    { kinds: [39998], authors: [...new Set(parsed.map((c) => c.pubkey))], "#d": [...new Set(parsed.map((c) => c.d))] },
    ...(copyAuthors.length ? [{ kinds: [39998], authors: [...copyAuthors], "#b": conceptsOf(concepts) }] : []),
  ];
}

/** The concepts' community headers and copies, from the relays, CONCEPT_CHUNK concepts a subscription. */
export async function readDictionaryHeaders(
  concepts: readonly string[],
  copyAuthors: readonly string[],
  hubRelays: string[] = dictionaryRelays(),
): Promise<HeaderEvent[]> {
  const asked = conceptsOf(concepts);
  const headerEvents: HeaderEvent[] = [];
  for (let i = 0; i < asked.length; i += CONCEPT_CHUNK) {
    headerEvents.push(...(await readHeaders(asked.slice(i, i + CONCEPT_CHUNK), [...copyAuthors], hubRelays)));
  }
  return headerEvents;
}

/**
 * Each concept's entry, decided from these header events (lib/conceptResolution):
 * its community header, the copies `copyAuthors` hold, and which governs for
 * `reader`. No items: those load when something shows them (loadConceptItems).
 */
export function dictionaryEntriesOf(
  headerEvents: HeaderEvent[],
  reader: DictionaryReader,
  concepts: readonly string[],
  house: readonly string[],
  copyAuthors: readonly string[],
): DictionaryEntry[] {
  const asked = conceptsOf(concepts);
  const conceptSet = new Set(asked);
  const byCoordinate = newestPerCoordinate(headerEvents);
  const communityHeaders = new Map([...byCoordinate].filter(([coord]) => conceptSet.has(coord)));
  const copies = [...byCoordinate.values()].filter(
    (h) => copyAuthors.includes(h.pubkey) && !conceptSet.has(coordinateOf(h) ?? ""),
  );
  return asked.map((coordinate): DictionaryEntry => {
    const candidates: EntryCandidates = {
      community: communityHeaders.get(coordinate) ?? null,
      house: house.map((a) => copyBy(a, coordinate, copies)).find(Boolean) ?? null,
      copies: Object.fromEntries(
        copyAuthors.flatMap((a) => {
          const copy = copyBy(a, coordinate, copies);
          return copy ? [[a, copy]] : [];
        }),
      ),
    };
    const resolved = resolveConcept({
      community: candidates.community,
      communityCoordinate: coordinate,
      personal: reader.pubkey ? candidates.copies[reader.pubkey] : null,
      assistant: reader.taPubkey ? candidates.copies[reader.taPubkey] : null,
      house: candidates.house,
    });
    return {
      communityCoordinate: coordinate,
      resolved,
      inDictionary: resolved?.source === "personal" || resolved?.source === "assistant",
      items: [],
      candidates,
    };
  });
}

/**
 * `managers` are more copy authors to read beside the reader's own: whoever
 * else may manage their Dictionary (Settings › Dictionary's "Managed by").
 * Their copies land in each entry's `candidates`; `resolved` keeps the
 * reader's precedence all the same.
 */
export async function loadDictionary(
  reader: DictionaryReader,
  concepts: string[],
  hubRelays: string[] = dictionaryRelays(),
  { items: withItems = true, managers = [] }: { items?: boolean; managers?: string[] } = {},
): Promise<DictionaryEntry[]> {
  concepts = conceptsOf(concepts);
  if (!concepts.length) return [];
  const house = await houseCopyAuthors();
  const copyAuthors = copyAuthorsOf(reader, house, managers);
  const headerEvents = await readDictionaryHeaders(concepts, copyAuthors, hubRelays);
  const entries = dictionaryEntriesOf(headerEvents, reader, concepts, house, copyAuthors);
  if (!withItems) return entries;

  // `items: false` (the Dictionary's list, an item page, admin) leaves the items to loadConceptItems.
  const headersOf = entries.map((e) => listHeaders(e.communityCoordinate, e.resolved));
  const items = await loadConceptItems([...new Set(headersOf.flat())], hubRelays);
  return entries.map((entry, i) => {
    const mine = new Set(headersOf[i]);
    return { ...entry, items: items.filter((ev) => zValues(ev).some((z) => mine.has(z))) };
  });
}

/** Of these items, the ones filed under this entry's list (its community header and governing chain). */
export function entryItems<T extends DictionaryItem>(
  entry: Pick<DictionaryEntry, "communityCoordinate" | "resolved">,
  items: T[],
): T[] {
  const mine = new Set(listHeaders(entry.communityCoordinate, entry.resolved));
  return items.filter((ev) => zValues(ev).some((z) => mine.has(z)));
}

/**
 * The Dictionary concept an item belongs to: the community coordinate its
 * `z` names, when it's one of `concepts` (hooks/useDictionaryConcepts —
 * `rendered` for drawing an item, `shown` for linking its entry).
 * Synchronous, so a page can choose its renderer as soon as the set is known. An item filed only under
 * someone's copy (a curation copy) isn't recognised yet — the copy's `b`
 * would have to be fetched first.
 */
export function dictionaryConceptOf(
  ev: { kind: number; tags: string[][] },
  concepts: readonly string[],
): string | null {
  if (!isDListItem(ev)) return null;
  return zValues(ev).find((z) => concepts.includes(z)) ?? null;
}
