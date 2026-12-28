/**
 * The searches the reader keeps on their dashboard (services/savedSearches): a row of cards, each the
 * newest its search finds and how many came since they last looked. Nothing where they saved none.
 *
 * A card reads when it comes near and counts as looked at once it is on screen with its answer, so one
 * far along the row keeps its count until it is seen.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "wouter";
import { Bookmark, ChevronLeft, ChevronRight, Loader2, X } from "lucide-react";
import type { NostrEvent } from "nostr-tools";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Chip } from "@/components/ui/chip";
import { ProfileEmojiText } from "@/components/ui/custom-emoji";
import { Skeleton } from "@/components/ui/skeleton";
import { useActiveAccountDisplay } from "@/hooks/useActiveAccountDisplay";
import { useLiveProfiles } from "@/hooks/useLiveProfile";
import { useNewest } from "@/hooks/useNewest";
import { usePrefersReducedMotion } from "@/hooks/usePrefersReducedMotion";
import { useSaveSearch, useSavedSearches } from "@/hooks/useSavedSearches";
import { useScrollEdges } from "@/hooks/useScrollEdges";
import { searchHref } from "@/lib/assistant/search/search";
import { nameIn } from "@/lib/displayName";
import { postedAtOf } from "@/lib/eventDate";
import { kindLabel } from "@/lib/kindLabel";
import { relativeTimeShort } from "@/lib/relativeTime";
import { summaryOf } from "@/lib/resultSummary";
import { askOf, CARD_READS, CARD_ROWS, keyOf, titleOf } from "@/lib/savedSearches";
import { scopeOf } from "@/lib/searchSyntax";
import { cn } from "@/lib/utils";
import { markLooked, type DashboardSearch } from "@/services/savedSearches";

/** How far an arrow moves the row: most of what is on screen, so one card stays as a landmark. */
const PAGE = 0.8;
/** How much of a card is on screen for it to have been looked at. */
const SEEN = 0.6;

const ARROW =
  "inline-flex h-7 w-7 items-center justify-center rounded-full border border-slate-200 text-slate-600 transition-colors hover:border-brand-accent/40 hover:text-brand-deep focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-accent/40 disabled:pointer-events-none disabled:opacity-40 dark:border-slate-700 dark:text-slate-300 dark:hover:text-brand-link";

export function SavedSearches() {
  const me = useActiveAccountDisplay()?.pubkey;
  const { searches, locked, opening, open } = useSavedSearches(me);
  const row = useRef<HTMLDivElement | null>(null);
  const [edgesRef, edges] = useScrollEdges();
  const reducedMotion = usePrefersReducedMotion();
  if (!me || (!searches.length && !locked)) return null;
  const page = (direction: 1 | -1) =>
    row.current?.scrollBy({
      left: direction * row.current.clientWidth * PAGE,
      behavior: reducedMotion ? "auto" : "smooth",
    });

  return (
    <Card asChild className="rounded-xl p-4" data-testid="saved-searches">
      <section aria-labelledby="saved-searches-title">
        <div className="flex min-h-7 items-center gap-2">
          <span className="rounded-lg border border-slate-100 bg-white p-1.5 text-brand-deep shadow-sm ring-1 ring-slate-100 dark:border-slate-800/60 dark:bg-slate-800 dark:text-brand-link dark:ring-slate-800">
            <Bookmark className="h-3.5 w-3.5" aria-hidden />
          </span>
          <h2
            id="saved-searches-title"
            className="text-sm font-bold tracking-tight text-slate-800 dark:text-slate-200"
            style={{ fontFamily: "var(--font-display)" }}
          >
            Saved searches
          </h2>
          {(edges.start || edges.end) && (
            <div className="ml-auto hidden shrink-0 gap-1.5 sm:flex">
              <button
                type="button"
                onClick={() => page(-1)}
                disabled={!edges.start}
                aria-label="Earlier searches"
                className={ARROW}
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => page(1)}
                disabled={!edges.end}
                aria-label="More searches"
                className={ARROW}
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          )}
        </div>
        {locked && (
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-slate-600 dark:text-slate-300">
            <p className="min-w-0 flex-1">
              Your searches were changed on another device. Unlock them to see the update.
            </p>
            <Button size="sm" variant="outline" onClick={() => void open()} disabled={opening}>
              {opening && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />}
              Show them
            </Button>
          </div>
        )}
        {searches.length > 0 && (
          <div
            ref={(el) => {
              row.current = el;
              edgesRef(el);
            }}
            className="scrollbar-hide mt-3 flex snap-x gap-3 overflow-x-auto"
          >
            {searches.map((s) => (
              <SearchCard key={keyOf(s)} me={me} search={s} />
            ))}
          </div>
        )}
      </section>
    </Card>
  );
}

/** Whether the card is near the screen, once it has been; and whether it is on it now. */
function useSight() {
  const [el, ref] = useState<HTMLElement | null>(null);
  const [near, setNear] = useState(false);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    if (!el) return;
    const ahead = new IntersectionObserver(([e]) => e.isIntersecting && setNear(true), { rootMargin: "300px" });
    const on = new IntersectionObserver(([e]) => setSeen(e.isIntersecting && e.intersectionRatio >= SEEN), {
      threshold: SEEN,
    });
    ahead.observe(el);
    on.observe(el);
    return () => {
      ahead.disconnect();
      on.disconnect();
    };
  }, [el]);
  return { ref, near, seen };
}

