import { useMemo, useState, type ReactNode } from "react";
import { useStoreReplaceable } from "@/hooks/useStoreReplaceable";
import { useStoreEvents } from "@/hooks/useStoreEvents";
import { useLiveProfiles } from "@/hooks/useLiveProfile";
import { useLocation } from "wouter";
import { MessagesSquare, Loader2, Flame, Clock, Heart, Repeat2, MessageSquare } from "lucide-react";
import { Card } from "@/components/ui/card";
import { MoreResults } from "@/components/search/MoreResults";
import { ShareNoteCard } from "@/components/share/ShareNoteCard";
import { useAuthorScores } from "@/hooks/useAuthorScores";
import { ShareNavProvider } from "@/components/share/ShareNavContext";
import { fetchEventsByFilter, fetchEventsByIds } from "@/services/nostr";
import { fetchContactList, getFollowedPubkeys } from "@/services/socialActions";
import { eventPath } from "@/lib/shareId";
import type { MinimalEvent } from "@/lib/noteRefs";
import { cn } from "@/lib/utils";

/**
 * "From your network" — recent posts and replies from the people you actually
 * follow, in two modes:
 *   Trending — ranked by engagement (replies, reposts, reactions) from anyone.
 *   Latest   — plain reverse-chronological.
 *
 * Authors come from the user's real kind-3 contact list. An earlier cut sourced
 * them from /networkAlerts, which returns FLAGGED accounts — so the feed was
 * quietly showing only reported people. Content discovery must never inherit a
 * moderation query's population.
 *
 * Read-only while posting doesn't exist: notes open the full conversation at
 * /e/:id, the same surface the public share pages use.
 *
 * It reads as the reader's own endless feed: PAGE rows reveal as they reach
 * the bottom, and when the loaded notes run out the module asks the store for
 * the week before. After AUTO_TURNS automatic turns the sentinel stops and the
 * button takes over — a floor the reader steps past on purpose, so the page
 * never becomes a bottomless pit and "See everyone you follow" stays reachable.
 */

const DAY = 24 * 60 * 60;
const WINDOW_DAYS = 7;
const MAX_AUTHORS = 300;
/** Per author, per week loaded — one voice should not become the whole feed. */
const MAX_PER_AUTHOR = 3;
/** Rows revealed per turn. */
const PAGE = 20;
/** Weeks the feed will reach back; beyond that the relays are the place to look. */
const MAX_WINDOWS = 8;
/** Pages turned by scrolling alone before the button takes over. */
const AUTO_TURNS = 5;

type Mode = "trending" | "latest";

/** Engagement weights: a reply is worth more than a repost, worth more than a like. */
const W_REPLY = 3;
const W_REPOST = 2;
const W_REACTION = 1;

