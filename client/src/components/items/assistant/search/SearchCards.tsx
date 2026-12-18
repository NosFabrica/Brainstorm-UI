/**
 * What the Brainstorm Assistant's chat shows of a search it ran on Brainstorm's
 * relay (lib/assistant/search/search): the search itself, folded to one line until it
 * is opened, with a link to its Search page; a chart of what it found; and the
 * results it picked to show, under its heading.
 *
 * Rows are the Search page's All rows (components/search/AllResultRow), so a
 * result reads here as it does there and opens the same page. A chart is one
 * series, counted in code: bars in the brand's colour, each value written beside
 * its bar or shown on hover, and a table of it a tap away.
 */
import { useMemo, useState, type MouseEvent } from "react";
import { Link } from "wouter";
import type { NostrEvent } from "nostr-tools";
import { ChevronDown, ChevronRight, Search } from "lucide-react";
import { Card } from "@/components/ui/card";
import { AllResultRow } from "@/components/search/AllResultRow";
import { useLiveProfiles } from "@/hooks/useLiveProfile";
import { nameIn } from "@/lib/displayName";
import { querySaid, SEARCH_TABS, type SearchChart } from "@/lib/assistant/search/search";
import { TAB_LABELS, type SearchTab } from "@/services/search/tabs";
import { cn } from "@/lib/utils";

/** The search's words as the person reads them: without the ranking and date tokens. */
const said = (query: string) => querySaid(query).words;
/** "in the last 6 hours", or the span the search's own since: and until: give. */
const spanOf = (query: string, hours?: number) => (hours ? `in the last ${hours} hours` : querySaid(query).span);
/** " for “coffee” since Dec 17", or as much of it as the search has. */
const forSaid = (query: string, hours?: number) => {
  const words = said(query);
  const span = spanOf(query, hours);
  return `${words ? ` for “${words}”` : ""}${span ? ` ${span}` : ""}`;
};
const tabWord = (tab: string) => (tab in SEARCH_TABS ? TAB_LABELS[tab as SearchTab] : tab);

/** Results as the Search page's All rows, each opening its own page. */
function ResultRows({
  events,
  query,
  onOpen,
}: {
  events: NostrEvent[];
  query: string;
  onOpen: (e: MouseEvent) => void;
}) {
  const authors = useMemo(() => [...new Set(events.map((n) => n.pubkey))], [events]);
  const profiles = useLiveProfiles(authors);
  return (
    <div className="space-y-2" onClickCapture={onOpen}>
      {events.map((event) => {
        const profile = profiles.get(event.pubkey);
        return (
          <AllResultRow
            key={event.id}
            event={event}
            author={null}
            name={nameIn(profile)}
            picture={profile?.picture}
            query={said(query)}
          />
        );
      })}
    </div>
  );
}

