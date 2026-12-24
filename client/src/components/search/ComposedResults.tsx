/**
 * The composed Top page — Google's front-page anatomy, honestly
 * earned: parallel sections, each ranked by what matters for THAT section.
 * People answer in ~0.5s and paint first; Latest asks the relay for
 * sort:recent (the news cluster — where the Liverpool fan's transfer news
 * lives); Articles keep best-match; Happening collapses recurring events;
 * Media rides a compact row. Sections with nothing to show don't render.
 */
import { useCompromisedRing } from "@/hooks/useCompromised";
import { CompromisedMark } from "@/components/compromised/CompromisedMark";
import { type PreviewSlot, useListKinds, type ListKindSearch } from "@/hooks/useListKinds";
import { useSearchEmptyAddOn } from "@/hooks/useSearchEmptyAddOn";
import { mergePointedHits, useHandlePointers } from "@/hooks/useHandlePointers";
import { Fragment, memo, useEffect, useMemo, useRef, type ReactNode } from "react";
import { isKey } from "@/lib/searchQuery";
import { orderTopSections, type TopSection } from "@/lib/topOrder";
import { ListingCard, PodcastIndexSongCard, TrackCard, WavlakeSongCard } from "@/components/search/cards";
import { parseListing } from "@/lib/listing";
import { cardGroupOf, foldProductHits, type ProductCardGroup } from "@/lib/listingVariants";
import { noteTitle } from "@/lib/noteTitle";
import { useWavlakeSongs } from "@/hooks/useWavlakeSongs";
import { usePodcastIndexMusic } from "@/hooks/usePodcastIndexMusic";
import { filterPodcastIndex } from "@/lib/dlists";
import { parseTrack } from "@/lib/trackEvent";
import { setPlaylist } from "@/lib/audioPlayer";
import { Clock, HelpCircle, Tag } from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { DefaultAvatarImg } from "@/components/share/DefaultAvatarImg";
import { useTierRing, QuietTrustChrome } from "@/components/score/VerificationCoin";
import { useAuthorScores } from "@/hooks/useAuthorScores";
import { kindTypeLabel } from "@/lib/kindLabel";
import {
  ArticlesBento,
  MediaTiles,
  TopStories,
  hasCover,
  hasVisual,
  pickTopStories,
} from "@/components/search/RichSections";
import { collapseHits } from "@/lib/searchCollapse";
import { SorryPage } from "@/components/sorry/SorryPage";
import { retryNow } from "@/lib/serverStatus";
import { ClusterRows, Section, SectionSkeleton, mergeSnapshots, useSectionStream } from "@/components/search/sections";
import type { PanelSections } from "@/components/search/KnowledgePanel";
import { rememberKey } from "@/lib/searchMemory";
import { type FirstPage, headStartMounted, type HeadStartResult, offerHeadStart } from "@/lib/headStart";
import { EventRow } from "@/components/search/EventRow";
import { ListItemResults } from "@/components/search/ListItemResults";
import { useEventRsvps } from "@/hooks/useEventRsvps";
import { isMediaFile, isSoundtrackFile } from "@/lib/fileMetadata";

/** A file-metadata hit stays in Media only when the file is a picture, a video or a sound. */
function dropNonMediaFiles<T extends { hits: SearchHit[] } | null | undefined>(section: T): T {
  if (!section) return section;
  const hits = section.hits.filter(
    (h) => h.event.kind !== 1063 || (isMediaFile(h.event) && !isSoundtrackFile(h.event)),
  );
  return hits.length === section.hits.length ? section : ({ ...section, hits } as T);
}
import { isFeedAccount } from "@/lib/feedAccount";
import type { HitCluster } from "@/lib/searchCollapse";
import { filterEventsByWhen } from "@/lib/eventFilters";
import { clientFilterHits, countBelowLine } from "@/lib/clientFilters";
import { applyFilters, latestFloor, liftQuery, queryWords, readFilters } from "@/lib/searchSyntax";
import { Link } from "wouter";
import { useNetworkReach } from "@/hooks/useNetworkReach";
import { useSpecsForKind } from "@/hooks/useSpecsForKind";
import { visitedPubkeys } from "@/lib/recentSearches";
import { useWheelScrollX } from "@/hooks/useWheelScrollX";
import { UNKNOWN_EXPLAINER, bucketFor } from "@/lib/trustLadder";
import { getDisplayLabel, type SearchResult } from "@/lib/profileSearch";
import {
  kind0ToSearchResult,
  bandKindsForTab,
  type SearchGroup,
  type SearchHit,
  type SearchPov,
  type SearchSnapshot,
  type SearchTab,
} from "@/services/search";
import { Chip } from "@/components/ui/chip";
import { useSearchTags } from "@/hooks/useSearchTags";
import {
  matchedTagChip,
  leadCarriersByRank,
  leadingCarriers,
  mergeCarrierHits,
  rankCarriers,
  tagsCarriedBy,
  type TagChip,
} from "@/lib/tagCarrierPeople";
import { leadingTags } from "@/lib/tagMatch";
import { scopeOf } from "@/lib/searchSyntax";

