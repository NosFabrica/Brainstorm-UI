/**
 * The entries a capability shows and nothing waits on (./entries): a feed read, what was done on
 * relays, a search, its charts and picks, a page opened. Each is its capability's card. Entries
 * with a proposal behind them (an item, a post, a change, an article), and a screen or an account
 * check, which are run again from their cards, are drawn by the drawer, which holds them.
 */
import type { MouseEvent } from "react";
import type { Entry } from "./entries";
import { FeedEntryCard } from "./feed/FeedCards";
import { FoundCards } from "./find/FoundCards";
import { NoticesCard } from "./notices/NoticesCard";
import { PageEntryLine } from "./pages/PageEntry";
import { RelayCard } from "./relays/RelayCard";
import { FeaturedResults, SearchChartCard, SearchEntryCard } from "./search/SearchCards";

/** The entries drawn here: those of the conversation that hold no proposal and aren't words. */
export type Shown = Exclude<
  Entry,
  {
    kind:
      | "you"
      | "assistant"
      | "results"
      | "post"
      | "written"
      | "act"
      | "event"
      | "setting"
      | "screen"
      | "health"
      | "article"
      | "plan";
  }
>;

export function ShownEntry({
  entry,
  slot,
  onOpen,
}: {
  entry: Shown;
  /** Shown on the Assistant's own page: a page is a link to open, not opened. */
  slot: boolean;
  onOpen: (e: MouseEvent) => void;
}) {
  switch (entry.kind) {
    case "feed":
      return <FeedEntryCard entry={entry} onOpen={onOpen} />;
    case "notices":
      return <NoticesCard entry={entry} onOpen={onOpen} />;
    case "found":
      return <FoundCards read={entry.read} onOpen={onOpen} />;
    case "relays":
      return <RelayCard actions={entry.actions} />;
    case "search":
      return <SearchEntryCard {...entry} onOpen={onOpen} />;
    case "chart":
      return <SearchChartCard chart={entry.chart} onOpen={onOpen} />;
    case "featured":
      return <FeaturedResults {...entry} onOpen={onOpen} />;
    case "page":
      return <PageEntryLine entry={entry} slot={slot} onOpen={onOpen} />;
  }
}
