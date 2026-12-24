import { useEffect, useMemo, useState } from "react";
import { MessageButton } from "@/components/messages/MessageButton";
import { useStoreEvents } from "@/hooks/useStoreEvents";
import { useLiveProfiles } from "@/hooks/useLiveProfile";
import { PublicPageHeader } from "@/components/PublicPageHeader";
import { useRoute, Redirect, Link } from "wouter";
import { useGoBack } from "@/hooks/useGoBack";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Search, Users, SlidersHorizontal, X } from "lucide-react";
import { decodeShareId, npubFromPubkey } from "@/lib/shareId";
import { fetchReportsForPubkey, reportAbout, type ReportMetadata } from "@/services/nostr";
import { useLiveProfile } from "@/hooks/useLiveProfile";
import { useActiveAccountDisplay } from "@/hooks/useActiveAccountDisplay";
import { REPORT_TYPE_BADGE_COLORS, formatReportTime } from "@/lib/reportMeta";
import { useEntryState } from "@/hooks/useEntryState";
import { useConnectionSpeed } from "@/lib/connection";
import {
  CONNECTION_LISTS,
  connectionListOptions,
  fetchConnectionPage,
  followersFromProfile,
  isConnectionList,
  type ConnectionListType,
  type ConnectionTierFilter,
  type ConnectionView,
} from "@/services/queries/connectionList";
import { toPubkeys, toInfluenceMap, type GraphEntry } from "@/services/graphHelpers";
import { InfoHint } from "@/components/InfoHint";
import { TrustScoreModal, useScorePov } from "@/components/score/TrustScorePov";
import { networkPerspective } from "@/lib/networkPerspective";
import { useHasSession } from "@/hooks/useHasSession";
import { PersonListRow } from "@/components/PersonListRow";
import { TIER_LABELS } from "@/services/trustThreshold";
import { useTierGranularity } from "@/hooks/useTierGranularity";
import { personMatches } from "@/lib/personMatch";
import { hasOwnScores } from "@/lib/ownScores";
import { pageWidth } from "@/lib/pageWidth";
import { cn } from "@/lib/utils";
import { nameIn } from "@/lib/displayName";

const LISTS: Record<
  ConnectionListType,
  { title: (name: string) => string; subtitle: (name: string) => string; empty: string }
> = {
  followers: {
    title: (n) => `Verified followers of ${n}`,
    subtitle: (n) => `Trusted people who follow ${n}.`,
    empty: "No verified followers yet.",
  },
  following: {
    title: (n) => `${n} is following`,
    subtitle: (n) => `People ${n} follows.`,
    empty: "Not following anyone yet.",
  },
  muters: {
    title: (n) => `Verified accounts muting ${n}`,
    subtitle: (n) => `Trusted people who have muted ${n}.`,
    empty: "No verified muters.",
  },
  reporters: {
    title: (n) => `Verified accounts reporting ${n}`,
    subtitle: (n) => `Trusted people who have reported ${n}.`,
    empty: "No verified reporters.",
  },
};

/** A search reads the whole list: the backend's largest page, so a few hundred people is a few requests. */
const SEARCH_PAGE = 200;