function SearchCard({ me, search }: { me: string; search: DashboardSearch }) {
  const { ref, near, seen } = useSight();
  const { newest, failed, again } = useNewest(me, search, near);
  const { busy, toggle } = useSaveSearch(search);
  useEffect(() => {
    if (seen && newest) markLooked(me, search, Math.floor(newest.at / 1000));
  }, [seen, newest, me, search]);

  const shown = useMemo(() => newest?.events.slice(0, CARD_ROWS) ?? [], [newest]);
  // Someone's posts, searched for by their key: they go by their name.
  const scope = scopeOf(search.query);
  const people = useMemo(
    () => [...new Set([...shown.map((e) => e.pubkey), ...(scope ? [scope.pubkey] : [])])],
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the scope is read from the query
    [shown, search.query],
  );
  const profiles = useLiveProfiles(people);
  const title = titleOf(scope ? { ...search, query: scope.rest } : search);
  const from = scope && (nameIn(profiles.get(scope.pubkey)) ?? "someone");
  const words = from ? (scope.rest.trim() ? `${title.words} from ${from}` : `From ${from}`) : title.words;
  const name = title.tab ? `${words} in ${title.tab}` : words;
  const count = newest?.fresh.size ?? 0;

  return (
    <article
      ref={ref}
      aria-label={name}
      className="flex w-[calc(100%-2.25rem)] shrink-0 snap-start flex-col rounded-xl border border-slate-200 p-3 only:w-full dark:border-slate-800 sm:w-72"
      data-testid="saved-search"
    >
      <div className="mb-1 flex min-h-8 items-center gap-2">
        <h3 className="min-w-0 truncate text-sm font-semibold text-slate-900 dark:text-slate-100" title={name}>
          {words}
        </h3>
        {title.tab && <span className="shrink-0 text-xs text-slate-500 dark:text-slate-400">{title.tab}</span>}
        {count > 0 && (
          <Chip tone="brand" size="sm" className="shrink-0" data-testid="saved-search-new">
            {count >= CARD_READS ? `${CARD_READS}+` : count} new
          </Chip>
        )}
        <button
          type="button"
          onClick={toggle}
          disabled={busy}
          aria-label={`Remove ${name} from your dashboard`}
          title="Remove"
          className="-mr-1 ml-auto flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-accent/40 dark:hover:bg-slate-800 dark:hover:text-slate-200"
        >
          <X className="h-3.5 w-3.5" aria-hidden />
        </button>
      </div>
      {newest && shown.length > 0 ? (
        <ul className="space-y-0.5">
          {shown.map((event) => (
            <li key={event.id}>
              <Row event={event} name={nameIn(profiles.get(event.pubkey))} fresh={newest.fresh.has(event.id)} />
            </li>
          ))}
        </ul>
      ) : failed ? (
        <div className="flex flex-1 flex-col items-start justify-center gap-2 py-4 text-sm text-slate-500 dark:text-slate-400">
          Search didn&apos;t answer just now.
          <Button size="sm" variant="outline" onClick={again}>
            Try again
          </Button>
        </div>
      ) : newest ? (
        <p className="flex-1 py-4 text-sm text-slate-500 dark:text-slate-400">Nothing yet. New ones show up here.</p>
      ) : (
        <div className="space-y-0.5" aria-hidden>
          {Array.from({ length: CARD_ROWS }, (_, i) => (
            <div key={i} className="flex h-11 flex-col justify-center gap-1.5">
              <Skeleton className="h-3 w-full" />
              <Skeleton className="h-2.5 w-1/3" />
            </div>
          ))}
        </div>
      )}
      <Link
        href={searchHref(askOf(search), search.tab)}
        aria-label={`See all of ${name}`}
        className="mt-auto inline-flex min-h-8 items-end self-start text-xs font-semibold text-brand-link hover:underline"
      >
        See all
      </Link>
    </article>
  );
}

/** What it says in one line, then who and when. */
function Row({ event, name, fresh }: { event: NostrEvent; name: string | null | undefined; fresh: boolean }) {
  const summary = summaryOf(event);
  const says = [summary.title, summary.quote, summary.body]
    .map((w) => (w ?? "").replace(/\s+/g, " ").trim())
    .find((w) => w && !/^https?:\/\/\S+$/.test(w));
  return (
    <Link
      href={summary.href}
      className="group flex h-11 flex-col justify-center rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-accent/40"
      data-testid="saved-search-row"
    >
      <span className="flex items-center gap-1.5">
        {fresh && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-brand-primary" aria-hidden />}
        <span
          className={cn(
            "truncate text-[13px] text-slate-800 group-hover:text-brand-deep dark:text-slate-200 dark:group-hover:text-brand-link",
            fresh && "font-medium",
          )}
        >
          {says ?? kindLabel(event)}
        </span>
        {fresh && <span className="sr-only">New</span>}
      </span>
      <span className="truncate text-xs text-slate-500 dark:text-slate-400">
        <ProfileEmojiText pubkey={event.pubkey} text={name ?? "Someone"} /> · {relativeTimeShort(postedAtOf(event))}
      </span>
    </Link>
  );
}
