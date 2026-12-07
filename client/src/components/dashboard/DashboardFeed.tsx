import { useLayoutEffect, useRef } from "react";
import { useLocation, useSearch } from "wouter";
import { BookOpen, MessagesSquare } from "lucide-react";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { NetworkArticlesModule } from "@/components/dashboard/NetworkArticlesModule";
import { NetworkArticlesStrip } from "@/components/dashboard/NetworkArticlesStrip";
import { NetworkThreadModule } from "@/components/dashboard/NetworkThreadModule";
import { useIsMobile } from "@/hooks/use-mobile";
import { useNetworkArticles } from "@/hooks/useNetworkArticles";

/** Tailwind's `lg`: from here the row of articles and the feed share the screen. */
const LG = 1024;
/** The top bar's height (HeaderBar's `min-h-14`), which the tabs stick under: `top-14`, `scroll-mt-14`. */
const HEADER_PX = 56;

type Tab = "feed" | "reading";

/**
 * The dashboard's feed: notes from the people the reader follows, and what the
 * network one step further out is reading. The feed is the page. A two-column
 * desktop and a rail were each tried and turned down, so the two never sit
 * side by side:
 *
 *  - from `lg`, the articles are one row over the feed (NetworkArticlesStrip);
 *  - narrower, they take turns as a Feed tab and a Reading tab, the feed
 *    first. The tabs stay in reach under the top bar, and the open one is in
 *    the address (`?tab=reading`), so the way back from an article lands on
 *    the tab it was opened from.
 *
 * Both tabs stay mounted: the feed keeps its place (rows shown, weeks loaded)
 * while the reader looks at Reading. With no articles there are no tabs, only
 * the feed. Renders nothing before the first calculation, as its parts do.
 */
export function DashboardFeed({ observer, enabled }: { observer: string; enabled: boolean }) {
  const narrow = useIsMobile(LG);
  const { articles, isLoading } = useNetworkArticles(observer, { enabled });
  const [path, navigate] = useLocation();
  const search = useSearch();
  const hasReading = isLoading || articles.length > 0;
  const tab: Tab = hasReading && new URLSearchParams(search).get("tab") === "reading" ? "reading" : "feed";

  // Deep in one list, the other opens at its top rather than somewhere down
  // its length: after the swap, when the tabs are stuck under the top bar,
  // bring the section's start back up to them.
  const section = useRef<HTMLDivElement>(null);
  const jump = useRef(false);
  useLayoutEffect(() => {
    if (!jump.current) return;
    jump.current = false;
    const el = section.current;
    if (el && el.getBoundingClientRect().top < HEADER_PX) el.scrollIntoView?.({ block: "start", behavior: "instant" });
  }, [tab]);

  if (!enabled) return null;

  if (!narrow)
    return (
      <>
        <NetworkArticlesStrip articles={articles} loading={isLoading} />
        <NetworkThreadModule observer={observer} enabled={enabled} />
      </>
    );

  if (!hasReading) return <NetworkThreadModule observer={observer} enabled={enabled} />;

  const choose = (next: string) => {
    const params = new URLSearchParams(search);
    if (next === "reading") params.set("tab", "reading");
    else params.delete("tab");
    const query = params.toString();
    jump.current = true;
    // Replaced, not pushed: Back leaves the dashboard, it doesn't flip tabs.
    navigate(query ? `${path}?${query}` : path, { replace: true });
  };

  return (
    <Tabs
      ref={section}
      value={tab}
      onValueChange={choose}
      className="-mt-2 flex scroll-mt-14 flex-col gap-1"
      data-testid="dashboard-feed-tabs"
    >
      {/* Full bleed, on the page's own ground, so the lists pass under it cleanly. */}
      <div className="sticky top-14 z-30 -mx-4 bg-[#F8FAFC]/95 px-4 py-2 backdrop-blur dark:bg-slate-950/95 sm:-mx-6 sm:px-6">
        <TabsList className="grid h-10 w-full grid-cols-2">
          <TabsTrigger value="feed" className="gap-1.5" data-testid="dashboard-tab-feed">
            <MessagesSquare className="h-3.5 w-3.5" />
            Feed
          </TabsTrigger>
          <TabsTrigger value="reading" className="gap-1.5" data-testid="dashboard-tab-reading">
            <BookOpen className="h-3.5 w-3.5" />
            Reading
            {articles.length > 0 && <span className="text-xs font-normal opacity-70">{articles.length}</span>}
          </TabsTrigger>
        </TabsList>
      </div>
      <TabsContent value="feed" forceMount hidden={tab !== "feed"} className="mt-0 min-w-0">
        <NetworkThreadModule
          observer={observer}
          enabled={enabled}
          empty={
            <Card className="rounded-xl p-4">
              <EmptyState
                compact
                icon={MessagesSquare}
                title="Nothing new from the people you follow"
                description="Their notes from the last week show here. The Reading tab has what the wider network is writing."
              />
            </Card>
          }
        />
      </TabsContent>
      <TabsContent value="reading" forceMount hidden={tab !== "reading"} className="mt-0 min-w-0">
        <NetworkArticlesModule observer={observer} enabled={enabled} />
      </TabsContent>
    </Tabs>
  );
}