/** A search the chat ran: one line until it is opened, and the whole search on its page. */
export function SearchEntryCard({
  query,
  tab,
  href,
  count,
  more,
  events,
  trending,
  hours,
  onOpen,
}: {
  query: string;
  tab: string;
  href: string;
  count: number;
  more: boolean;
  events: NostrEvent[];
  trending?: boolean;
  hours?: number;
  onOpen: (e: MouseEvent) => void;
}) {
  const [open, setOpen] = useState(false);
  const words = said(query);
  const span = spanOf(query, hours);
  const found = count ? `${count}${more ? "+" : ""} ${count === 1 && !more ? "result" : "results"}` : "No results";
  return (
    <div className="space-y-2 pl-8" data-testid="assistant-search">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
        <Search className="h-3.5 w-3.5 shrink-0" aria-hidden />
        <span className="min-w-0">
          {trending ? "Trending" : "Searched"}
          {words ? <> for “{words}”</> : null} in {tabWord(tab)}
          {span ? ` ${span}` : null} · {found}
        </span>
        {events.length > 0 && (
          <button
            type="button"
            onClick={() => setOpen((was) => !was)}
            aria-expanded={open}
            className="inline-flex items-center gap-0.5 font-medium text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-slate-100"
            data-testid="assistant-search-toggle"
          >
            {open ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
            {open ? "Hide" : "Show"}
          </button>
        )}
        <Link
          href={href}
          onClick={onOpen}
          className="text-brand-link hover:underline"
          data-testid="assistant-search-open"
        >
          Open in Search
        </Link>
      </div>
      {open && <ResultRows events={events} query={query} onOpen={onOpen} />}
    </div>
  );
}

/** Results the chat picked to show, under its heading. */
export function FeaturedResults({
  title,
  href,
  events,
  query,
  onOpen,
}: {
  title: string;
  href: string;
  events: NostrEvent[];
  query: string;
  onOpen: (e: MouseEvent) => void;
}) {
  if (!events.length) return null;
  return (
    <section className="space-y-2" data-testid="assistant-featured">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">{title}</h3>
        <Link href={href} onClick={onOpen} className="shrink-0 text-xs text-brand-link hover:underline">
          See all
        </Link>
      </div>
      <ResultRows events={events} query={query} onOpen={onOpen} />
    </section>
  );
}

/** A chart of a search's results: columns over time, rows for who and what, and its table. */
export function SearchChartCard({ chart, onOpen }: { chart: SearchChart; onOpen: (e: MouseEvent) => void }) {
  const [table, setTable] = useState(false);
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(1, ...chart.points.map((p) => p.value));
  // Others is the rest folded together: it would set the scale and flatten every bar that is
  // someone. It is drawn against the named bars, at most the row's width, its count beside it.
  const named = Math.max(1, ...chart.points.filter((p) => p.label !== "Others").map((p) => p.value));
  const total = chart.points.reduce((n, p) => n + p.value, 0);
  const at = hover !== null ? chart.points[hover] : null;
  // The axis names the first, the middle and the last column: every one would collide.
  const ticks = new Set([0, Math.floor((chart.points.length - 1) / 2), chart.points.length - 1]);
  return (
    <Card className="space-y-3 p-3" data-testid="assistant-chart">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">{chart.title}</h3>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            {chart.measures === "talk" ? "Replies, reposts, reactions and zaps on " : "Counted from "}
            {chart.of} {chart.of === 1 ? "result" : "results"}
            {forSaid(chart.query, chart.hours)}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setTable((was) => !was)}
          className="shrink-0 text-[11px] font-medium text-slate-500 hover:text-slate-900 hover:underline dark:text-slate-400 dark:hover:text-slate-100"
          data-testid="assistant-chart-table-toggle"
        >
          {table ? "Chart" : "Table"}
        </button>
      </div>
      {table ? (
        <table className="w-full text-xs" data-testid="assistant-chart-table">
          <thead>
            <tr className="text-left text-slate-500 dark:text-slate-400">
              <th className="pb-1 font-medium">{chart.layout === "columns" ? "When" : "Which"}</th>
              <th className="pb-1 text-right font-medium">Results</th>
            </tr>
          </thead>
          <tbody>
            {chart.points.map((p) => (
              <tr key={p.label} className="border-t border-slate-100 dark:border-slate-800">
                <td className="py-1 pr-2 text-slate-700 dark:text-slate-200">{p.label}</td>
                <td className="py-1 text-right tabular-nums text-slate-700 dark:text-slate-200">{p.value}</td>
              </tr>
            ))}
            <tr className="border-t border-slate-200 font-medium dark:border-slate-700">
              <td className="py-1 pr-2 text-slate-900 dark:text-slate-100">Total</td>
              <td className="py-1 text-right tabular-nums text-slate-900 dark:text-slate-100">{total}</td>
            </tr>
          </tbody>
        </table>
      ) : chart.layout === "columns" ? (
        <div>
          {/* The hovered column's value, read out over the plot rather than over the bar. */}
          <p className="h-4 text-[11px] tabular-nums text-slate-600 dark:text-slate-300" aria-live="polite">
            {at ? `${at.label}: ${at.value}` : `Most: ${max}`}
          </p>
          <div
            className="flex h-28 items-end gap-[2px] border-b border-slate-200 dark:border-slate-700"
            onMouseLeave={() => setHover(null)}
            role="img"
            aria-label={`${chart.title}: ${chart.points.map((p) => `${p.label} ${p.value}`).join(", ")}`}
          >
            {chart.points.map((p, i) => (
              // The hit target is the whole column, not only its bar.
              <div
                key={p.label}
                className="flex h-full min-w-0 flex-1 items-end"
                onMouseEnter={() => setHover(i)}
                title={`${p.label}: ${p.value}`}
                data-testid="assistant-chart-column"
              >
                <div
                  className={cn(
                    "w-full rounded-t-[4px] bg-brand-primary transition-opacity",
                    hover !== null && hover !== i && "opacity-50",
                  )}
                  style={{ height: p.value ? `max(2px, ${(p.value / max) * 100}%)` : 0 }}
                />
              </div>
            ))}
          </div>
          <div className="mt-1 flex gap-[2px] text-[10px] text-slate-400 dark:text-slate-500">
            {chart.points.map((p, i) => (
              <span
                key={p.label}
                className={cn(
                  "min-w-0 flex-1 whitespace-nowrap",
                  i === chart.points.length - 1 && chart.points.length > 1 ? "text-right" : "",
                  i !== 0 && i === Math.floor((chart.points.length - 1) / 2) && "text-center",
                )}
                style={{ overflow: "visible" }}
              >
                {ticks.has(i) ? p.label : ""}
              </span>
            ))}
          </div>
        </div>
      ) : (
        <ul className="space-y-1.5" aria-label={chart.title}>
          {chart.points.map((p) => (
            <li
              key={p.label}
              className="grid grid-cols-[minmax(0,9rem)_1fr_auto] items-center gap-2 text-xs"
              data-testid="assistant-chart-row"
            >
              <span className="truncate text-slate-700 dark:text-slate-200" title={p.label}>
                {p.label}
              </span>
              <span className="h-2.5">
                <span
                  className={cn(
                    "block h-full rounded-r-[4px]",
                    p.label === "Others" ? "bg-slate-300 dark:bg-slate-600" : "bg-brand-primary",
                  )}
                  style={{ width: `max(2px, ${Math.min(100, (p.value / named) * 100)}%)` }}
                />
              </span>
              <span className="tabular-nums text-slate-600 dark:text-slate-300">{p.value}</span>
            </li>
          ))}
        </ul>
      )}
      <Link href={chart.href} onClick={onOpen} className="inline-block text-xs text-brand-link hover:underline">
        Open the search
      </Link>
    </Card>
  );
}
