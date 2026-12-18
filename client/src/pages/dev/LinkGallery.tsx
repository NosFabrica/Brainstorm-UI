/**
 * /dev/links — dev only (the route exists only under `import.meta.env.DEV`,
 * like /dev/renderers). The URLs list's own view (components/items/UrlView)
 * over made-up submissions nobody would have on hand (pages/dev/linkSamples):
 * each one drawn the ways a list item is drawn, its page, a results card and
 * a row of its list, so the whole range can be looked over at once, in light
 * and dark and at phone width, without publishing an item under anyone's key.
 *
 * The samples are unsigned events held in this page; the definition they are
 * read through is the real one, fetched like any item's. What the network
 * tagged a sample is made up too: the page is handed that answer where its
 * own read of the item's tags would look (the query's cache), since no relay
 * knows these items.
 */
import { useCallback, useEffect, useMemo } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { DListItemCard } from "@/components/dictionary/DListItemCard";
import { DListItemRow } from "@/components/dictionary/DListItemRow";
import { ItemPage } from "@/components/items/ItemPage";
import { Card } from "@/components/ui/card";
import { SectionHeader } from "@/components/ui/section-header";
import { useActiveAccountDisplay } from "@/hooks/useActiveAccountDisplay";
import { isReady, useItemView } from "@/hooks/useItemView";
import { eventTagsKey, useTagObserver } from "@/hooks/useTags";
import { NEWS_TAG } from "@/config/dictionary";
import { pageWidth } from "@/lib/pageWidth";
import { tagAddressOf } from "@/lib/tagTarget";
import { cn } from "@/lib/utils";
import { LINK_SAMPLES, type LinkSample } from "@/pages/dev/linkSamples";

type SampleEvent = LinkSample["event"] & { sig: string };
const signed = (event: LinkSample["event"]): SampleEvent => ({ ...event, sig: "" });

/** The row as it sits on the list's own page. */
function ListRow({ event }: { event: SampleEvent }) {
  const view = useItemView(event);
  if (!isReady(view)) return null;
  return (
    <ul className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
      <DListItemRow item={event} resolved={view.resolved} />
    </ul>
  );
}

/**
 * Each sample's tags, put where its page will look for them, before the page
 * is drawn (so during the gallery's own render, ahead of its children's first
 * read): News with the sample's areas, or nothing. Fresh in the cache, so the
 * page doesn't ask a relay about an item that doesn't exist; put again before
 * the answer would go stale, for a gallery left open.
 */
const AGAIN_MS = 4 * 60 * 1000;

function useMadeUpTags() {
  const queryClient = useQueryClient();
  const viewer = useActiveAccountDisplay()?.pubkey;
  const observer = useTagObserver();
  const seed = useCallback(() => {
    for (const { event, news } of LINK_SAMPLES) {
      const tags =
        news && NEWS_TAG
          ? [
              {
                key: `${NEWS_TAG.authorPubkey}|${NEWS_TAG.slug}`,
                ...NEWS_TAG,
                name: "News",
                applications: 3,
                disputes: 0,
                asserters: [],
                counted: true,
                ...(news.length ? { areas: news } : {}),
              },
            ]
          : [];
      queryClient.setQueryData([...eventTagsKey(event.id, viewer, observer), tagAddressOf(event) ?? null], {
        tags,
        mine: [],
        unverifiable: 0,
        trustUnverified: false,
      });
    }
  }, [queryClient, viewer, observer]);
  useMemo(seed, [seed]);
  useEffect(() => {
    const again = setInterval(seed, AGAIN_MS);
    return () => clearInterval(again);
  }, [seed]);
}

export default function LinkGallery() {
  useMadeUpTags();
  return (
    <div className="min-h-page bg-[#F8FAFC] dark:bg-slate-950" data-testid="page-link-gallery">
      <main className={cn(pageWidth("standard"), "space-y-10 py-8")}>
        <div className="space-y-1">
          <SectionHeader kicker="Dev only" />
          <h1
            className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100"
            style={{ fontFamily: "var(--font-display)" }}
          >
            Links gallery
          </h1>
          <p className="max-w-2xl text-sm text-slate-500 dark:text-slate-400">
            Made-up submissions to the URLs list, each drawn as its page, a results card and a row of its list. Nothing
            here is published.
          </p>
        </div>

        {LINK_SAMPLES.map(({ shows, event }, i) => {
          const sample = signed(event);
          return (
            <section key={event.id} className="space-y-3" data-testid={`link-sample-${i + 1}`}>
              <SectionHeader kicker={`${i + 1} · ${shows}`} />
              <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,42rem)_minmax(0,1fr)]">
                <Card className="min-w-0 p-4 sm:p-5">
                  <ItemPage event={sample} />
                </Card>
                <div className="min-w-0 space-y-4">
                  <DListItemCard event={sample} />
                  <ListRow event={sample} />
                </div>
              </div>
            </section>
          );
        })}
      </main>
    </div>
  );
}
