/**
 * The searches a person keeps on their dashboard: each its words, filters and tab, shown there as the
 * newest it finds. Private, as what someone looks for is: one app-data event (NIP-78), locked to their
 * own key. Pure; services/savedSearches reads, locks and publishes it.
 */
import type { NostrEvent } from "nostr-tools";
import { applyFilters, LATEST_RANK_FLOOR, latestFloor, readFilters, splitFilters } from "@/lib/searchSyntax";
import { TAB_LABELS, type SearchTab } from "@/services/search/tabs";

export const SEARCHES_KIND = 30078;
export const SEARCHES_D = "brainstorm/searches";
/** As many as a dashboard holds. */
export const SEARCHES_MOST = 12;
/** What a card shows. */
export const CARD_ROWS = 5;
/** What it reads, to count what is new: past this it says "20+". */
export const CARD_READS = 20;

export type SavedTab = Exclude<SearchTab, "top" | "people">;
export interface SavedSearch {
  query: string;
  tab: SavedTab;
  /** When it was saved, in seconds. */
  at: number;
}
export type SearchWords = Pick<SavedSearch, "query" | "tab">;

const tidy = (query: string) => query.replace(/\s+/g, " ").trim();
const isTab = (tab: unknown): tab is SavedTab =>
  typeof tab === "string" && Object.hasOwn(TAB_LABELS, tab) && tab !== "top" && tab !== "people";

/**
 * A search as it is kept, or null where there is nothing to keep: no words on every kind of thing, or
 * people, who have no newest. The order goes: a card is always newest first. So does the floor a card
 * reads at anyway (`askOf`), or the search one opens would be another than the one kept.
 */
export function keptOf(query: string, tab: string): SearchWords | null {
  const on = tab === "top" ? "all" : tab;
  const plain = readFilters(query).rankFloor === LATEST_RANK_FLOOR;
  const words = tidy(applyFilters(query, { sort: null, ...(plain && { rankFloor: null }) }));
  if (!isTab(on) || (on === "all" && !splitFilters(words).text.trim())) return null;
  return { query: words, tab: on };
}

/** What tells one search from another: its tab and its words, however they are cased. */
export const keyOf = ({ query, tab }: SearchWords): string => `${tab} ${query.toLowerCase()}`;
export const sameSearch = (a: SearchWords, b: SearchWords): boolean => keyOf(a) === keyOf(b);

/** With one more, first; as it was where it is on it already; null where there is no room. */
export function withSearch(all: SavedSearch[], one: SavedSearch): SavedSearch[] | null {
  if (all.some((s) => sameSearch(s, one))) return all;
  return all.length >= SEARCHES_MOST ? null : [one, ...all];
}
export const withoutSearch = (all: SavedSearch[], one: SearchWords): SavedSearch[] =>
  all.filter((s) => !sameSearch(s, one));

/** What is locked. */
export const listOut = (searches: SavedSearch[]): string => JSON.stringify({ searches });

/** The list, opened; null where it isn't one, and so can't be added to. */
export function listIn(plain: string): SavedSearch[] | null {
  try {
    const { searches } = JSON.parse(plain) as { searches?: unknown };
    if (!Array.isArray(searches)) return null;
    return (searches as Partial<SavedSearch>[])
      .filter((s): s is SavedSearch => typeof s?.query === "string" && isTab(s.tab) && typeof s.at === "number")
      .map(({ query, tab, at }) => ({ query, tab, at }));
  } catch {
    return null;
  }
}

/**
 * The search a card runs: newest first, which is what bots and strangers fill, so from people with
 * some trust (lib/searchSyntax `latestFloor`) unless the person chose a floor of their own.
 */
export const askOf = ({ query }: SearchWords): string => latestFloor(tidy(`${query} sort:recent`));

/** What a card goes by: its words, with the tab they are looked for on beside them. */
export function titleOf({ query, tab }: SearchWords): { words: string; tab: string | null } {
  const words = tidy(splitFilters(applyFilters(query, { since: null, until: null })).text);
  const label = tab === "all" ? null : TAB_LABELS[tab];
  return words ? { words, tab: label } : { words: `New in ${label ?? "everything"}`, tab: null };
}

/** The ids of those posted since the last look. */
export function freshOf(
  events: readonly NostrEvent[],
  { since, now, me }: { since: number; now: number; me: string },
): Set<string> {
  return new Set(events.filter((e) => e.created_at > since && e.created_at <= now && e.pubkey !== me).map((e) => e.id));
}
