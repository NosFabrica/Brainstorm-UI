import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "wouter";
import { ArrowRight, BookOpen, ChevronLeft, ChevronRight } from "lucide-react";
import { Card } from "@/components/ui/card";
import { MediaImg } from "@/components/ui/media-img";
import { Skeleton } from "@/components/ui/skeleton";
import { EmojiText, ProfileEmojiText } from "@/components/ui/custom-emoji";
import { SensitiveTile } from "@/components/share/SensitiveMedia";
import { useLiveProfiles } from "@/hooks/useLiveProfile";
import { usePrefersReducedMotion } from "@/hooks/usePrefersReducedMotion";
import type { NetworkArticle } from "@/hooks/useNetworkArticles";
import { articleAttribution } from "@/lib/articleAttribution";
import { naddrForEvent } from "@/lib/articleLinks";
import { nameIn } from "@/lib/displayName";
import { contentWarningOf } from "@/lib/nip36";
import type { MinimalEvent } from "@/lib/noteRefs";
import { articleTitle, PUBLICATION_INDEX_KIND } from "@/lib/publication";
import { cn } from "@/lib/utils";
import articleDefault from "@/assets/article-default.webp";

/** As many as the row holds; the full list is on /reading. */
const MOST = 12;
/** How far an arrow moves the row: most of what is on screen, so one teaser stays as a landmark. */
const PAGE = 0.8;
/** Placeholders while the articles are on their way: a row's worth and the peek of the next. */
const PLACEHOLDERS = 4;
/** One teaser's box, real or placeholder: the two must be the same size, or the row moves when it fills. */
const TEASER = "flex w-44 shrink-0 snap-start flex-col gap-2";

const COVER = "aspect-video w-full rounded-lg bg-slate-100 dark:bg-slate-800";

/** The article's own picture, the branded cover without one, and no picture of one marked sensitive (NIP-36). */
function Cover({ event }: { event: MinimalEvent }) {
  const image = event.tags.find((t) => t[0] === "image")?.[1];
  const branded = (
    <img
      src={articleDefault}
      alt=""
      width={320}
      height={180}
      loading="lazy"
      decoding="async"
      className={cn(COVER, "object-cover")}
    />
  );
  if (contentWarningOf(event)) return <SensitiveTile className={COVER} />;
  if (!image) return branded;
  return (
    <MediaImg
      src={image}
      preset="media_320"
      alt=""
      width={320}
      height={180}
      loading="lazy"
      decoding="async"
      // A book's cover is a portrait jacket: shown whole, as its card shows it.
      className={cn(COVER, event.kind === PUBLICATION_INDEX_KIND ? "object-contain" : "object-cover")}
      fallback={branded}
    />
  );
}

/**
 * "Reading from your network" as one row over the feed, on a screen wide
 * enough for both: the feed is the page, and what the wider network is
 * reading is a glance above it rather than a grid to scroll past. Each teaser
 * opens the article's page; the full list, with its own sort, is /reading.
 * A narrower screen has the same articles on the Reading tab (DashboardFeed).
 *
 * Renders nothing with no articles: no empty card over the feed. While they
 * are on their way (`loading`) it holds its place with placeholders instead:
 * the feed under it is on screen seconds earlier, and a row landing above it
 * then would push the note being read down the page.
 */