export function NetworkThreadModule({
  observer,
  enabled,
  empty = null,
}: {
  observer: string;
  enabled: boolean;
  /**
   * What to say in a quiet week, for a surface where a blank would read as
   * broken (a tab that opens on nothing). Left out, the module is nothing at
   * all then: no empty card on the page.
   */
  empty?: ReactNode;
}) {
  const [, navigate] = useLocation();
  const [mode, setMode] = useState<Mode>("trending");

  // The user's ACTUAL follow list (kind 3) — not a moderation endpoint.
  const follows = useStoreReplaceable(3, enabled && observer ? observer : null, () => fetchContactList(observer));

  const authors = useMemo(
    () => Array.from(getFollowedPubkeys((follows.event as never) ?? null)).slice(0, MAX_AUTHORS),
    [follows.event],
  );

  const authorsKey = authors.join(",");
  // Fixed per author set: a window recomputed every render would be a new filter, and a new REQ, each time.
  const now = useMemo(() => Math.floor(Date.now() / 1000), [authorsKey]); // eslint-disable-line react-hooks/exhaustive-deps
  // How many weeks back the feed reaches, how many rows it shows, and how many
  // pages scrolling alone has turned.
  const [windows, setWindows] = useState(1);
  const [shown, setShown] = useState(PAGE);
  const [turns, setTurns] = useState(0);
  const since = now - windows * WINDOW_DAYS * DAY;
  // The timeline spans every week loaded; the ask is for the newest week not yet
  // asked for (the first week has no `until`, so notes posted since mount stream in).
  const spanFilter = useMemo(() => ({ kinds: [1], authors, since }), [authorsKey, since]); // eslint-disable-line react-hooks/exhaustive-deps
  const askFilter = useMemo(
    () =>
      windows === 1
        ? { kinds: [1], authors, since, limit: 400 }
        : { kinds: [1], authors, since, until: since + WINDOW_DAYS * DAY, limit: 400 },
    [authorsKey, since, windows], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const notesQuery = useStoreEvents(
    enabled && authors.length ? `thread-notes:${now}:${windows}:${authorsKey}` : null,
    enabled && authors.length ? [spanFilter] : null,
    () => fetchEventsByFilter(askFilter),
    { minMs: 2 * 60_000 },
  );

  const candidates = useMemo<MinimalEvent[]>(() => {
    const all = (notesQuery.events ?? []) as MinimalEvent[];
    return all.filter((e) => (e.content ?? "").trim().length > 0);
  }, [notesQuery.events]);

  // Engagement: replies (kind 1 with an #e), reposts (6) and reactions (7)
  // pointing at these notes — from ANYONE, not just the user's follows, since
  // that's what makes a post genuinely trending rather than locally popular.
  const candidateIds = useMemo(() => candidates.slice(0, 100).map((e) => e.id), [candidates]);
  const engagementFilter = useMemo(
    () => ({ kinds: [1, 6, 7], "#e": candidateIds, limit: 500 }),
    [candidateIds.join(",")], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const engagementQuery = useStoreEvents(
    enabled && mode === "trending" && notesQuery.settled && candidateIds.length
      ? `thread-engagement:${candidateIds.join(",")}`
      : null,
    enabled && mode === "trending" && candidateIds.length ? [engagementFilter] : null,
    () => fetchEventsByFilter(engagementFilter),
    { minMs: 2 * 60_000 },
  );

  const scores = useMemo(() => {
    const m = new Map<string, { replies: number; reposts: number; reactions: number; score: number }>();
    for (const ev of (engagementQuery.events ?? []) as MinimalEvent[]) {
      const targets = (ev.tags ?? []).filter((t: string[]) => t[0] === "e").map((t: string[]) => t[1]);
      // A reply/reaction can carry several e-tags (root + reply); credit the last,
      // which by NIP-10 convention is the event actually being responded to.
      const target = targets[targets.length - 1];
      if (!target) continue;
      const cur = m.get(target) ?? { replies: 0, reposts: 0, reactions: 0, score: 0 };
      if (ev.kind === 1) {
        cur.replies++;
        cur.score += W_REPLY;
      } else if (ev.kind === 6) {
        cur.reposts++;
        cur.score += W_REPOST;
      } else {
        cur.reactions++;
        cur.score += W_REACTION;
      }
      m.set(target, cur);
    }
    return m;
  }, [engagementQuery.events]);

  const notes = useMemo<MinimalEvent[]>(() => {
    const sorted = [...candidates].sort((a, b) => {
      if (mode === "latest") return (b.created_at ?? 0) - (a.created_at ?? 0);
      const sa = scores.get(a.id)?.score ?? 0;
      const sb = scores.get(b.id)?.score ?? 0;
      return sb === sa ? (b.created_at ?? 0) - (a.created_at ?? 0) : sb - sa;
    });
    const perAuthor = new Map<string, number>();
    const out: MinimalEvent[] = [];
    for (const e of sorted) {
      const used = perAuthor.get(e.pubkey) ?? 0;
      if (used >= MAX_PER_AUTHOR * windows) continue;
      perAuthor.set(e.pubkey, used + 1);
      out.push(e);
    }
    return out;
  }, [candidates, scores, mode, windows]);
  const visible = useMemo(() => notes.slice(0, shown), [notes, shown]);
  // Everything loaded is on screen and there is a week left to ask for.
  const canReachBack = shown >= notes.length && windows < MAX_WINDOWS;
  const turnPage = () => {
    setTurns((n) => n + 1);
    if (shown < notes.length) setShown((n) => n + PAGE);
    else if (windows < MAX_WINDOWS) setWindows((w) => w + 1);
  };

  // Parents of replies, so "replying to…" renders with real context.
  const parentIds = useMemo(
    () =>
      Array.from(
        new Set(
          visible.flatMap((e) => (e.tags ?? []).filter((t: string[]) => t[0] === "e").map((t: string[]) => t[1])),
        ),
      ).slice(0, 24),
    [visible],
  );
  const parentsQuery = useStoreEvents(
    notesQuery.settled && parentIds.length ? `thread-parents:${parentIds.join(",")}` : null,
    parentIds.length ? [{ ids: parentIds }] : null,
    () => fetchEventsByIds(parentIds),
  );
  const eventsById = useMemo(() => {
    const m = new Map<string, MinimalEvent>();
    for (const e of (parentsQuery.events ?? []) as MinimalEvent[]) m.set(e.id, e);
    return m;
  }, [parentsQuery.events]);

  const profilePubkeys = useMemo(() => {
    const s = new Set<string>();
    for (const e of visible) s.add(e.pubkey);
    eventsById.forEach((e) => s.add(e.pubkey));
    return Array.from(s);
  }, [visible, eventsById]);
  const profileMap = useLiveProfiles(profilePubkeys);
  const profiles = profileMap;
  // Trust scores for the feed's authors (the module's own `scores` map is
  // ENGAGEMENT, not trust). Shared session cache; house POV.
  const authorScoreOf = useAuthorScores(useMemo(() => visible.map((n) => n.pubkey), [visible]));

  const loading = follows.loading || (authors.length > 0 && notesQuery.loading);
  if (!enabled) return null;
  if (!loading && candidates.length === 0) return <>{empty}</>;

  const tab = (val: Mode, label: string, Icon: typeof Flame) => (
    <button
      type="button"
      onClick={() => setMode(val)}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-accent/40",
        mode === val
          ? "bg-white text-slate-800 shadow-sm dark:bg-slate-900 dark:text-slate-100"
          : "text-slate-500 hover:text-brand-deep dark:text-slate-400 dark:hover:text-white",
      )}
      data-testid={`thread-tab-${val}`}
    >
      <Icon className="h-3 w-3" /> {label}
    </button>
  );

  return (
    // ShareNavProvider makes #hashtags and @mentions inside notes clickable —
    // hashtags jump straight to /t/:tag (their trust-ranked feed), mentions
    // confirm then open the profile. Without it these render as dead buttons.
    <ShareNavProvider>
      <Card
        className="rounded-xl border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900"
        data-testid="card-network-thread"
      >
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <div className="rounded-lg border border-slate-100 bg-white p-1.5 text-brand-deep shadow-sm ring-1 ring-slate-100 dark:border-slate-800/60 dark:bg-slate-800 dark:ring-slate-800">
            <MessagesSquare className="h-3.5 w-3.5" />
          </div>
          <span
            className="text-sm font-bold tracking-tight text-slate-800 dark:text-slate-200"
            style={{ fontFamily: "var(--font-display)" }}
          >
            From your network
          </span>
          <div
            className="ml-auto inline-flex items-center rounded-full border border-slate-200 bg-slate-100/70 p-0.5 dark:border-slate-800 dark:bg-slate-800/50"
            role="group"
            aria-label="Feed mode"
          >
            {tab("trending", "Trending", Flame)}
            {tab("latest", "Latest", Clock)}
          </div>
        </div>

        {loading && notes.length === 0 ? (
          <div
            className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400"
            data-testid="network-thread-loading"
          >
            <Loader2 className="h-3.5 w-3.5 animate-spin" /> Catching up on your network…
          </div>
        ) : (
          // Flows with the page rather than living in an inner scrollbox: a feed
          // inside a scrollbox reads as a widget, not a place you settle into.
          // The width is the page's (the dashboard's column is the ~640px real
          // feeds use), so media reads the same on a desktop and a phone.
          <div className="divide-y divide-slate-100 dark:divide-slate-800/60" data-testid="network-thread-list">
            {visible.map((e) => {
              const s = scores.get(e.id);
              return (
                <div key={e.id} className="py-2 first:pt-0" data-testid="network-thread-note">
                  <ShareNoteCard
                    event={e}
                    profiles={profiles}
                    eventsById={eventsById}
                    href={eventPath(e)}
                    showAuthor
                    authorScore={authorScoreOf(e.pubkey)}
                  />
                  {mode === "trending" && s && s.score > 0 && (
                    <div
                      className="mt-1 flex items-center gap-3 px-1 text-[11px] text-slate-400 dark:text-slate-500"
                      data-testid="network-thread-engagement"
                    >
                      {s.replies > 0 && (
                        <span className="inline-flex items-center gap-1">
                          <MessageSquare className="h-3 w-3" />
                          {s.replies}
                        </span>
                      )}
                      {s.reposts > 0 && (
                        <span className="inline-flex items-center gap-1">
                          <Repeat2 className="h-3 w-3" />
                          {s.reposts}
                        </span>
                      )}
                      {s.reactions > 0 && (
                        <span className="inline-flex items-center gap-1">
                          <Heart className="h-3 w-3" />
                          {s.reactions}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        <MoreResults
          show={!loading && notes.length > 0 && (shown < notes.length || canReachBack)}
          loading={windows > 1 && !notesQuery.settled}
          onMore={turnPage}
          auto={turns < AUTO_TURNS}
          label="More from your network"
          testId="network-thread-more"
        />

        {!loading && notes.length > 0 && (
          <button
            type="button"
            onClick={() => navigate("/network?group=following&view=list")}
            className="mt-2 self-start rounded text-[11px] font-semibold text-brand-link hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-accent/40"
            data-testid="network-thread-view-all"
          >
            See everyone you follow →
          </button>
        )}
      </Card>
    </ShareNavProvider>
  );
}