/** Compact person chip for the People strip. */
function PersonChip({
  person,
  score,
  visited,
  tag,
  pointedBy,
  onOpen,
  onPrefetchEnter,
  onPrefetchLeave,
}: {
  person: SearchResult;
  score: number | null;
  visited: boolean;
  /** The names profiles used that matched the words and use this account's handle (hooks/useHandlePointers). */
  pointedBy?: string[];
  /** The tag the words matched, if this person carries it. */
  tag?: TagChip;
  onOpen: (p: SearchResult) => void;
  onPrefetchEnter?: (p: SearchResult) => void;
  onPrefetchLeave?: (p: SearchResult) => void;
}) {
  const tierRing = useTierRing();
  const compromisedRing = useCompromisedRing(person.pubkey);
  const pk8 = person.pubkey.slice(0, 8);
  // Nearly everyone here is verified by construction — the relay ranks
  // through the web of trust — so the strip says nothing about it. Only the
  // exception is marked: a person no one in the network has vouched for.
  const outside = typeof score === "number" && bucketFor(score, false) === "unknown";
  return (
    <button
      type="button"
      onClick={() => onOpen(person)}
      onMouseEnter={() => onPrefetchEnter?.(person)}
      onMouseLeave={() => onPrefetchLeave?.(person)}
      title={outside ? `${getDisplayLabel(person)} · ${UNKNOWN_EXPLAINER}` : getDisplayLabel(person)}
      className="flex w-28 shrink-0 flex-col items-center gap-1.5 rounded-xl border border-slate-100 bg-white/70 p-3 transition-all hover:border-slate-200 hover:shadow-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-accent/40 dark:border-slate-800/60 dark:bg-slate-900/70 dark:hover:border-slate-800"
      data-testid={`serp-person-${pk8}`}
    >
      <span className="relative">
        <Avatar
          className={`h-12 w-12 border-2 border-slate-200/80 dark:border-slate-800/80 ${compromisedRing ?? tierRing(score) ?? ""}`}
        >
          {person.picture ? <AvatarImage src={person.picture} alt="" className="object-cover" /> : null}
          <AvatarFallback className="overflow-hidden">
            <DefaultAvatarImg />
          </AvatarFallback>
        </Avatar>
        {outside && (
          <span
            className="absolute -bottom-0.5 -right-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-slate-300 text-white ring-2 ring-white dark:bg-slate-600 dark:ring-slate-900"
            aria-label="Outside your network"
            data-testid={`person-outside-${pk8}`}
          >
            <HelpCircle className="h-3 w-3" strokeWidth={2.5} />
          </span>
        )}
      </span>
      <span className="w-full truncate text-center text-xs font-semibold text-slate-800 dark:text-slate-100">
        {getDisplayLabel(person)}
      </span>
      <CompromisedMark pubkey={person.pubkey} />
      {/* The strip has no right edge, so the tag sits under the name; the
          card is a button, so the tag is a label here — the People tab and
          the tag row above are the way in. */}
      {tag && (
        <Chip
          tone="brand"
          size="sm"
          icon={Tag}
          className="max-w-full"
          title={`Tagged ${tag.name} by ${tag.people === 1 ? "1 person" : `${tag.people ?? 0} people`}`}
          data-testid={`strip-person-tag-${pk8}`}
        >
          <span className="truncate">{tag.name}</span>
        </Chip>
      )}
      {/* Why this face is here though its own profile lacks the words: said as evidence, in full on hover. */}
      {pointedBy && pointedBy.length > 0 && (
        <span
          className="w-full truncate text-center text-[10px] text-slate-500 dark:text-slate-400"
          title={`Profiles named ${pointedBy.map((n) => `“${n}”`).join(", ")} use this account's handle`}
          data-testid={`strip-person-pointers-${pk8}`}
        >
          Handle used by “{pointedBy[0]}”
        </span>
      )}
      {visited && (
        <span
          className="inline-flex items-center gap-0.5 text-[10px] text-slate-400 dark:text-slate-500"
          data-testid={`visited-${pk8}`}
        >
          <Clock className="h-2.5 w-2.5" /> Visited
        </span>
      )}
    </button>
  );
}

/** People first, feeds after — a stable partition, so the relay's order
 *  holds within each half and nothing is dropped. */
function peopleFirst(clusters: HitCluster[]): HitCluster[] {
  return [
    ...clusters.filter((c) => !isFeedAccount(c.primary.author)),
    ...clusters.filter((c) => isFeedAccount(c.primary.author)),
  ];
}

/** A stream that has not answered yet — no hits and no end-of-stored-events. */
function stillLoading(snapshot: SearchSnapshot | null): boolean {
  return !snapshot || (!snapshot.eose && !snapshot.error && snapshot.hits.length === 0);
}

const TOP: SearchGroup = "search-top";

/**
 * What the Top page asks each section for. index.html's head start asks
 * the same thing before the bundle lands, so the two must agree — headStart.test
 * holds them to it.
 */
export const TOP_SECTIONS = {
  people: { limit: 8, recent: false },
  notes: { limit: 10, recent: true },
  // Articles lead with relevance where words were typed, which is the only
  // shape the head start runs for.
  articles: { limit: 5, recent: false },
  events: { limit: 12, recent: true },
  live: { limit: 8, recent: true },
  media: { limit: 8, recent: true },
  music: { limit: 12, recent: false },
  shop: { limit: 12, recent: false },
} as const;

/** A section's head start, plus whether the relay finished giving it. */
interface Seeds {
  /** It is still answering: what its sections follow. */
  follow?: HeadStartResult["follow"];
  people: SearchHit[];
  notes: SearchHit[];
  articles: SearchHit[];
  events: SearchHit[];
  live: SearchHit[];
  media: SearchHit[];
  music: SearchHit[];
  shop: SearchHit[];
  /** The relay answered the head start in full, so a section may ask for what came since. */
  complete?: boolean;
  /** The people's own answer is whole: they may, though the rest is still coming. */
  peopleComplete?: boolean;
}

type SeedTab = Exclude<keyof Seeds, "complete" | "peopleComplete" | "follow">;

const EMPTY_SEEDS: Seeds = {
  people: [],
  notes: [],
  articles: [],
  events: [],
  live: [],
  media: [],
  music: [],
  shop: [],
};

/** Content fades into the place its skeleton held (index.css's fadeIn keyframes). */
const FADE = "motion-safe:animate-[fadeIn_0.3s_ease-out]";

