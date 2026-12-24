import { useEffect, useMemo, useState } from "react";
import { useEntryState } from "@/hooks/useEntryState";
import { useOnScreen } from "@/hooks/useAssistant";
import { useParams, useLocation } from "wouter";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Hash, ShieldCheck, Info } from "lucide-react";
import { PublicPageHeader } from "@/components/PublicPageHeader";
import { PageHeader } from "@/components/PageHeader";
import { ShareButton } from "@/components/share/ShareButton";
import { EntityMenu } from "@/components/share/EntityMenu";
import { ShareNavProvider } from "@/components/share/ShareNavContext";
import { ShareNoteCard } from "@/components/share/ShareNoteCard";
import { EmbeddedArticleCard } from "@/components/share/EmbeddedArticleCard";
import { hashtagAuthors, scoreHashtagAuthors, rankHashtagEvents, type SortMode } from "@/lib/contentSearch";
import { fetchNotesByHashtag } from "@/services/nostr";
import { isBlankEvent } from "@/lib/blankEvent";
import { useStoreEvents } from "@/hooks/useStoreEvents";
import {
  BUILTIN_PRESETS,
  getActivePreset,
  presetDisplayLabel,
  presetDescription,
  type BuiltinPreset,
} from "@/services/trustThreshold";
import { eventPath } from "@/lib/shareId";
import { hashtagShortLink, useMintShortLink } from "@/hooks/useShortLink";
import type { MinimalEvent } from "@/lib/noteRefs";
import { useNoteRefs } from "@/hooks/useNoteRefs";
import { useGrowingCount } from "@/hooks/useGrowingCount";
import { PUBLICATION_INDEX_KIND } from "@/lib/publication";
import { pageWidth } from "@/lib/pageWidth";
import { cn } from "@/lib/utils";

// Tag hygiene for the "related topics" row — mirror the profile "Posts about" rules.
const VALID_TAG = /^[\p{L}\p{N}][\p{L}\p{N} _-]*$/u;
const JUNK_TAG = new Set(["www", "com", "net", "org", "http", "https", "html", "co", "io"]);

const SORTS: { key: SortMode; label: string }[] = [
  { key: "top", label: "Top" },
  { key: "latest", label: "Latest" },
];
// Page-local floors for ranking relay notes by their author's score — a "how
// noisy a feed do you want" knob with no backend equivalent. NOT the verified
// line, which is per-relationship and server-owned (see trustThreshold.ts).
const STRICTNESS_FLOOR: Record<BuiltinPreset, number> = {
  relax: 0.0,
  default: 0.02,
  strict: 0.15,
};

// User-facing labels describe the WIDTH of the trust filter, not dev jargon —
// Labels come from the shared preset vocabulary, NOT a local rename. This filter
// seeds from the same global preset as Settings' Trust Perspective, so calling the
// identical values Wide/Balanced/Strict here (as an earlier cut did) meant a user
// who chose "Relax" in Settings arrived to find "Wide" selected — one setting
// wearing two names. Settings' descriptions ride along as tooltips.
const PRESETS: { key: BuiltinPreset; label: string; hint: string }[] = BUILTIN_PRESETS.map((key) => ({
  key,
  label: presetDisplayLabel(key),
  hint: presetDescription(key),
}));
const MIN_RESULTS = 5;
// Next-wider preset for the auto-widen fallback (strict → default → relax → none).
const WIDER: Record<BuiltinPreset, BuiltinPreset | null> = { strict: "default", default: "relax", relax: null };

/** Set/reset the document title + OG meta for shareable previews. */
function useHashtagMeta(tag: string) {
  useEffect(() => {
    const title = `#${tag} · Brainstorm`;
    const desc = `Notes and articles tagged #${tag}, ranked by your network on Brainstorm.`;
    const prevTitle = document.title;
    document.title = title;
    const set = (sel: string, attr: string, val: string) => {
      const el = document.querySelector(sel);
      const prev = el?.getAttribute(attr) ?? null;
      el?.setAttribute(attr, val);
      return () => {
        if (prev != null) el?.setAttribute(attr, prev);
      };
    };
    const undo = [
      set('meta[name="description"]', "content", desc),
      set('meta[property="og:title"]', "content", title),
      set('meta[property="og:description"]', "content", desc),
    ];
    return () => {
      document.title = prevTitle;
      undo.forEach((u) => u());
    };
  }, [tag]);
}

