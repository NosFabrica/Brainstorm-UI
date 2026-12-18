/** What the conversation holds of a turn's searches (lib/assistant/search), and how much of it is kept. */
import type { NostrEvent } from "nostr-tools";
import type { SearchShown } from "@/lib/assistant";
import type { SearchChart } from "@/lib/assistant/search/search";
import { unsigned } from "@/components/items/assistant/kept";

/**
 * A search a turn ran on Brainstorm's relay: what was asked, how many came back, and the first of
 * them. Only the latest searches of a conversation keep their results.
 */
export type SearchEntry = {
  kind: "search";
  query: string;
  tab: string;
  href: string;
  count: number;
  more: boolean;
  events: NostrEvent[];
  /** Ordered by how much each was talked about (lib/assistant/search/trending). */
  trending?: true;
  /** The hours back it went, where it went by hours. */
  hours?: number;
};
/** A chart a turn drew of a search's results, as it was counted then. */
export type ChartEntry = { kind: "chart"; chart: SearchChart };
/** Results a turn picked to show, under its heading. */
export type FeaturedEntry = { kind: "featured"; title: string; query: string; href: string; events: NostrEvent[] };

/** This many searches keep their results, each as many as its list shows. */
const SEARCHES_KEPT = 3;
export const SEARCH_EVENTS_KEPT = 20;

export const searchEntries = (shown: SearchShown[]): (SearchEntry | ChartEntry | FeaturedEntry)[] =>
  shown.map((s) =>
    s.kind === "search"
      ? {
          kind: "search",
          query: s.read.ask.query,
          tab: s.read.ask.tab,
          href: s.read.href,
          count: s.read.found.length,
          more: s.read.more,
          events: s.read.found.slice(0, SEARCH_EVENTS_KEPT).map((f) => f.event),
          ...(s.read.talk === "counted" && { trending: true as const }),
          ...(s.read.ask.hours && { hours: s.read.ask.hours }),
        }
      : s.kind === "chart"
        ? { kind: "chart", chart: s.chart }
        : { kind: "featured", ...s.feature },
  );

/** The latest searches with their results, unsigned; an earlier one with none. Picks keep theirs, unsigned. */
export function keepSearches<E extends { kind: string }>(entries: E[]): E[] {
  let searched = 0;
  return entries
    .slice()
    .reverse()
    .map((entry): E => {
      if (entry.kind === "search") {
        const search = entry as unknown as SearchEntry;
        if (!search.events.length) return entry;
        searched++;
        const events = searched > SEARCHES_KEPT ? [] : unsigned(search.events.slice(0, SEARCH_EVENTS_KEPT));
        return { ...entry, events };
      }
      if (entry.kind === "featured") return { ...entry, events: unsigned((entry as unknown as FeaturedEntry).events) };
      return entry;
    })
    .reverse();
}