export function NetworkArticlesStrip({ articles, loading = false }: { articles: NetworkArticle[]; loading?: boolean }) {
  const shown = useMemo(() => articles.slice(0, MOST), [articles]);
  const profiles = useLiveProfiles(useMemo(() => shown.map((a) => a.event.pubkey), [shown]));
  const reducedMotion = usePrefersReducedMotion();

  // A row that scrolls sideways is a trackpad's gesture; a mouse wheel has none,
  // so the row brings its own arrows whenever it holds more than fits.
  const row = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState({ start: true, end: true });
  const measure = useCallback(() => {
    const el = row.current;
    if (!el) return;
    const start = el.scrollLeft <= 1;
    const end = el.scrollLeft + el.clientWidth >= el.scrollWidth - 1;
    setAt((was) => (was.start === start && was.end === end ? was : { start, end }));
  }, []);
  useEffect(() => {
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [measure, shown.length]);
  const page = (direction: 1 | -1) => {
    const el = row.current;
    el?.scrollBy({ left: direction * el.clientWidth * PAGE, behavior: reducedMotion ? "auto" : "smooth" });
  };

  const waiting = loading && shown.length === 0;
  if (shown.length === 0 && !waiting) return null;

  const arrow =
    "inline-flex h-7 w-7 items-center justify-center rounded-full border border-slate-200 text-slate-600 transition-colors hover:border-brand-accent/40 hover:text-brand-deep focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-accent/40 disabled:pointer-events-none disabled:opacity-40 dark:border-slate-700 dark:text-slate-300 dark:hover:text-brand-link";

  return (
    <Card
      className="rounded-xl border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900"
      data-testid="card-network-strip"
      aria-busy={waiting || undefined}
    >
      <div className="mb-3 flex items-center gap-2">
        <div className="rounded-lg border border-slate-100 bg-white p-1.5 text-brand-deep shadow-sm ring-1 ring-slate-100 dark:border-slate-800/60 dark:bg-slate-800 dark:ring-slate-800">
          <BookOpen className="h-3.5 w-3.5" />
        </div>
        <span
          className="text-sm font-bold tracking-tight text-slate-800 dark:text-slate-200"
          style={{ fontFamily: "var(--font-display)" }}
        >
          Reading from your network
        </span>
        <span className="truncate text-[11px] text-slate-400 dark:text-slate-500">Beyond who you follow</span>
        <div className="ml-auto flex shrink-0 items-center gap-1.5">
          {!waiting && !(at.start && at.end) && (
            <>
              <button
                type="button"
                onClick={() => page(-1)}
                disabled={at.start}
                aria-label="Earlier articles"
                className={arrow}
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => page(1)}
                disabled={at.end}
                aria-label="More articles"
                className={arrow}
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </>
          )}
          {articles.length > shown.length && (
            <Link
              href="/reading"
              className="ml-1.5 inline-flex items-center gap-1 rounded text-[11px] font-semibold text-brand-link hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-accent/40"
              data-testid="network-strip-see-all"
            >
              See all {articles.length} <ArrowRight className="h-3 w-3" />
            </Link>
          )}
        </div>
      </div>

      <div ref={row} onScroll={measure} className="scrollbar-hide flex snap-x gap-3 overflow-x-auto">
        {waiting &&
          Array.from({ length: PLACEHOLDERS }, (_, i) => (
            <div key={i} className={TEASER} aria-hidden="true" data-testid="network-strip-placeholder">
              <Skeleton className="aspect-video w-full rounded-lg" />
              <span className="flex flex-col gap-0.5">
                <Skeleton className="h-[2.75em] w-full text-[13px]" />
                <Skeleton className="h-4 w-2/3" />
                <Skeleton className="h-[15px] w-full" />
              </span>
            </div>
          ))}
        {shown.map(({ event, author }) => {
          const naddr = naddrForEvent(event as MinimalEvent);
          return (
            <Link
              key={event.id}
              href={naddr ? `/e/${naddr}` : "/reading"}
              className={cn(
                TEASER,
                "group rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-accent/40",
              )}
              data-testid="network-strip-article"
            >
              <Cover event={event as MinimalEvent} />
              <span className="flex min-w-0 flex-col gap-0.5">
                {/* Two lines kept for every title, so the names under them sit on one line across the row. */}
                <span className="line-clamp-2 min-h-[2.75em] text-[13px] font-semibold leading-snug text-slate-900 group-hover:text-brand-deep dark:text-slate-100 dark:group-hover:text-brand-link">
                  <EmojiText text={articleTitle(event) || "Untitled article"} tags={event} />
                </span>
                <span className="truncate text-xs text-slate-600 dark:text-slate-300">
                  <ProfileEmojiText pubkey={event.pubkey} text={nameIn(profiles.get(event.pubkey)) ?? "Unknown"} />
                </span>
                <span className="text-[11px] leading-snug text-slate-500 dark:text-slate-400">
                  {articleAttribution(author)}
                </span>
              </span>
            </Link>
          );
        })}
      </div>
    </Card>
  );
}