/** Segmented pill control (tabs style), matching the rest of the app. */
function Segmented<T extends string>({
  value,
  options,
  onChange,
  testId,
}: {
  value: T;
  options: { key: T; label: string; hint?: string }[];
  onChange: (v: T) => void;
  testId?: string;
}) {
  return (
    <div className="inline-flex rounded-full bg-slate-100 p-0.5 dark:bg-slate-800" data-testid={testId}>
      {options.map((o) => (
        <button
          key={o.key}
          type="button"
          onClick={() => onChange(o.key)}
          aria-pressed={value === o.key}
          // The row is too tight for Settings' descriptions inline, so they ride
          // along as the tooltip/label instead of being dropped entirely.
          title={o.hint ? `${o.label} — ${o.hint}` : undefined}
          aria-label={o.hint ? `${o.label} — ${o.hint}` : undefined}
          className={`rounded-full px-3 py-1 text-xs font-semibold transition-colors ${
            value === o.key
              ? "bg-white text-brand-link shadow-sm dark:bg-slate-900"
              : "text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200"
          }`}
          data-testid={`${testId}-${o.key}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export default function HashtagPage() {
  const params = useParams();
  const [, navigate] = useLocation();
  const tag = (params.tag || "").toLowerCase().replace(/^#/, "").trim();
  useHashtagMeta(tag);
  useOnScreen(useMemo(() => (tag ? { kind: "topic", tag } : null), [tag]));

  // Latest by default (Benjamin's call): landing on a topic should mean
  // landing on what's FRESH — Top stays one tap away for the greatest hits.
  const [sort, setSort] = useEntryState<SortMode>("hashtag.sort", "latest");
  const [preset, setPreset] = useEntryState<BuiltinPreset>("hashtag.preset", () => getActivePreset());

  const hashtagFilter = useMemo(() => ({ kinds: [1, 30023, PUBLICATION_INDEX_KIND], "#t": [tag], limit: 100 }), [tag]);
  const notes = useStoreEvents(
    tag ? `hashtag:${tag}` : null,
    tag ? [hashtagFilter] : null,
    () => fetchNotesByHashtag(tag),
    {
      minMs: 60_000,
    },
  );
  const candidates = useMemo(() => notes.events.filter((e) => !isBlankEvent(e)), [notes.events]);
  // Scored once the notes are in, so the trust lookups aren't re-keyed per arriving note. Until then the
  // notes already held when the page opened are scored: a topic opened again shows them while it asks.
  const held = useMemo(() => candidates, [tag]); // eslint-disable-line react-hooks/exhaustive-deps
  const scoredAuthors = useMemo(
    () => hashtagAuthors(notes.settled ? candidates : held),
    [notes.settled, candidates, held],
  );
  const scoresQuery = useQuery({
    queryKey: ["hashtag-scores", scoredAuthors],
    queryFn: () => scoreHashtagAuthors(scoredAuthors),
    enabled: scoredAuthors.length > 0,
    staleTime: 60_000,
    // The house's scores, the same for every reader: the held notes' stand in while the fresh ones' come.
    placeholderData: keepPreviousData,
  });
  // The topic's last good scores: they stand when a later ask fails. `whole` once they are of the
  // notes as they came in, from when the page has its answer, whatever is asked again behind it.
  const [scored, setScored] = useState<{ tag: string; scores: Map<string, number>; whole: boolean } | null>(null);
  const kept = scored?.tag === tag ? scored : null;
  const fresh = scoresQuery.isPlaceholderData ? undefined : scoresQuery.data;
  useEffect(() => {
    if (fresh) setScored((was) => ({ tag, scores: fresh, whole: notes.settled || (was?.tag === tag && was.whole) }));
  }, [fresh, tag, notes.settled]);
  const scores = useMemo(
    () => scoresQuery.data ?? kept?.scores ?? new Map<string, number>(),
    [scoresQuery.data, kept?.scores],
  );

  // Nothing to show is only an answer once the notes are in and their authors scored: a note that
  // has arrived without its score is filtered out, and read as "No trusted posts".
  const waiting =
    !kept?.whole &&
    ((!!tag && !notes.settled) ||
      (scoredAuthors.length > 0 && (scoresQuery.isPending || scoresQuery.isPlaceholderData)));

  // Page-local filter + sort: strictness (threshold) and Top/Latest re-apply instantly.
  // Auto-widen: a near-empty page is a worse first impression than a slightly
  // looser one, so if the selected strictness returns too few we fall to the
  // next-wider preset until we clear a small floor (or hit the widest). Results
  // widen; the selected chip stays put, and a note explains what happened. Only once the
  // notes are in and scored: until then a short page is one still loading, not a quiet topic.
  const { events, widened } = useMemo(() => {
    let p = preset;
    let evs = rankHashtagEvents(candidates, scores, STRICTNESS_FLOOR[p], sort);
    while (!waiting && evs.length < MIN_RESULTS && WIDER[p]) {
      p = WIDER[p]!;
      evs = rankHashtagEvents(candidates, scores, STRICTNESS_FLOOR[p], sort);
    }
    return { events: evs, widened: p !== preset };
  }, [candidates, scores, preset, sort, waiting]);
  const voiceCount = useMemo(() => new Set(events.map((e) => e.pubkey)).size, [events]);

  // Related topics: hashtags co-occurring in the trusted results.
  const relatedTopics = useMemo(() => {
    const counts = new Map<string, number>();
    for (const ev of events) {
      for (const t of ev.tags) {
        if (t[0] !== "t" || !t[1]) continue;
        const other = t[1].toLowerCase().replace(/^#/, "").trim();
        if (other === tag || other.length < 2 || other.length > 22 || !VALID_TAG.test(other) || JUNK_TAG.has(other))
          continue;
        counts.set(other, (counts.get(other) || 0) + 1);
      }
    }
    return [...counts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([t]) => t);
  }, [events, tag]);

  // Everything the feed's notes refer to — the people mentioned, answered or
  // quoted, and the quoted notes themselves — through the shared hook; the
  // authors ride along as extra pubkeys.
  const authorPubkeys = useMemo(() => [...new Set(events.map((ev) => ev.pubkey))], [events]);
  const { profiles, eventsById, addrByCoord } = useNoteRefs(events as MinimalEvent[], {
    extraPubkeys: authorPubkeys,
    // Once the feed's notes are in: a REQ per arriving note otherwise.
    ready: notes.settled,
  });

  const loading = events.length === 0 && waiting;
  const feed = useGrowingCount(tag, events.length);
  const { canonicalUrl: shareUrl, ...shortLink } = hashtagShortLink(tag);
  const mintShortUrl = useMintShortLink(shortLink);

  return (
    <ShareNavProvider>
      <div className="flex min-h-page flex-col bg-[#F8FAFC] font-sans text-slate-900 dark:bg-slate-950 dark:text-slate-100">
        <PublicPageHeader actions={<ShareButton url={shareUrl} title={`#${tag} · Brainstorm`} mint={mintShortUrl} />} />

        <main className={cn(pageWidth("standard"), "flex-1 py-8")} data-testid="hashtag-page">
          <PageHeader
            kicker="Topic"
            title={
              <>
                <Hash className="-mt-1 inline-block h-7 w-7 text-brand-accent" />
                {tag}
              </>
            }
            subtitle="Notes and articles on this topic — ranked by your network, spam filtered out."
            actions={
              <EntityMenu
                entity={{ kind: "hashtag", bech32: tag, uri: "" }}
                copies={[
                  { id: "link", label: "Copy link", value: shareUrl, hint: "This page's address", mint: mintShortUrl },
                ]}
                triggerTestId="hashtag-menu"
              />
            }
          />

          {/* Related topics */}
          {relatedTopics.length > 0 && (
            <div className="mt-6 flex flex-wrap items-center gap-2" data-testid="hashtag-related">
              <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.2em] text-brand-accent">
                Related
              </span>
              {relatedTopics.map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => navigate(`/t/${encodeURIComponent(t)}`)}
                  className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-600 transition-colors hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                  data-testid={`hashtag-related-${t}`}
                >
                  #{t}
                </button>
              ))}
            </div>
          )}

          {/* Controls: sort + strictness + count */}
          <div
            className="mt-6 flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4 dark:border-slate-800"
            data-testid="hashtag-controls"
          >
            <div className="flex flex-wrap items-center gap-2">
              <Segmented value={sort} options={SORTS} onChange={setSort} testId="hashtag-sort" />
              <Segmented value={preset} options={PRESETS} onChange={setPreset} testId="hashtag-strictness" />
            </div>
            {!loading && (
              <p className="text-xs text-slate-400 dark:text-slate-500" data-testid="hashtag-count">
                {events.length} trusted post{events.length !== 1 ? "s" : ""} · {voiceCount} voice
                {voiceCount !== 1 ? "s" : ""}
              </p>
            )}
          </div>

          <div className="mt-6 space-y-4">
            {loading ? (
              Array.from({ length: 4 }).map((_, i) => (
                <div
                  key={i}
                  className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900"
                  data-testid="hashtag-skeleton"
                >
                  <div className="flex items-center gap-3">
                    <div className="h-9 w-9 animate-pulse rounded-full bg-slate-100 dark:bg-slate-800" />
                    <div className="h-3 w-32 animate-pulse rounded bg-slate-100 dark:bg-slate-800" />
                  </div>
                  <div className="mt-3 h-3 w-full animate-pulse rounded bg-slate-100 dark:bg-slate-800" />
                  <div className="mt-2 h-3 w-3/4 animate-pulse rounded bg-slate-100 dark:bg-slate-800" />
                </div>
              ))
            ) : events.length === 0 ? (
              <div
                className="rounded-2xl border border-slate-200 bg-white px-6 py-12 text-center shadow-sm dark:border-slate-800 dark:bg-slate-900"
                data-testid="hashtag-empty"
              >
                <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-xl border border-brand-accent/20 bg-brand-accent/10 text-brand-deep">
                  <ShieldCheck className="h-5 w-5" />
                </div>
                {/* Auto-widen has already fallen to the widest filter before we
                    reach here, so an empty page means genuinely nothing trusted —
                    the old "loosen the filter" prompt would be a dead end. */}
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  No trusted posts on #{tag} yet
                </p>
                <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                  We only show posts from accounts with Web-of-Trust standing, so spam doesn't make the cut. Check back
                  as your network grows.
                </p>
              </div>
            ) : (
              <>
                {widened && (
                  <div
                    className="mb-3 flex items-start gap-2 rounded-xl border border-brand-accent/25 bg-brand-accent/[0.06] px-3 py-2 text-xs text-slate-600 dark:text-slate-300"
                    data-testid="hashtag-widened"
                  >
                    <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand-accent" />
                    <span>
                      Few highly-trusted posts on <span className="font-semibold">#{tag}</span> yet — showing wider
                      results so there's something to read.
                    </span>
                  </div>
                )}
                {events.slice(0, feed.count).map((ev) =>
                  ev.kind === 30023 || ev.kind === PUBLICATION_INDEX_KIND ? (
                    <EmbeddedArticleCard
                      key={ev.id}
                      event={ev as MinimalEvent}
                      author={profiles.get(ev.pubkey)}
                      answers
                    />
                  ) : (
                    <div
                      key={ev.id}
                      className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900"
                    >
                      <ShareNoteCard
                        event={ev as MinimalEvent}
                        profiles={profiles}
                        eventsById={eventsById}
                        addrByCoord={addrByCoord}
                        href={eventPath(ev)}
                        showAuthor
                        authorScore={scores.get(ev.pubkey)}
                      />
                    </div>
                  ),
                )}
                {feed.more && <div ref={feed.endRef} aria-hidden data-testid="hashtag-more" />}
              </>
            )}
          </div>

          {/* Cross-client: no universal hashtag deep-link, so link the clients that have one. */}
        </main>
      </div>
    </ShareNavProvider>
  );
}