/** Search's composed page — quiet trust chrome wherever it is mounted. */
export const ComposedResults = memo(function ComposedResults(props: ComposedResultsProps) {
  return (
    <QuietTrustChrome>
      <ComposedResultsBody {...props} />
    </QuietTrustChrome>
  );
});

type ComposedResultsProps = Parameters<typeof ComposedResultsBody>[0];

function ComposedResultsBody({
  query,
  pov,
  userPubkey,
  onTabChange,
  onOpenProfile,
  onQueryRewrite,
  personMedia = [],
  onSections,
  onSectionHits,
  seeds: remembered,
  peopleSeedIsGuess,
  onOpenKind,
  answeredAt,
  onPrefetchEnter,
  onPrefetchLeave,
}: {
  query: string;
  pov: SearchPov;
  userPubkey?: string;
  onTabChange: (t: SearchTab) => void;
  /** Rewrites the box — the floor's "Show everyone" adds include:spam. */
  onQueryRewrite?: (next: string) => void;
  /** When the query IS a person: their own media, which leads the Media section. */
  personMedia?: SearchHit[];
  /** The sections the knowledge panel would otherwise ask the relay for itself. */
  onSections?: (sections: PanelSections) => void;
  /** What every section is showing, so a reader coming back sees it at once. */
  onSectionHits?: (hits: Record<string, SearchHit[]>, answeredAt?: number) => void;
  /** What they were showing when the reader left. */
  seeds?: Record<string, SearchHit[]>;
  /** When those were the relay's whole answer, if that is recent enough to ask only for what came since. */
  answeredAt?: number;
  /** The People seed is the typeahead's guess, to be replaced by the answer. */
  peopleSeedIsGuess?: boolean;
  /** Opens a kind's own page (hooks/useListKinds): a preview's "See all". */
  onOpenKind?: (key: string) => void;
  onOpenProfile?: (person: SearchResult) => void;
  /** A person pointed at: their profile starts loading (hooks/useOpenProfile). */
  onPrefetchEnter?: (person: SearchResult) => void;
  onPrefetchLeave?: (person: SearchResult) => void;
}) {
  // Taking the head start is a one-shot with a side effect — it hands the
  // events over and closes the socket — so it happens once per query in a ref, never
  // inside a memo React is free to re-run, and stands until a render mounts (lib/headStart).
  // What the app's root offers under a search that found nothing (TierThreeProvider), where it offers anything.
  const EmptyAddOn = useSearchEmptyAddOn();
  const headRef = useRef<{ query: string; head: HeadStartResult } | null>(null);
  if (headRef.current?.query !== query) headRef.current = { query, head: offerHeadStart(query) };
  const head = headRef.current.head;
  // Left before its sections followed it, or with nobody left on it: its socket goes.
  useEffect(() => {
    headStartMounted();
    return () => head.follow?.release();
  }, [head]);

  // What the head start collected before the bundle arrived (lib/headStart),
  // dealt out to the sections by kind — the same routing the shared REQ uses.
  const seeds = useMemo(() => {
    // Kept only for a reader whose Perspective is certainly the house's — the
    // one it asked through. A signed-in reader's can settle a beat after the first
    // render (on a first visit, useCanSearchMywot waits on two lookups), and
    // house-ranked cards must not paint for someone reading through their own.
    if (remembered) return { ...EMPTY_SEEDS, ...remembered, complete: answeredAt !== undefined };
    if (userPubkey || pov !== "nosfabrica") return EMPTY_SEEDS;
    const forTab = (tab: SeedTab): SearchHit[] => {
      const kinds = new Set(bandKindsForTab(tab));
      return (
        head.events
          .filter((event) => kinds.has(event.kind))
          // As deep as the section asks: the relay can send more than that (lib/headStart).
          .slice(0, TOP_SECTIONS[tab].limit)
          .map((event) => ({ event, author: event.kind === 0 ? kind0ToSearchResult(event) : null, rank: null }))
      );
    };
    return {
      follow: head.follow,
      complete: head.complete,
      peopleComplete: head.peopleComplete,
      people: forTab("people"),
      notes: forTab("notes"),
      articles: forTab("articles"),
      events: forTab("events"),
      live: forTab("live"),
      media: forTab("media"),
      music: forTab("music"),
      shop: forTab("shop"),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, pov, userPubkey, remembered, answeredAt, head]);

  /**
   * What a section starts from. Where the relay has already answered it in full (the head start
   * finished, or memory is under a minute old), a section read newest first asks only for what has
   * happened since; a best-match one stands as it is, for newer is not better there. Cut short, or
   * recalled later than that, it asks in full; a head start still answering is followed instead.
   */
  const startFrom = (
    tab: SeedTab,
  ): { seed: SearchHit[] | undefined; since?: number; seedIsAnswer?: boolean; firstPage?: FirstPage } => {
    const seed = seeds[tab];
    if (seeds.follow) return { seed, firstPage: seeds.follow(bandKindsForTab(tab) ?? [], TOP_SECTIONS[tab].limit) };
    if (!seed?.length || !(seeds.complete || (tab === "people" && seeds.peopleComplete))) return { seed };
    const newestFirst = TOP_SECTIONS[tab].recent || (tab === "articles" && !queryWords(query));
    if (!newestFirst) return { seed, seedIsAnswer: true };
    return { seed, since: seed.reduce((newest, h) => Math.max(newest, h.event.created_at), 0) || undefined };
  };

  // On its own, and first: the relay sends a shared REQ only when nearly all of it is ready.
  const people = useSectionStream(query, "people", pov, userPubkey, TOP_SECTIONS.people.limit, {
    ...startFrom("people"),
    provisionalSeed: peopleSeedIsGuess,
  });
  // Every CONTENT section leads with what's fresh (Benjamin's call:
  // scattered timestamps read as random) — the relay sorts, we ask for
  // recent. People stays trust-ranked; there are no timestamps to scatter.
  const fresh = `${query} sort:recent`.trim();
  // Latest is the raw newest posts, so it alone reads above a trust floor (lib/searchSyntax).
  const latest = useSectionStream(latestFloor(fresh), "notes", pov, userPubkey, TOP_SECTIONS.notes.limit, {
    group: TOP,
    ...startFrom("notes"),
  });
  // Articles are evergreen: with words typed, relevance leads (recent-first
  // buried the page named "List of comedians" 26th; best match had it first).
  const articles = useSectionStream(
    queryWords(query) ? query : fresh,
    "articles",
    pov,
    userPubkey,
    TOP_SECTIONS.articles.limit,
    { group: TOP, ...startFrom("articles") },
  );
  // Happening = calendar events AND live streams, two verticals since the
  // Events split; events lead (a meetup you can still attend beats a replay).
  const happeningEvents = useSectionStream(fresh, "events", pov, userPubkey, TOP_SECTIONS.events.limit, {
    group: TOP,
    ...startFrom("events"),
  });
  const happeningLive = useSectionStream(fresh, "live", pov, userPubkey, TOP_SECTIONS.live.limit, {
    group: TOP,
    ...startFrom("live"),
  });
  const happening = useMemo(
    () =>
      mergeSnapshots(
        // Happening means now or next: past meetups don't lead the page
        // just because they were posted recently.
        happeningEvents ? { ...happeningEvents, hits: filterEventsByWhen(happeningEvents.hits, "upcoming") } : null,
        happeningLive,
      ),
    [happeningEvents, happeningLive],
  );
  const media = useSectionStream(fresh, "media", pov, userPubkey, TOP_SECTIONS.media.limit, {
    group: TOP,
    ...startFrom("media"),
  });
  // Listen: native tracks (kind 31337) that match the words — best match, not
  // recency, because "jazz" should find jazz. The kind is abused for game
  // state and ad-skip data, so only hits that parse as a song count.
  const music = useSectionStream(query, "music", pov, userPubkey, TOP_SECTIONS.music.limit, {
    group: TOP,
    ...startFrom("music"),
  });
  // Shop: things for sale that match the words — best match, since "cashmere"
  // should find cashmere. Sold, hidden and priceless are gated (lib/listing).
  const shop = useSectionStream(query, "shop", pov, userPubkey, TOP_SECTIONS.shop.limit, {
    group: TOP,
    ...startFrom("shop"),
  });
  // A typed kind (an agent's `kind:32267`, a spec page's chip) that none of
  // the sections carry would be dealt to all of them and answered by none.
  // It gets a section of its own, asking for exactly that; the eight
  // sections ask nothing for it, so this is the page's only REQ then.
  const unplacedKinds = useMemo(() => {
    const typed = liftQuery(query).kinds ?? [];
    // Placed means a section ASKS for it: a calendar or a stall is in its tab
    // but no band shows it, so a typed kind:31924 gets a section of its own.
    const placed = new Set((Object.keys(TOP_SECTIONS) as SeedTab[]).flatMap((tab) => bandKindsForTab(tab) ?? []));
    return typed.filter((k) => !placed.has(k));
  }, [query]);
  const byKind = useSectionStream(query, "top", pov, userPubkey, 20, {
    kinds: unplacedKinds,
    enabled: unplacedKinds.length > 0,
  });
  // The section says what the kind IS, once: its name in words with its
  // number, and the specs that cover it. Several specs cover most kinds (a
  // capability profile lists forty), so none is "the" definition — the
  // NIPs tab has them all.
  const kindSpecs = useSpecsForKind(unplacedKinds.length === 1 ? unplacedKinds[0] : null);
  const kindKicker = unplacedKinds
    .map((k) => {
      const label = kindTypeLabel(k);
      return label.startsWith("Kind ") ? label : `${label} · kind ${k}`;
    })
    .join(", ");

  // Which search the sections' snapshots answer: as the words or the perspective change, they
  // still hold the last one's for that one commit (set below, after every effect that reads it).
  const asked = rememberKey(query, "top", pov, userPubkey);
  const heldFor = useRef(asked);
  useEffect(() => {
    if (heldFor.current === asked) onSections?.({ asked, people, events: happeningEvents });
  }, [onSections, asked, people, happeningEvents]);

  const showing = useMemo(
    () => ({
      people: people?.hits ?? [],
      notes: latest?.hits ?? [],
      articles: articles?.hits ?? [],
      events: happeningEvents?.hits ?? [],
      live: happeningLive?.hits ?? [],
      media: media?.hits ?? [],
      music: music?.hits ?? [],
      shop: shop?.hits ?? [],
    }),
    [people, latest, articles, happeningEvents, happeningLive, media, music, shop],
  );
  const showingRef = useRef(showing);
  showingRef.current = showing;
  // When every section had its whole answer, for whoever comes back within the minute (lib/searchMemory).
  const settledAt = useRef(answeredAt);
  const allAnswered = [people, latest, articles, happeningEvents, happeningLive, media, music, shop].every(
    (s) => s?.eose && !s.error,
  );
  useEffect(() => () => onSectionHits?.(showingRef.current, settledAt.current), [onSectionHits]);
  useEffect(() => {
    if (heldFor.current !== asked) {
      heldFor.current = asked;
      settledAt.current = answeredAt;
    } else if (allAnswered) settledAt.current ??= Date.now();
  }, [allAnswered, asked, answeredAt]);

  // Words that name a tag find the people on it (the team, 2026-09-29): they
  // lead the strip wearing the tag; the relay's matches follow.
  // Both come from the search relay in one ask (hooks/useSearchTags).
  const { tags: tagMatches, carriers } = useSearchTags(scopeOf(query) ? "" : query, {
    pov,
    viewerPubkey: userPubkey,
    members: true,
  });
  // Only a tag the words name outright, with weight behind it, leads (lib/tagMatch).
  const leadPeople = useMemo(
    () => leadingCarriers(carriers.people, carriers.byPubkey, leadingTags(tagMatches, query)),
    [carriers.people, carriers.byPubkey, tagMatches, query],
  );
  // Who the search is about when their own profile lacks the words: the accounts the matched
  // profiles' handles belong to (hooks/useHandlePointers), asked of the people before the floor.
  const pointers = useHandlePointers(people?.hits ?? []);
  const carrierSets = useMemo(() => {
    const sets = new Map<string, Set<string>>();
    for (const [pubkey, tags] of carriers.byPubkey) {
      for (const t of tags) {
        const set = sets.get(t.key) ?? new Set<string>();
        set.add(pubkey);
        sets.set(t.key, set);
      }
    }
    return sets;
  }, [carriers.byPubkey]);
  // Every section's authors, the typed kind's included: without its scores the
  // floor let below-the-line accounts through there, and Verified only dropped
  // every one of its hits.
  const allHits = useMemo(
    () => [
      ...[people, latest, articles, happening, media, music, shop, byKind]
        .flatMap((s) => s?.hits ?? [])
        .map((h) => h.event.pubkey),
      ...carriers.people.map((c) => c.pubkey),
      ...pointers.hits.map((h) => h.event.pubkey),
    ],
    [people, latest, articles, happening, media, music, shop, byKind, carriers.people, pointers.hits],
  );
  const scoreOf = useAuthorScores(useMemo(() => [...new Set(allHits)], [allHits]));
  // Their order, taken once when they land and held for the query.
  const carrierRank = useMemo(
    () => (carriers.settled ? rankCarriers(leadPeople, scoreOf) : new Map<string, number>()),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [carriers.settled, leadPeople],
  );
  // The client-side filters (Verified only, reach) apply here too, so the
  // composed page and the tabs agree on what the box says.
  const clientState = readFilters(query);
  // The viewer's contact list — only when the reach filter asks for it.
  const reach = useNetworkReach(clientState.reach ? userPubkey : null);
  // The search floor, as the tabs hold it: accounts below the verified line
  // stay off every section unless the searcher asks for everyone or looks
  // through their own perspective.
  const floor = !clientState.includeSpam && pov !== "mywot";
  const filtered = (s: SearchSnapshot | null): SearchSnapshot | null =>
    s
      ? {
          ...s,
          hits: clientFilterHits(
            s.hits,
            { verifiedOnly: clientState.verifiedOnly, reach: clientState.reach, belowLine: floor },
            { scoreOf, reach },
          ),
        }
      : null;
  const hiddenBelowLine = floor
    ? countBelowLine(
        [
          ...new Map(
            [people, latest, articles, happening, media, music, shop]
              .flatMap((s) => s?.hits ?? [])
              .map((h) => [h.event.id, h]),
          ).values(),
        ],
        scoreOf,
      )
    : 0;
  const peopleF = filtered(people);
  const latestF = filtered(latest);
  const articlesF = filtered(articles);
  const happeningF = filtered(happening);
  // Kind 1063 is generic file metadata — Zap Store's installers ride it
  // beside pictures. The Media TAB keeps a 1063 only for a media mime (and
  // not a video's reusable soundtrack); the section follows the same rule,
  // or Amethyst's releases become eight grey tiles.
  const mediaF = dropNonMediaFiles(filtered(media));
  const musicF = filtered(music);
  const shopF = filtered(shop);
  const byKindF = unplacedKinds.length > 0 ? filtered(byKind) : null;
  // Products, not listings: a hoodie in ten sizes is one card (lib/listingVariants).
  // Two per seller at most, four in all — one shop's forty mugs are not the row.
  const shopRow = useMemo(() => {
    const fold = foldProductHits((shopF?.hits ?? []).filter((h) => parseListing(h.event) !== null));
    const perSeller = new Map<string, number>();
    const out: { hit: SearchHit; group: ProductCardGroup | undefined }[] = [];
    for (const h of fold.hits) {
      const n = perSeller.get(h.event.pubkey) ?? 0;
      if (n >= 2) continue;
      perSeller.set(h.event.pubkey, n + 1);
      const group = fold.groups.get(h.event.id);
      out.push({ hit: h, group: group && cardGroupOf(group) });
      if (out.length >= 4) break;
    }
    return out;
  }, [shopF]);
  // Wavlake is the second source: the same words, its catalogue. Native
  // tracks lead (Nostr's own, trust-ranked); Wavlake's fill the row.
  const wavlake = useWavlakeSongs(query, true);
  const listen = useMemo(() => (musicF?.hits ?? []).filter((h) => parseTrack(h.event) !== null).slice(0, 4), [musicF]);
  const listenWavlake = useMemo(
    () => wavlake.songs.slice(0, Math.max(0, 4 - listen.length)),
    [wavlake.songs, listen.length],
  );
  // The value-for-value lists (the team, 2026-09-24) are the third source:
  // up to three songs that answer the words, after Wavlake's. Everything
  // with words is where most searches start; with no words there are none.
  const podcastIndexAll = usePodcastIndexMusic(query.trim() !== "");
  const listenPodcast = useMemo(
    () => filterPodcastIndex(query, podcastIndexAll).songs.slice(0, 3),
    [query, podcastIndexAll],
  );
  // The row is a queue: a song that ends hands off to the next one shown.
  useEffect(() => {
    if (listen.length + listenWavlake.length + listenPodcast.length === 0) return;
    setPlaylist([
      ...listen.map((h) => parseTrack(h.event)!).map((tr) => ({ id: tr.id, src: tr.audio })),
      ...listenWavlake.map((s) => ({ id: s.id, src: s.audio })),
      ...listenPodcast.map((s) => ({ id: s.id, src: s.audio, title: s.title, artist: s.artist })),
    ]);
  }, [listen, listenWavlake, listenPodcast]);

  const visited = useMemo(() => visitedPubkeys(), []);
  // The strip scrolls with a plain mouse wheel too — same feel as the facet chips.
  const stripRef = useWheelScrollX();
  // The kinds with their own look in search, the one the words name ("books dune") first.
  const kinds = useListKinds();
  const named = useMemo(() => {
    const words = new Set(
      query
        .toLowerCase()
        .split(/\s+/)
        .map((w) => w.replace(/s$/, "")),
    );
    const names = (k: ListKindSearch) =>
      k.label
        .toLowerCase()
        .split(/\s+/)
        .some((w) => words.has(w.replace(/s$/, "")));
    return new Set(kinds.filter(names).map((k) => k.key));
  }, [kinds, query]);
  const orderedKinds = useMemo(
    () => [...kinds.filter((k) => named.has(k.key)), ...kinds.filter((k) => !named.has(k.key))],
    [kinds, named],
  );
  // Each kind is offered a place above People and one below: it takes the one above when the words
  // ask for it (they name it, or the kind's own reading — a town, a kind of place), else below.
  const kindPreviews = (slot: PreviewSlot) =>
    orderedKinds.map((k) => (
      <k.Preview
        key={`${k.key}-${slot}`}
        query={query}
        slot={slot}
        named={named.has(k.key)}
        onSeeAll={onOpenKind ? () => onOpenKind(k.key) : undefined}
      />
    ));
  const kindCommunities = useMemo(() => kinds.map((k) => k.community), [kinds]);
  const peopleOrdered = useMemo(() => {
    const hits = peopleF?.hits.filter((h) => h.author) ?? [];
    // The account the handles point at leads — unless the floor would hide it too.
    const pointed = clientFilterHits(
      pointers.hits,
      { verifiedOnly: clientState.verifiedOnly, reach: clientState.reach, belowLine: floor },
      { scoreOf, reach },
    );
    const merged = leadCarriersByRank(mergeCarrierHits(mergePointedHits(hits, pointed), leadPeople), carrierRank);
    let end = 0;
    while (end < merged.length && merged[end].event.id.startsWith("tag-carrier:")) end++;
    // Transparent on-device personalization: faces you've opened lead the relay's part.
    const tail = merged
      .slice(end)
      .sort((a, b) => Number(visited.has(b.event.pubkey)) - Number(visited.has(a.event.pubkey)));
    return [...merged.slice(0, end), ...tail];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [peopleF, visited, leadPeople, carrierRank, pointers.hits]);

  const articleClusters = useMemo(
    () => (articlesF ? peopleFirst(collapseHits(articlesF.hits, undefined, { maxPerAuthor: 2 })) : []),
    [articlesF],
  );
  // Covered pieces fill the picture grid; a coverless one is a text row
  // beneath it, never an empty tile.
  const coveredArticles = useMemo(() => articleClusters.filter((c) => hasCover(c.primary.event)), [articleClusters]);
  const articleRows = useMemo(
    () => [...coveredArticles.slice(4), ...articleClusters.filter((c) => !hasCover(c.primary.event))],
    [articleClusters, coveredArticles],
  );
  // Who is going to what Happening shows — one request for the section.
  const calendarAddr = (e: { kind: number; pubkey: string; tags: string[][] }) =>
    `${e.kind}:${e.pubkey}:${e.tags.find((t) => t[0] === "d")?.[1] ?? ""}`;
  const happeningEventAddrs = useMemo(
    () =>
      happeningF
        ? happeningF.hits
            .filter((h) => h.event.kind === 31922 || h.event.kind === 31923)
            .map((h) => calendarAddr(h.event))
        : [],
    [happeningF],
  );
  const happeningRsvps = useEventRsvps(happeningEventAddrs);
  const happeningClusters = useMemo(
    () => (happeningF ? collapseHits(happeningF.hits, undefined, { maxPerAuthor: 2 }) : []),
    [happeningF],
  );

  const sections = [peopleF, latestF, articlesF, happeningF, mediaF, musicF, shopF, ...(byKindF ? [byKindF] : [])];
  const anyContent =
    sections.some((s) => (s?.hits.length ?? 0) > 0) || listenWavlake.length > 0 || personMedia.length > 0;
  const allSettled = sections.every((s) => s?.eose || s?.error);
  /** The search servers failed and nothing of theirs came: not the same as nothing found. */
  const down = sections.some((s) => s?.down) && !sections.some((s) => s?.hits.length);
  // EVERY section collapses near-duplicates — live verification found the
  // Latest section dominated by one author's three near-identical posts
  // within minutes of shipping the Happening-only version.
  const clustersOf = (
    snapshot: SearchSnapshot | null,
    exclude?: Set<string>,
    opts: { showType?: boolean; peopleFirst?: boolean } = {},
  ) => {
    const clusters = snapshot
      ? collapseHits(
          snapshot.hits.filter((h) => !exclude?.has(h.event.id)),
          undefined,
          { maxPerAuthor: 2 },
        )
      : [];
    return (opts.peopleFirst ? peopleFirst(clusters) : clusters).map((c) => (
      <ClusterRows
        contentFirst
        key={c.primary.event.id}
        cluster={c}
        scoreOf={scoreOf}
        query={query}
        showType={opts.showType ?? true}
      />
    ));
  };
  // Google leads its news with a Top stories strip: pictured news-shaped
  // notes become cards, the rest stay rows beneath.
  const topStories = useMemo(() => (latestF ? pickTopStories(latestF.hits) : []), [latestF]);
  const storyIds = useMemo(() => new Set(topStories.map((s) => s.hit.event.id)), [topStories]);
  const storiesRef = useWheelScrollX();
  // Media tiles: anything with a picture or a video; the odd text-only media
  // event (a bare file, say) still gets a row.
  // The person's own media leads the tiles, newest first; the stream's fill in.
  const mediaTiles = useMemo(() => {
    // Newest first, one tile per title (a show reposts an episode), six at most —
    // the Media tab has the rest.
    const seenTitles = new Set<string>();
    const own = [...personMedia]
      .filter((h) => hasVisual(h.event))
      .sort((a, b) => b.event.created_at - a.event.created_at)
      .filter((h) => {
        const key = noteTitle(h.event.content).toLowerCase() || h.event.id;
        if (seenTitles.has(key)) return false;
        seenTitles.add(key);
        return true;
      })
      .slice(0, 6);
    const ownIds = new Set(own.map((h) => h.event.id));
    const rest = (mediaF?.hits ?? []).filter((h) => hasVisual(h.event) && !ownIds.has(h.event.id));
    return [...own, ...rest];
  }, [mediaF, personMedia]);
  const mediaTileIds = useMemo(() => new Set(mediaTiles.map((h) => h.event.id)), [mediaTiles]);

  // What the words read as, and what came back: the order follows (lib/topOrder).
  const trimmed = query.trim();
  const personQuery =
    isKey(trimmed) || trimmed.startsWith("@") || /^[\w.+-]+@[\w.-]+\.\w+$/.test(trimmed) || pointers.hits.length > 0;
  const order = orderTopSections({
    personQuery,
    counts: {
      people: peopleOrdered.length,
      latest: latestF?.hits.length ?? 0,
      articles: articlesF?.hits.length ?? 0,
      shop: shopRow.length,
      listen: listen.length + listenWavlake.length + listenPodcast.length,
      happening: happeningClusters.length,
      media: (mediaF?.hits.length ?? 0) + mediaTiles.length,
    },
  });
  // Each section once, keyed; the evidence orders them (lib/topOrder).
  const parts: Record<TopSection, ReactNode> = {
    "kinds-lead": (
      <>
        {/* The kinds with a look of their own — Books, Places, GitHub accounts (hooks/useListKinds) —
          that the words ask for lead; the rest follow People. */}
        {kindPreviews("lead")}
      </>
    ),
    lists: (
      <>
        {/* A search that names any other list — "v4v songs …" — leads with its items, for everyone. */}
        <ListItemResults query={query} onTabChange={onTabChange} except={kindCommunities} />
      </>
    ),
    people: (
      <>
        {peopleOrdered.length === 0 && stillLoading(peopleF) && (
          <SectionSkeleton id="people" kicker="People" shape="people" />
        )}
        {peopleOrdered.length > 0 && (
          <Section id="people" kicker="People" tab="people" onTabChange={onTabChange} className={FADE}>
            {/* More people than fit → arrow paging, Google-carousel style.
              Touch scrolling still works; the arrows are for mouse users
              who otherwise see a stagnant strip. */}
            <div className="relative">
              <div
                ref={stripRef}
                className="-mx-1 flex gap-2.5 overflow-x-auto px-1 pb-1 [mask-image:linear-gradient(to_right,black_calc(100%_-_1.5rem),transparent)] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
                data-testid="people-strip"
              >
                {peopleOrdered.map((h) => (
                  <PersonChip
                    key={h.event.pubkey}
                    person={h.author!}
                    score={h.author!.wotRank ?? scoreOf(h.event.pubkey) ?? null}
                    visited={visited.has(h.event.pubkey)}
                    // A face card wears a tag only when it is the one searched.
                    tag={matchedTagChip(tagsCarriedBy(h.event.pubkey, carrierSets, tagMatches))}
                    pointedBy={pointers.namesOf.get(h.event.pubkey)}
                    onOpen={(p) => onOpenProfile?.(p)}
                    onPrefetchEnter={onPrefetchEnter}
                    onPrefetchLeave={onPrefetchLeave}
                  />
                ))}
              </div>
            </div>
          </Section>
        )}
      </>
    ),
    "kinds-follow": <>{kindPreviews("follow")}</>,
    latest: (
      <>
        {(latestF?.hits.length ?? 0) === 0 && stillLoading(latestF) && (
          <SectionSkeleton id="latest" kicker="Latest" shape="rows" />
        )}
        {(latestF?.hits.length ?? 0) > 0 && (
          <Section id="latest" kicker="Latest" tab="notes" onTabChange={onTabChange} className={FADE}>
            <TopStories stories={topStories} stripRef={storiesRef} />
            {/* Only notes here — no "· Note" on every row. */}
            <div className="space-y-1">{clustersOf(latestF, storyIds, { showType: false, peopleFirst: true })}</div>
          </Section>
        )}
      </>
    ),
    articles: (
      <>
        {(articlesF?.hits.length ?? 0) === 0 && stillLoading(articlesF) && (
          <SectionSkeleton id="articles" kicker="Articles" shape="bento" />
        )}
        {(articlesF?.hits.length ?? 0) > 0 && (
          <Section id="articles" kicker="Articles" tab="articles" onTabChange={onTabChange} className={FADE}>
            {/* A bento — lead + tiles — breaks the run of rows; overflow stays rows. */}
            <ArticlesBento clusters={coveredArticles} scoreOf={scoreOf} />
            {articleRows.length > 0 && (
              <div className={coveredArticles.length > 0 ? "mt-3 space-y-1" : "space-y-1"} data-testid="articles-rows">
                {/* The section says "Articles" for the rows, so an essay needs no
                  label — a spec (30817) rides here too and must not pass for one. */}
                {articleRows.map((c) => (
                  <ClusterRows contentFirst key={c.primary.event.id} cluster={c} scoreOf={scoreOf} query={query} />
                ))}
              </div>
            )}
          </Section>
        )}
      </>
    ),
    shop: (
      <>
        {shopRow.length > 0 && (
          <Section id="shop" kicker="Shop" tab="shop" onTabChange={onTabChange}>
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              {shopRow.map(({ hit: h, group }) => (
                <ListingCard
                  key={h.event.id}
                  event={h.event}
                  author={h.author}
                  score={scoreOf(h.event.pubkey)}
                  group={group}
                />
              ))}
            </div>
          </Section>
        )}
      </>
    ),
    kind: (
      <>
        {(byKindF?.hits.length ?? 0) > 0 && (
          <Section id="kind" kicker={kindKicker} onTabChange={onTabChange} className={FADE}>
            {kindSpecs.length > 0 && (
              <p className="mb-2 text-xs text-slate-500 dark:text-slate-400">
                Specs covering it:{" "}
                <Link
                  href={`/?t=nips&q=${encodeURIComponent(`kind:${unplacedKinds[0]}`)}`}
                  className="font-medium text-brand-primary hover:underline dark:text-brand-link"
                  data-testid="serp-kind-spec"
                >
                  {kindSpecs
                    .slice(0, 2)
                    .map((sp) => sp.tags.find((t) => t[0] === "title")?.[1] ?? "a spec")
                    .join(", ")}
                  {kindSpecs.length > 2 ? ` +${kindSpecs.length - 2}` : ""}
                </Link>
              </p>
            )}
            <div className="space-y-1">{clustersOf(byKindF)}</div>
          </Section>
        )}
      </>
    ),
    listen: (
      <>
        {listen.length + listenWavlake.length + listenPodcast.length > 0 && (
          <Section id="listen" kicker="Listen" tab="music" onTabChange={onTabChange}>
            {/* Rows, not boxes: a stream of songs reads like a list. */}
            <div className="space-y-1">
              {listen.map((h) => (
                <TrackCard key={h.event.id} event={h.event} author={h.author} score={scoreOf(h.event.pubkey)} flat />
              ))}
              {listenWavlake.map((song) => (
                <WavlakeSongCard key={song.id} song={song} flat />
              ))}
              {listenPodcast.map((song) => (
                <PodcastIndexSongCard key={song.id} song={song} flat />
              ))}
            </div>
          </Section>
        )}
      </>
    ),
    happening: (
      <>
        {happeningClusters.length > 0 && (
          <Section id="happening" kicker="Happening" tab="events" onTabChange={onTabChange}>
            <div className="space-y-1">
              {happeningClusters.map((c) => (
                <ClusterRows
                  contentFirst
                  key={c.primary.event.id}
                  cluster={c}
                  scoreOf={scoreOf}
                  query={query}
                  renderRow={
                    c.primary.event.kind === 31922 || c.primary.event.kind === 31923
                      ? (h) => (
                          <EventRow
                            hit={h}
                            score={scoreOf(h.event.pubkey)}
                            going={happeningRsvps.get(calendarAddr(h.event))?.going ?? 0}
                            showKind
                          />
                        )
                      : undefined
                  }
                />
              ))}
            </div>
          </Section>
        )}
      </>
    ),
    "kinds-late": (
      <>
        {/* Low on the page, just above Media: a kind whose things only share a word with the search
          ("west" in book titles) — found, but out of the way of what the search is most likely for. */}
        {kindPreviews("late")}
      </>
    ),
    media: (
      <>
        {(mediaF?.hits.length ?? 0) + mediaTiles.length > 0 && (
          <Section id="media" kicker="Media" tab="media" onTabChange={onTabChange}>
            <MediaTiles hits={mediaTiles} scoreOf={scoreOf} />
            <div className="space-y-1">{clustersOf(mediaF, mediaTileIds)}</div>
          </Section>
        )}
      </>
    ),
  };
  return (
    <div data-testid="composed-results">
      {down && <SorryPage scope="search" variant="inline" onRetry={() => retryNow("search")} signedIn={!!userPubkey} />}
      {!down && !anyContent && allSettled && (
        <div className="space-y-3 py-6">
          <p className="text-sm text-slate-500 dark:text-slate-400" data-testid="composed-empty">
            {unplacedKinds.length > 0
              ? // The relay indexes the kinds it is configured for; an empty here is the corpus, not the words.
                `Nothing indexed for kind ${unplacedKinds.join(", ")} yet.`
              : "Nothing found — try different words, or a specific tab."}
          </p>
          {/* Words that found nothing may name a thing no list has yet: whoever has an assistant can add it. */}
          {unplacedKinds.length === 0 && EmptyAddOn && <EmptyAddOn words={query} />}
        </div>
      )}

      {order.map((id) => (
        <Fragment key={id}>{parts[id]}</Fragment>
      ))}
      {/* What the floor held back, said once and quietly, with the one tap that lifts it. */}
      {hiddenBelowLine > 0 && (
        <p className="mt-2 px-1 text-xs text-slate-400 dark:text-slate-500" data-testid="search-floor-notice">
          {hiddenBelowLine} {hiddenBelowLine === 1 ? "result" : "results"} hidden from accounts below the verified line
          ·{" "}
          <button
            type="button"
            onClick={() => onQueryRewrite?.(applyFilters(query, { includeSpam: true }))}
            className="font-medium text-slate-500 transition-colors hover:text-brand-link dark:text-slate-400"
            data-testid="search-floor-show-all"
          >
            Show everyone
          </button>
        </p>
      )}
    </div>
  );
}