export default function ConnectionListPage() {
  const goBack = useGoBack();
  const [, params] = useRoute("/p/:id/:type");
  const me = useActiveAccountDisplay();
  const rawId = params?.id || "";
  const type = params?.type || "";
  const decoded = useMemo(() => decodeShareId(rawId), [rawId]);
  const pubkey = decoded?.pubkey || "";
  const relayHints = decoded?.relays || [];
  const list = isConnectionList(type) ? type : null;
  const cfg = list && { ...LISTS[list], ...CONNECTION_LISTS[list] };

  // POV: honors the sitewide score-POV toggle. Personalized needs a signed-in
  // viewer with calculated scores; otherwise (or when the viewer chose Global)
  // the house perspective serves — `house: true` forces the unauthenticated view.
  const signedIn = useHasSession();
  const calcDone = hasOwnScores(me?.pubkey);
  const { pov: scorePov } = useScorePov();
  const [scoreExplainOpen, setScoreExplainOpen] = useState(false);
  const myPov = signedIn && calcDone && scorePov === "personalized";

  // Filter & sort panel (toggled by the icon next to the title). Both map 1:1 to
  // server params — tier filters, order sorts by trust score — so pagination
  // stays honest (no client-side reshuffling of partial pages).
  // They stay on the history entry, with the search and how far the list was paged: Back
  // from a person finds it as it was left.
  const [filtersOpen, setFiltersOpen] = useEntryState("connections.filtersOpen", false);
  const [tierFilter, setTierFilter] = useEntryState<ConnectionTierFilter>("connections.tier", "all");
  // Decision 7, with a constraint: the backend's `tier` filter is one bucket at a
  // time and can't express "Verified = every tier above the line", so under
  // Simple the five-shade chips are hidden rather than mislabelled. The rows'
  // coins already show the bucket.
  const [granularity] = useTierGranularity();
  const [sortOrder, setSortOrder] = useEntryState<"desc" | "asc">("connections.order", "desc");
  // Keyword search through the list (issue #310): the backend has no search
  // for these, so the rows loaded here are matched in the browser by name,
  // handle or key — the way to find someone followed minutes ago who scores
  // too low for the site's search to surface yet.
  const [query, setQuery] = useEntryState("connections.query", "");
  const searching = query.trim().length > 0;

  // Subject profile — reuse SharePage's cache key so a click from /p/:id is warm.
  const liveSubject = useLiveProfile(pubkey, relayHints).profile;

  const view: ConnectionView = { myPov, tier: tierFilter, order: sortOrder };
  const queryClient = useQueryClient();
  const connQuery = useInfiniteQuery({
    ...connectionListOptions(pubkey, list ?? "followers", view),
    enabled: !!pubkey && !!list,
    placeholderData: () => (list ? followersFromProfile(queryClient, pubkey, list, view) : undefined),
  });
  // Standing in, not the answer: the profile's few, while the list is on its way.
  const opening = connQuery.isPlaceholderData;

  // One page is fetched ahead of what is shown, so "Show more" has it already. Not on a
  // connection that can't spare it, where the button asks.
  const [pagesShown, setPagesShown] = useEntryState("connections.pages", 1);
  const pagesHeld = connQuery.data?.pages.length ?? 0;
  const ahead = useConnectionSpeed() === "normal" ? 1 : 0;
  const { hasNextPage, isFetching, isFetchNextPageError, fetchNextPage } = connQuery;
  useEffect(() => {
    if (opening || isFetching || isFetchNextPageError || !hasNextPage || !pagesHeld) return;
    if (pagesHeld < pagesShown + ahead) void fetchNextPage();
  }, [opening, isFetching, isFetchNextPageError, hasNextPage, pagesHeld, pagesShown, ahead, fetchNextPage]);
  const showMore = () => {
    setPagesShown(Math.min(pagesShown, pagesHeld) + 1);
    // One that failed is tried again by hand only.
    if (isFetchNextPageError) void fetchNextPage();
  };
  /** Asked for a page that isn't here yet. */
  const readingMore = connQuery.isFetchingNextPage && pagesShown > pagesHeld;

  // A search covers the whole list: the person wanted may be on page eleven,
  // so while a query is typed every page is read, cursor after cursor, under
  // the same filters. Its own query, apart from the paged one, so browsing
  // without a query still pages by hand and nothing is re-fetched on clear.
  const wholeList = useQuery({
    queryKey: ["share-conn-all", pubkey, list, myPov, tierFilter, sortOrder],
    queryFn: async () => {
      const all: GraphEntry[] = [];
      let cursor: string | undefined;
      do {
        const page = await fetchConnectionPage(
          pubkey,
          list!,
          { myPov, tier: tierFilter, order: sortOrder },
          cursor,
          SEARCH_PAGE,
        );
        all.push(...page.items);
        cursor = page.next_cursor || undefined;
      } while (cursor);
      return all;
    },
    enabled: searching && !!pubkey && !!list,
    staleTime: 5 * 60_000,
    retry: false,
  });

  const loaded = useMemo(() => (connQuery.data?.pages ?? []).flatMap((pg) => pg.items), [connQuery.data]);
  // Under a search, the whole list once it's read; the pages so far meanwhile.
  const paged = useMemo(
    () => (connQuery.data?.pages ?? []).slice(0, pagesShown).flatMap((pg) => pg.items),
    [connQuery.data, pagesShown],
  );
  const items = searching ? (wholeList.data ?? loaded) : paged;
  const readingRest = searching && !wholeList.data;
  // The page fetched ahead has its names asked for too.
  const pubkeys = useMemo(() => toPubkeys(searching ? items : loaded), [searching, items, loaded]);
  const influence = useMemo(() => toInfluenceMap(items), [items]);

  const profileMap = useLiveProfiles(pubkeys);
  const shown = useMemo(() => {
    if (!searching) return items;
    return items.filter((entry) => {
      const pk = typeof entry === "string" ? entry : entry.pubkey;
      return personMatches(query, { pubkey: pk, ...(profileMap?.get(pk) ?? {}) });
    });
  }, [items, searching, query, profileMap]);

  // For the "reporters" view, fetch the actual NIP-56 (kind 1984) reports from
  // relays so each row can show the report's type, time, and reason — the same
  // data the profile page surfaces. Progressive: rows render from the API first,
  // then annotate as reports resolve. Rows with no matched report stay plain.
  const reportsQuery = useStoreEvents(
    pubkey && cfg?.kind === "reported_by" ? `conn-reports:${pubkey}` : null,
    pubkey && cfg?.kind === "reported_by" ? [{ kinds: [1984], "#p": [pubkey] }] : null,
    // Fills the store; the reports are read back from it below.
    async () => void (await fetchReportsForPubkey(pubkey)),
  );
  const reportMap = useMemo(() => {
    const m = new Map<string, ReportMetadata>();
    for (const r of reportsQuery.events.map((e) => reportAbout(e, pubkey))) {
      const prev = m.get(r.reporterPubkey);
      if (!prev || r.timestamp > prev.timestamp) m.set(r.reporterPubkey, r);
    }
    return m;
  }, [reportsQuery.events, pubkey]);

  // Guard rails — bad share id or unknown list type.
  // `replace`, never push. wouter's <Redirect> PUSHES by default, and these are
  // guards that can fire transiently: on the first render after an in-app
  // navigation `useRoute` hasn't matched yet, so `rawId` is empty, `decoded` is
  // null, and this fired — shoving "/" into history BETWEEN the profile and this
  // list. The page then rendered correctly, so nothing looked wrong until the
  // user pressed Back and landed on the home page having lost their place.
  // A guard redirect must only ever REPLACE the entry it rejects.
  // Params not resolved yet is NOT a bad URL. `useRoute` can return null params
  // on the first render after an in-app navigation, making `rawId` empty and
  // `decoded` null — and redirecting on that rewrote history for a URL that was
  // about to be perfectly valid, which is what sent people to the home page when
  // they pressed Back. Wait for the route instead; only a rawId that genuinely
  // fails to decode is a bad link.
  if (!rawId) return null;
  if (!decoded) return <Redirect to="/" replace />;
  if (!cfg) return <Redirect to={`/p/${rawId}`} replace />;

  const subject = (liveSubject ?? {}) as Record<string, string | undefined>;
  const subjectName = nameIn(subject) || (pubkey ? npubFromPubkey(pubkey).slice(0, 12) + "…" : "this profile");
  const loading = connQuery.isLoading;

  // "What does verified mean?" popover — POV-aware so it nudges the right next
  // step: sign in (logged out) → watch calculation (calculating) → tune it (yours).
  const povLink = "font-medium text-brand-primary hover:text-brand-primary-hover";
  const currentPath = `/p/${rawId}/${type}`;
  const verifiedPopover = !signedIn ? (
    <>
      <p>
        <strong className="font-semibold text-slate-700 dark:text-slate-200">Verified</strong> means an account the
        network vouches for — its score clears the threshold, so bots and unknown accounts don't count.
      </p>
      <p className="mt-1.5">
        Right now you're seeing{" "}
        <strong className="font-semibold text-slate-700 dark:text-slate-200">Brainstorm's</strong> point of view.{" "}
        <Link href={`/login?next=${encodeURIComponent(currentPath)}`} className={povLink}>
          Sign in
        </Link>{" "}
        to switch to <em>your own</em> network — once your scores are calculated.
      </p>
      <Link href="/what-is-wot" className={`mt-2 inline-block ${povLink}`}>
        Learn how it works →
      </Link>
    </>
  ) : !calcDone ? (
    <>
      <p>
        <strong className="font-semibold text-slate-700 dark:text-slate-200">Verified</strong> means an account the
        network vouches for — bots and unknown accounts don't count.
      </p>
      <p className="mt-1.5">
        You're signed in, but{" "}
        <strong className="font-semibold text-slate-700 dark:text-slate-200">
          your scores are still being calculated
        </strong>
        . Until they're ready, this shows Brainstorm's point of view.
      </p>
      <Link href="/dashboard" className={`mt-1 inline-block ${povLink}`}>
        Check your dashboard →
      </Link>
      <Link href="/what-is-wot" className={`mt-2 block ${povLink}`}>
        Learn how it works →
      </Link>
    </>
  ) : (
    <>
      <p>
        <strong className="font-semibold text-slate-700 dark:text-slate-200">Verified</strong> means an account{" "}
        <em>your own</em> network vouches for — the accounts{" "}
        <strong className="font-semibold text-slate-700 dark:text-slate-200">you</strong> trust decide who counts.
      </p>
      <p className="mt-1.5">
        You're seeing your own point of view. Tune the threshold in{" "}
        <Link href="/settings?tab=trust" className={povLink}>
          Settings
        </Link>{" "}
        — Relax, Default, or Strict.
      </p>
      <Link href="/what-is-wot" className={`mt-2 inline-block ${povLink}`}>
        Learn how it works →
      </Link>
    </>
  );

  return (
    <div className="flex min-h-page flex-col bg-[#F8FAFC] font-sans text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* The public pages' header — B mark, the shared search box, account — so
          search stays one tap away below a profile too, with Back pinned in it. */}
      <PublicPageHeader
        // Pops history rather than navigating to the profile. As a <Link> this
        // PUSHED a duplicate entry, so "Back" moved the user forward: the
        // stack became [profile, list, profile] and the browser's own Back
        // then returned to the list they'd just left. Do that across a few
        // profiles and the stack fills with duplicates — back-tapping
        // retraces the loop instead of retreating, and eventually overshoots
        // to wherever the session began.
        //
        // A <button>, not an <a>: same shape AlertsPage / InsightsPage /
        // ReadingPage / ProfilePage already use for their back controls, and
        // it can't fall through to a full document navigation the way an
        // anchor does if the handler ever declines to preventDefault. Nobody
        // needs to open "Back" in a new tab. `navigate` is the cold-deep-link
        // fallback when there's no history to pop.
        back={{ label: `Back to ${subjectName.split(" ")[0]}`, onClick: () => goBack(`/p/${rawId}`) }}
      />

      <main className={cn(pageWidth("standard"), "flex-1 py-6")}>
        <div className="mb-5">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-brand-accent/30 bg-brand-deep/5 text-brand-deep">
              <Users className="h-4 w-4" />
            </span>
            <h1
              className="text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 sm:text-xl"
              style={{ fontFamily: "var(--font-display)" }}
              data-testid="conn-title"
            >
              {cfg.title(subjectName)}
            </h1>
            {cfg.verifiedOnly && <InfoHint label="What does verified mean?">{verifiedPopover}</InfoHint>}
            <button
              type="button"
              onClick={() => setFiltersOpen((o) => !o)}
              aria-expanded={filtersOpen}
              className={`ml-auto inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border transition-colors ${filtersOpen || tierFilter !== "all" || sortOrder !== "desc" ? "border-brand-primary/25 bg-brand-primary/10 text-brand-primary" : "border-slate-200 bg-white text-slate-500 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400 dark:hover:bg-slate-800"}`}
              title="Filter & sort"
              data-testid="conn-filter-toggle"
            >
              <SlidersHorizontal className="h-4 w-4" />
            </button>
          </div>
          {!loading && items.length > 0 && (
            <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400" data-testid="conn-subtitle">
              {cfg.subtitle(subjectName)}
            </p>
          )}
          {/* Whose scores these are, on its own line in the reading path — it
              reframes every score and the tier buckets. The switch itself lives in
              the account menu, on every page; this line only states the result. */}
          <div
            className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-slate-600 dark:text-slate-300"
            data-testid="conn-perspective"
          >
            <span>{networkPerspective({ signedIn, calcDone, scorePov }).label}</span>
            <button
              type="button"
              onClick={() => setScoreExplainOpen(true)}
              className="text-xs font-medium text-brand-link hover:underline"
              data-testid="conn-perspective-explain"
            >
              What is this?
            </button>
          </div>

          <label className="relative mt-3 block">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search this list by name or key"
              aria-label="Search this list"
              autoComplete="off"
              className="h-10 w-full rounded-xl border border-slate-200 bg-white pl-9 pr-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-brand-primary/40 focus:outline-none focus:ring-2 focus:ring-brand-primary/20 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500"
              data-testid="conn-search"
            />
            {searching && (
              <button
                type="button"
                onClick={() => setQuery("")}
                aria-label="Clear search"
                className="absolute right-2 top-1/2 inline-flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800"
                data-testid="conn-search-clear"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </label>

          {filtersOpen && (
            <div
              className="mt-3 space-y-2.5 rounded-xl border border-slate-200 bg-white p-3 shadow-sm dark:border-slate-800 dark:bg-slate-900"
              data-testid="conn-filter-panel"
            >
              {/* Five tier chips plus an inline label can't fit 390px, so they used
                  to wrap onto a second (and ragged third) line. The label now sits
                  above and the chips ride a single horizontally-scrollable line —
                  the familiar mobile filter-chip pattern, and it can't re-wrap on a
                  narrower phone. `-mx-3 px-3` bleeds the scroll area to the card
                  edge so it reads as scrollable; from `sm:` up there's room, so it
                  reverts to a plain wrapping row. Scrollbars are hidden app-wide. */}
              {granularity === "detailed" && (
                <div>
                  <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wide text-slate-400 dark:text-slate-500">
                    Trust level
                  </span>
                  <div className="-mx-3 flex gap-1.5 overflow-x-auto px-3 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0">
                    {(
                      [
                        ["all", "All"],
                        ["high", TIER_LABELS.high],
                        ["medium_high", TIER_LABELS.trusted],
                        ["medium", TIER_LABELS.neutral],
                        ["medium_low", TIER_LABELS.low],
                      ] as const
                    ).map(([value, label]) => (
                      <button
                        key={value}
                        type="button"
                        onClick={() => {
                          setTierFilter(value);
                          setPagesShown(1);
                        }}
                        className={`shrink-0 whitespace-nowrap rounded-full border px-2.5 py-1 text-xs font-semibold transition-colors ${tierFilter === value ? "border-brand-primary/25 bg-brand-primary/10 text-brand-primary" : "border-slate-200 bg-white text-slate-500 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400 dark:hover:bg-slate-800"}`}
                        data-testid={`conn-filter-${value}`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              <div>
                <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wide text-slate-400 dark:text-slate-500">
                  Sort
                </span>
                <div className="-mx-3 flex gap-1.5 overflow-x-auto px-3 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0">
                  {(
                    [
                      ["desc", "Most trusted first"],
                      ["asc", "Least trusted first"],
                    ] as const
                  ).map(([value, label]) => (
                    <button
                      key={value}
                      type="button"
                      onClick={() => {
                        setSortOrder(value);
                        setPagesShown(1);
                      }}
                      className={`shrink-0 whitespace-nowrap rounded-full border px-2.5 py-1 text-xs font-semibold transition-colors ${sortOrder === value ? "border-brand-primary/25 bg-brand-primary/10 text-brand-primary" : "border-slate-200 bg-white text-slate-500 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400 dark:hover:bg-slate-800"}`}
                      data-testid={`conn-sort-${value}`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:divide-slate-800/60 dark:border-slate-800 dark:bg-slate-900">
          {loading ? (
            Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="flex animate-pulse items-center gap-3 px-3 py-3" data-testid="conn-skeleton">
                <div className="h-9 w-9 shrink-0 rounded-full bg-slate-100 dark:bg-slate-800" />
                <div className="h-10 w-10 shrink-0 rounded-full bg-slate-100 dark:bg-slate-800" />
                <div className="flex-1 space-y-1.5">
                  <div className="h-3 w-32 rounded bg-slate-100 dark:bg-slate-800" />
                  <div className="h-2.5 w-24 rounded bg-slate-100 dark:bg-slate-800" />
                </div>
              </div>
            ))
          ) : items.length === 0 ? (
            <p className="px-4 py-10 text-center text-sm text-slate-400 dark:text-slate-500" data-testid="conn-empty">
              {cfg.empty}
            </p>
          ) : shown.length === 0 && !readingRest ? (
            <p
              className="px-4 py-10 text-center text-sm text-slate-400 dark:text-slate-500"
              data-testid="conn-search-empty"
            >
              No one matching “{query.trim()}” in this list.
            </p>
          ) : shown.length === 0 ? (
            <p
              className="flex items-center justify-center gap-2 px-4 py-10 text-center text-sm text-slate-400 dark:text-slate-500"
              data-testid="conn-search-reading"
            >
              <Loader2 className="h-4 w-4 animate-spin" /> Reading the rest of the list…
            </p>
          ) : (
            shown.map((entry) => {
              const pk = typeof entry === "string" ? entry : entry.pubkey;
              const inf = influence.get(pk) ?? null;
              const p = profileMap?.get(pk);
              const score = typeof inf === "number" ? Math.min(1, Math.max(0, inf)) : null;
              const rm = cfg.kind === "reported_by" ? reportMap.get(pk) : undefined;
              return (
                <PersonListRow
                  key={pk}
                  pubkey={pk}
                  displayName={nameIn(p)}
                  picture={p?.picture}
                  nip05={p?.nip05}
                  score={score}
                  pov={scorePov}
                  testId={`conn-row-${pk.slice(0, 8)}`}
                  // Only where there is a button: otherwise the row keeps its chevron.
                  actions={
                    me?.pubkey && me.pubkey !== pk ? <MessageButton compact pubkey={pk} name={nameIn(p)} /> : undefined
                  }
                  meta={
                    rm && (
                      <div
                        className="mt-1 flex flex-wrap items-center gap-1.5"
                        data-testid={`conn-report-${pk.slice(0, 8)}`}
                      >
                        <span
                          className={`inline-flex items-center rounded border px-1.5 py-px text-[10px] font-medium ${REPORT_TYPE_BADGE_COLORS[rm.reportType] || REPORT_TYPE_BADGE_COLORS.other}`}
                        >
                          {rm.reportType}
                        </span>
                        <span className="text-[10px] text-slate-400 dark:text-slate-500">
                          {formatReportTime(rm.timestamp)}
                        </span>
                        {rm.reason && (
                          <span
                            className="max-w-[160px] truncate text-[10px] italic text-slate-400 dark:text-slate-500"
                            title={rm.reason}
                          >
                            "{rm.reason}"
                          </span>
                        )}
                      </div>
                    )
                  }
                />
              );
            })
          )}
        </div>

        {readingRest && shown.length > 0 && (
          <p
            className="mt-3 flex items-center justify-center gap-2 text-xs text-slate-400 dark:text-slate-500"
            data-testid="conn-search-reading"
          >
            <Loader2 className="h-3.5 w-3.5 animate-spin" /> Reading the rest of the list…
          </p>
        )}
        {!searching && opening && (
          <p
            className="mt-3 flex items-center justify-center gap-2 text-xs text-slate-400 dark:text-slate-500"
            data-testid="conn-opening"
          >
            <Loader2 className="h-3.5 w-3.5 animate-spin" /> Reading the list…
          </p>
        )}
        {!searching && (connQuery.hasNextPage || pagesHeld > pagesShown) && (
          <button
            type="button"
            onClick={showMore}
            disabled={readingMore}
            className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-brand-primary py-2.5 text-sm font-semibold text-white transition-colors hover:bg-brand-primary-hover disabled:opacity-50"
            data-testid="conn-load-more"
          >
            {readingMore ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            Show more
          </button>
        )}
      </main>
      <TrustScoreModal open={scoreExplainOpen} onOpenChange={setScoreExplainOpen} />
    </div>
  );
}
