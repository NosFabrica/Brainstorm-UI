import { useEffect, useMemo, useState } from "react";
import { useUrlParam } from "@/hooks/useUrlParam";
import { useEntryState } from "@/hooks/useEntryState";
import { Bell, Loader2, Settings } from "lucide-react";
import { Link } from "wouter";
import { logout } from "@/accounts/login-flow";
import { AppHeader } from "@/components/AppHeader";
import { Footer } from "@/components/Footer";
import { NoticeItem } from "@/components/notices/NoticeItem";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { useActiveAccountDisplay } from "@/hooks/useActiveAccountDisplay";
import { useLiveProfiles } from "@/hooks/useLiveProfile";
import { useNotices } from "@/hooks/useNotices";
import { markNoticesSeen, readNoticePrefs } from "@/lib/noticePrefs";
import { isNew } from "@/lib/notices";
import { mentionPubkeysFromContent } from "@/lib/noteRefs";
import { pageWidth } from "@/lib/pageWidth";
import { cn } from "@/lib/utils";
import { fetchNotices } from "@/services/notices";

/** How many rows are drawn at first, and each "Show more" adds. */
const ROWS = 40;

/**
 * Who replied to, commented on, quoted, named or reposted the reader, newest first. People they
 * follow and people their web of trust verifies come first, under "Your network", and are what the bell counts; everyone else waits under
 * "Others". Looking here is what "seen" means: what was new keeps its tint for this visit.
 */
export default function NotificationsPage() {
  const user = useActiveAccountDisplay();
  if (!user) return null;
  return (
    <div className="flex min-h-page flex-col bg-white dark:bg-slate-950">
      <AppHeader user={user} onLogout={() => logout()} />
      <main className={cn(pageWidth("reading"), "flex-1 py-6 sm:py-8")}>
        <NoticeList key={user.pubkey} me={user.pubkey} />
      </main>
      <Footer minimal />
    </div>
  );
}

function NoticeList({ me }: { me: string }) {
  const { you, others, deciding, loading, aboutOf, oldest } = useNotices(me);
  const [tab, setTab] = useUrlParam("tab", ["you", "others"], "you");
  const [rows, setRows] = useEntryState("notifications.rows", ROWS);
  // What was new when they came in stays marked while they are here.
  const [seenAt] = useState(() => readNoticePrefs(me).seenAt ?? Infinity);
  const newest = you[0]?.at ?? 0;
  useEffect(() => {
    // Up to the newest they were shown, not to now: one still on its way counts when it comes.
    // Open in a tab nobody is looking at is not looking.
    const look = () => {
      if (document.visibilityState === "visible") markNoticesSeen(me, newest);
    };
    look();
    document.addEventListener("visibilitychange", look);
    return () => document.removeEventListener("visibilitychange", look);
  }, [me, newest]);

  const [older, setOlder] = useState<"no" | "asking" | "none" | "failed">("no");
  const showOlder = async () => {
    setOlder("asking");
    try {
      const more = await fetchNotices(me, { until: (oldest ?? Date.now() / 1000) - 1 });
      setRows((n) => n + ROWS);
      setOlder(more.length ? "no" : "none");
    } catch {
      setOlder("failed");
    }
  };

  const list = tab === "you" ? you : others;
  const shown = useMemo(() => list.slice(0, rows), [list, rows]);
  const people = useMemo(
    () => shown.flatMap((r) => [...r.people.slice(0, 3), ...mentionPubkeysFromContent(r.event.content)]),
    [shown],
  );
  const profiles = useLiveProfiles(people);
  const waiting = loading || (deciding && !list.length);

  const pick = (which: "you" | "others", label: string, count?: number) => (
    <button
      type="button"
      role="tab"
      aria-selected={tab === which}
      onClick={() => {
        setTab(which);
        setRows(ROWS);
      }}
      className={cn(
        "rounded-full px-4 py-1.5 text-sm font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary/40",
        tab === which
          ? "bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-100"
          : "text-slate-500 hover:text-brand-deep dark:text-slate-400 dark:hover:text-white",
      )}
      data-testid={`notices-tab-${which}`}
    >
      {label}{" "}
      {count ? (
        <span className="ml-0.5 font-normal tabular-nums text-slate-500 dark:text-slate-400">{count}</span>
      ) : null}
    </button>
  );

  return (
    <>
      <div className="mb-4 flex items-center justify-between gap-3">
        <h1 className="font-brand text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100 sm:text-3xl">
          Notifications
        </h1>
        <Link
          href="/settings?tab=messages&focus=notifications"
          aria-label="Notification settings"
          title="Notification settings"
          className="rounded-full p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
          data-testid="notices-settings"
        >
          <Settings className="h-5 w-5" aria-hidden />
        </Link>
      </div>
      <div
        role="tablist"
        aria-label="Whose"
        className="mb-4 inline-flex rounded-full border border-slate-200 bg-slate-100/70 p-0.5 dark:border-slate-800 dark:bg-slate-800/50"
      >
        {pick("you", "Your network")}
        {pick("others", "Others", others.length)}
      </div>
      {tab === "others" && (
        <p className="mb-4 text-sm text-slate-600 dark:text-slate-300">
          People you don't follow and who aren't verified. They don't add to your notification count.
        </p>
      )}
      {shown.length ? (
        <Card className="overflow-hidden p-0">
          <ul className="divide-y divide-slate-100 dark:divide-slate-800" data-testid="notices">
            {shown.map((row) => (
              <NoticeItem
                key={row.key}
                row={row}
                about={aboutOf(row)}
                fresh={tab === "you" && isNew(row, seenAt)}
                profiles={profiles}
              />
            ))}
          </ul>
        </Card>
      ) : waiting ? (
        <p
          className="flex items-center justify-center gap-2 py-14 text-sm text-slate-500 dark:text-slate-400"
          role="status"
        >
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Looking for replies…
        </p>
      ) : (
        <EmptyState
          icon={Bell}
          title={tab === "you" ? "Nothing yet" : "Nobody else yet"}
          description={
            tab === "you"
              ? "Replies, comments, quotes, mentions and reposts from people you follow or who are verified show up here."
              : "Replies from people you don't know wait here."
          }
        />
      )}
      {!waiting && (list.length > shown.length || (oldest !== undefined && older !== "none")) && (
        <div className="mt-4 text-center">
          <Button
            type="button"
            variant="outline"
            className="rounded-full"
            disabled={older === "asking"}
            onClick={() => (list.length > shown.length ? setRows((n) => n + ROWS) : void showOlder())}
            data-testid="notices-more"
          >
            {older === "asking" && <Loader2 className="animate-spin" aria-hidden />}
            {older === "asking" ? "Looking…" : "Show older"}
          </Button>
          {older === "failed" && (
            <p role="alert" className="mt-2 text-sm text-red-700 dark:text-red-300">
              Couldn't reach the relays. Try again.
            </p>
          )}
        </div>
      )}
      {older === "none" && list.length > 0 && list.length === shown.length && (
        <p className="mt-6 text-center text-sm text-slate-500 dark:text-slate-400">That's everything.</p>
      )}
    </>
  );
}
