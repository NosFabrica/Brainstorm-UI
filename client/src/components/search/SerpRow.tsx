/**
 * The compact Google-density result row — news-grade. A news-shaped note
 * (headline + article URL + summary, the shape the news bots publish)
 * renders as a real news card: outlet favicon + domain source line,
 * clickable headline out to the article, two-line summary, thumbnail.
 * Ordinary posts keep the author-line + snippet, with bare URLs upgraded
 * to clickable domain chips. The row body opens the in-app event page —
 * a div-with-navigate, so the external anchors inside stay legal HTML.
 */
import { useCompromisedRing } from "@/hooks/useCompromised";
import { CompromisedMark } from "@/components/compromised/CompromisedMark";
import { EventCard, ListCard, LiveCard } from "@/components/search/cards";
import { RelayListCard, UserStatusCard } from "@/components/search/relayStatusCards";
import { ChatContextLine } from "@/components/share/ChatContext";
import { CHAT_KINDS } from "@/lib/chatMessage";
import { RELAY_LIST_KIND } from "@/lib/relayList";
import { USER_STATUS_KIND } from "@/lib/userStatus";
import { TRUSTED_PEOPLE_KIND } from "@/lib/trustedList";
import { GIT_REPLY_KIND, GIT_STATUS_KIND_SET, REPO_STATE_KIND } from "@/lib/gitEvents";
import { EmbeddedNoteCard } from "@/components/share/EmbeddedNoteCard";
import { RELEASE_KIND } from "@/lib/release";
import { GitStatusCard, ReleaseCard, RepoStateCard } from "@/components/search/kindCards";
import { CALENDAR_EVENT_KINDS, embedShapeOf, PEOPLE_LIST_KINDS } from "@/lib/embedShape";
import { ITEM_LIST_KINDS } from "@/lib/listItems";
import { RowAnswers, RowMenu, RowPlace, useRowAuthor } from "@/components/share/answer/RowMenu";
import { answeredIn } from "@/lib/answerWays";
import { createContext, memo, useCallback, useContext, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { sourceAppFor } from "@/lib/sourceApp";
import { dlistOfEvent, parseDListMusician, parseDListSong } from "@/lib/dlists";
import { Link, useLocation } from "wouter";
import type { NostrEvent } from "nostr-tools";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { DefaultAvatarImg } from "@/components/share/DefaultAvatarImg";
import { Braces, Lock, Rss, type LucideIcon } from "lucide-react";
import { useTierRing } from "@/components/score/VerificationCoin";
import { isFeedAccount } from "@/lib/feedAccount";
import { nip19 } from "nostr-tools";
import { Favicon, LinkChip, LinkPreviewCard } from "@/components/share/LinkPreview";
import { EmbeddedArticleCard } from "@/components/share/EmbeddedArticleCard";
import { clientRef } from "@/lib/clientLinks";
import { useClientLink } from "@/hooks/useClientLink";
import { parseNoteContent, primaryLink, unwrapMarkdownLinks } from "@/lib/noteContent";
import { TranslateLine } from "@/components/share/TranslateLine";
import { useLightbox } from "@/components/share/Lightbox";
import { eventStore } from "@/lib/eventStore";
import { MentionChip } from "@/components/share/MentionChip";
import { fetchEventsByIds } from "@/services/nostr";
import { highlightTerms } from "@/lib/highlight";
import { linkResultOf, linkResultText } from "@/lib/linkResult";
import { useLinkMetadata } from "@/hooks/useLinkMetadata";
import { wavlakeTrackId } from "@/lib/wavlake";
import { WavlakeTrackCard } from "@/components/share/WavlakeTrackCard";
import { eventPath } from "@/lib/shareId";
import { articleBrief, wikiPlainText } from "@/lib/wiki";
import { summaryOf } from "@/lib/resultSummary";
import { VOICE_KINDS, embedAudioUrl } from "@/lib/embedShape";
import { mediaItemsOf } from "@/lib/mediaKind";
import { EmbeddedTrackCard } from "@/components/share/EmbeddedTrackCard";
import { analyzeNote } from "@/lib/noteRefs";
import { useLiveProfiles } from "@/hooks/useLiveProfile";
import type { ProfileLite } from "@/hooks/useNoteRefs";
import { articleTitle, BOOKSHELF_KIND, PUBLICATION_SECTION_KIND, sectionPlainText, shelfLine } from "@/lib/publication";
import { describeDesignation } from "@/lib/nip85Declaration";
import { kindLabel, kindTypeLabel } from "@/lib/kindLabel";
import { KindPill } from "@/components/ui/kind-pill";
import { ViaRelay } from "@/components/ui/via-relay";
import { contentShape } from "@/lib/contentShape";
import { describeThing, THING_KINDS } from "@/lib/thing";
import { LISTING_EMBED_KINDS } from "@/lib/embedShape";
import { parseListing } from "@/lib/listing";
import { getDisplayLabel, type SearchResult } from "@/lib/profileSearch";
import { isVideoUrl, mediaPosterOf, mediaUrlOf, tagVal } from "@/components/search/cards";
import { BallotAnswers, MarketSummary } from "@/components/search/thingCards";
import { LazyPollCard as PollCard } from "@/components/share/LazyPollCard";
import { POLL_KINDS } from "@/lib/pollKinds";
import { MediaImg } from "@/components/ui/media-img";
import { VideoFirstFrame } from "@/components/share/VideoFirstFrame";
import { SensitiveTile, sensitiveVideoLabel } from "@/components/share/SensitiveMedia";
import { contentWarningOf } from "@/lib/nip36";
import { SHORT_VIDEO_KINDS } from "@/lib/nip71";
import { postedAtOf } from "@/lib/eventDate";
import { useStoreEvents } from "@/hooks/useStoreEvents";
import { CustomEmojiImg, ProfileEmojiText } from "@/components/ui/custom-emoji";
import { splitCustomEmoji } from "@/lib/customEmoji";
import { parseHighlight } from "@/lib/nip84";
import { ACTIVITY_KINDS, quotesItsTarget } from "@/lib/activity";
import { readKind, who, type ResultRef } from "@/lib/resultReaders";
import { refPath } from "@/lib/refPath";
import { useRefEvent } from "@/hooks/useRefEvent";
import { HighlightQuote, HighlightSourceLine, useHighlightSourceEvent } from "@/components/share/HighlightQuote";
import { WEB_BOOKMARK_KIND, webBookmarkOf, type WebBookmark } from "@/lib/webBookmark";

/** The kinds a row draws as their card: people lists, NIP-53 spaces and meetings, relay lists, statuses. */
const OWN_CARD_KINDS: ReadonlySet<number> = new Set([
  ...PEOPLE_LIST_KINDS,
  30312,
  30313,
  RELAY_LIST_KIND,
  USER_STATUS_KIND,
]);

/** One formatter for every row: `toLocaleDateString` with options builds a new one per call. */
const MONTH_YEAR = new Intl.DateTimeFormat(undefined, { month: "short", year: "numeric" });

function ago(created_at: number): string {
  const s = Math.max(0, Math.floor(Date.now() / 1000) - created_at);
  if (s < 3600) return `${Math.max(1, Math.floor(s / 60))}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 86400 * 30) return `${Math.floor(s / 86400)}d ago`;
  return MONTH_YEAR.format(new Date(created_at * 1000));
}

const IMAGE_RE = /\.(?:png|jpe?g|gif|webp|avif)(?:\?|#|$)/i;
/** Long-form kinds whose row line is the article's brief (lib/wiki `articleBrief`): article, draft, publication, spec. */
const BRIEF_KINDS: ReadonlySet<number> = new Set([30023, 30024, 30040, 30817]);
// Splits out both web links and nostr mention URIs so each renders as its
// clickable self — a domain chip, or the mentioned PERSON.
// An `naddr` (NIP-27) is an event too: said under the row, never as its key.
const TOKEN_SPLIT_RE = /(https?:\/\/\S+|nostr:n(?:pub|profile|event|ote|addr)1[02-9ac-hj-np-z]+)/gi;
const EVENT_REF_RE = /^nostr:n(?:event|ote|addr)1/i;

/**
 * The first `max` characters of a note, never cutting through a link or a
 * nostr: token — half a token is raw text nothing can render, and that is
 * how "nostr:nprofile1qqsgqke57…" reached a row.
 */
function clipAtToken(text: string, max: number): string {
  if (text.length <= max) return text;
  let cut = max;
  for (const m of text.matchAll(/https?:\/\/\S+|nostr:n(?:pub|profile|event|ote|addr)1[02-9ac-hj-np-z]+/gi)) {
    const start = m.index ?? 0;
    if (start >= max) break;
    if (start + m[0].length > max) {
      cut = start;
      break;
    }
  }
  return text.slice(0, cut).trimEnd();
}

/** The events a text quotes — `nostr:nevent1…` / `nostr:note1…` — by id. */
function quotedIn(text: string): { id: string; uri: string }[] {
  const out: { id: string; uri: string }[] = [];
  for (const uri of text.match(/nostr:n(?:event|ote)1[02-9ac-hj-np-z]+/gi) ?? []) {
    try {
      const d = nip19.decode(uri.slice("nostr:".length).toLowerCase());
      const id = d.type === "note" ? (d.data as string) : d.type === "nevent" ? (d.data as { id: string }).id : null;
      if (id && !out.some((q) => q.id === id)) out.push({ id, uri });
    } catch {
      /* not decodable — stays as typed */
    }
  }
  return out;
}

/** The events a text links by address — `nostr:naddr1…` (NIP-27) — each with its kind. */
function addressesIn(text: string): { kind: number; uri: string }[] {
  const out: { kind: number; uri: string }[] = [];
  for (const uri of text.match(/nostr:naddr1[02-9ac-hj-np-z]+/gi) ?? []) {
    try {
      const d = nip19.decode(uri.slice("nostr:".length).toLowerCase());
      if (d.type === "naddr" && !out.some((a) => a.uri === uri)) out.push({ kind: d.data.kind, uri });
    } catch {
      /* not decodable — dropped with the other keys */
    }
  }
  return out;
}

/**
 * What this result calls itself, when the app that published it has a better
 * word than the kind's: a kind-30023 on zap.cooking is a "Recipe".
 */
export function typeLabelFor(event: {
  kind: number;
  tags: string[][];
  pubkey: string;
  id: string;
  content: string;
  created_at: number;
}): string {
  return dlistTypeFor(event)?.label ?? sourceAppFor(event)?.noun ?? kindLabel(event);
}

/**
 * A D-list event's word and icon (the team, 2026-09-24: associate the
 * musician/songs D-list event ids with the music icon): a header is a
 * "Music list", an item the song or musician it is.
 */
export function dlistTypeFor(event: {
  kind: number;
  tags: string[][];
  pubkey: string;
  id: string;
  content: string;
  created_at: number;
}): { label: string; icon: LucideIcon } | null {
  const list = dlistOfEvent(event);
  if (!list) return null;
  const category = list.category.charAt(0).toUpperCase() + list.category.slice(1);
  if (event.kind === 39998) return { label: `${category} list`, icon: list.icon };
  if (parseDListSong(event)) return { label: "Song", icon: list.icon };
  if (parseDListMusician(event)) return { label: "Musician", icon: list.icon };
  return { label: `${category} list item`, icon: list.icon };
}

/**
 * A headline is words: a mentioned person by name (no second anchor inside
 * the story's link), and no addresses — the picture is the thumbnail, the
 * story is the link. Benjamin, over "GTAing with nostr:npub1de6l09… is Live!
 * https://i.nostr.build/….png": never the raw id form.
 */
/** A headline's text with its people named and its links and event keys
 *  dropped — the story tiles and media captions use it too. */
export function Headline({ text, query, tags }: { text: string; query: string; tags?: string[][] }) {
  const parts = text.split(TOKEN_SPLIT_RE).filter((p) => !/^https?:\/\//i.test(p) && !EVENT_REF_RE.test(p));
  return (
    <>
      {parts.map((part, i) =>
        /^nostr:/i.test(part) ? (
          <MentionChip key={i} uri={part} plain />
        ) : (
          <Marked key={i} text={part.replace(/\s{2,}/g, " ")} query={query} tags={tags} />
        ),
      )}
    </>
  );
}

/** Bold the query terms in a run of plain text, its NIP-30 emoji drawn when the event has tags for them. */
function Marked({ text, query, tags }: { text: string; query: string; tags?: string[][] }) {
  const pieces = tags ? splitCustomEmoji(text, tags) : [{ type: "text" as const, value: text }];
  return (
    <>
      {pieces.map((p, j) =>
        p.type === "emoji" ? (
          <CustomEmojiImg key={j} code={p.code} url={p.url} />
        ) : (
          highlightTerms(p.value, query).map((seg, i) =>
            seg.hit ? (
              <mark key={`${j}.${i}`} className="bg-transparent font-semibold text-slate-900 dark:text-white">
                {seg.text}
              </mark>
            ) : (
              <span key={`${j}.${i}`}>{seg.text}</span>
            ),
          )
        ),
      )}
    </>
  );
}

/** The row's media square: a poster/image that HIDES itself if the URL is
 *  dead (expired signed thumbs must not render as broken glass), or a
 *  metadata-only <video> first frame when only the video itself exists. */
/** What the row's media square shows — one decision, shared by the square and
 *  the snippet (which leaves out the chip for the picture shown beside it). */
function rowThumbMedia(event: NostrEvent): { url: string | null; poster: string | null; isVideo: boolean } {
  const url = mediaUrlOf(event);
  const isImage = !!url && IMAGE_RE.test(url);
  return {
    url,
    poster: isImage ? url : (mediaPosterOf(event) ?? null),
    isVideo: !!url && !isImage && isVideoUrl(event, url),
  };
}

function RowThumb({
  event,
  author,
  score,
  onFail,
}: {
  event: NostrEvent;
  author: SearchResult | null;
  score?: number | null;
  onFail?: () => void;
}) {
  const [failed, setFailed] = useState(false);
  const openLightbox = useLightbox();
  // The full view is told whose media it is and where the post lives.
  const context = {
    author: author
      ? {
          name: getDisplayLabel(author),
          npub: author.npub,
          picture: author.picture,
          score01: score ?? author.wotRank ?? null,
        }
      : null,
    postHref: eventPath(event),
  };
  const { url, poster, isVideo } = rowThumbMedia(event);
  // Media its creator marked sensitive — a video, a picture post, a note's photo: no picture and
  // no frame here. A clip's tap opens the full view covered; a picture's row opens the post.
  const warning = contentWarningOf(event) ?? undefined;
  // Google's result thumbnail is a 92px square; a 64px one undersold every picture.
  const cls = "h-[92px] w-[92px] shrink-0 rounded-xl object-cover bg-slate-100 dark:bg-slate-800";
  // The thumbnail IS the media: a tap opens it full view (a clip plays), not
  // the post — the rest of the row still opens the post.
  const openMedia = (e: React.MouseEvent) => {
    e.stopPropagation();
    // A short goes round again in the full view, as on its own page.
    const loop = SHORT_VIDEO_KINDS.has(event.kind);
    if (isVideo && url) openLightbox([{ url, kind: "video", poster, warning, loop }], 0, context);
    else if (poster) openLightbox([{ url: poster, kind: "image" }], 0, context);
  };
  if (warning && (poster || (isVideo && url))) {
    // With a clip to play, the tap opens it covered; with only a poster, the row opens the post.
    return isVideo && url ? (
      <SensitiveTile
        onClick={openMedia}
        label={sensitiveVideoLabel(tagVal(event, "title"))}
        className={`cursor-pointer ${cls}`}
      />
    ) : (
      <SensitiveTile className={cls} />
    );
  }
  if (poster && !failed) {
    return (
      <MediaImg
        src={poster}
        preset="media_320"
        alt=""
        loading="lazy"
        onError={() => {
          setFailed(true);
          onFail?.();
        }}
        onClick={openMedia}
        className={`${cls} cursor-zoom-in`}
        data-testid="serp-thumb"
      />
    );
  }
  if (isVideo && url) {
    return (
      <VideoFirstFrame src={url} onClick={openMedia} className={`cursor-pointer ${cls}`} testId="serp-video-thumb" />
    );
  }
  return null;
}

/** Snippet where bare URLs become clickable domain chips. `hide` is a URL
 *  the row already shows another way (its thumbnail), so no chip for it. */
export function Snippet({
  text,
  query,
  lines = 3,
  hide,
  tags,
}: {
  text: string;
  query: string;
  lines?: 2 | 3;
  hide?: string | null;
  /** The event's tags: its NIP-30 emoji are drawn. */
  tags?: string[][];
}) {
  const parts = unwrapMarkdownLinks(text).split(TOKEN_SPLIT_RE);
  return (
    <p
      className={`break-words text-sm leading-[1.58] text-slate-700 dark:text-slate-200 ${lines === 2 ? "line-clamp-2" : "line-clamp-3"}`}
    >
      {parts.map((part, i) => {
        if (/^https?:\/\//i.test(part)) {
          if (hide && part === hide) return null;
          // Chips are real external links — clicks belong to them, not the row.
          return (
            <span key={i} onClick={(e) => e.stopPropagation()}>
              <LinkChip url={part} />
            </span>
          );
        }
        // A quoted event renders as the post beneath the row, not as its key.
        if (EVENT_REF_RE.test(part)) return null;
        if (/^nostr:/i.test(part)) return <MentionChip key={i} uri={part} />;
        return <Marked key={i} text={part} query={query} tags={tags} />;
      })}
    </p>
  );
}

/**
 * The post a row quotes, beneath the row — like the first web link's card.
 * Store-first (search results are stored on arrival), one relay fallback;
 * the person via the same chip the snippet uses. Until it arrives, nothing;
 * if it never does, a small link to the event so the quote is never lost.
 */
function QuotedNoteCard({ id, uri, query }: { id: string; uri: string; query: string }) {
  const [, navigate] = useLocation();
  const held = !!eventStore.getEvent(id);
  const lookup = useStoreEvents(held ? null : `quoted:${id}`, [{ ids: [id] }], () => fetchEventsByIds([id]));
  const quoted = (lookup.events[0] as NostrEvent | undefined) ?? null;
  const missing = !quoted && lookup.settled;
  if (missing) {
    return (
      <Link
        href={`/e/${uri.slice("nostr:".length)}`}
        className="mt-1.5 inline-flex items-center text-xs font-medium text-brand-link hover:underline"
        data-testid="serp-quote-link"
      >
        ↳ quoted note
      </Link>
    );
  }
  if (!quoted) return null;
  return (
    <div
      role="link"
      tabIndex={0}
      onClick={() => navigate(eventPath(quoted))}
      onKeyDown={(e) => {
        if (e.key === "Enter") navigate(eventPath(quoted));
      }}
      className="mt-2 cursor-pointer rounded-xl border border-slate-200 bg-white/70 px-3 py-2 transition-colors hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900/60 dark:hover:border-slate-700"
      data-testid="serp-quote"
    >
      <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
        <MentionChip uri={`nostr:${nip19.npubEncode(quoted.pubkey)}`} />
      </div>
      <div className="mt-0.5 text-[13px] [&>p]:text-slate-600 dark:[&>p]:text-slate-300">
        <Snippet text={quoted.content.slice(0, 240)} query={query} lines={2} tags={quoted.tags} />
      </div>
    </div>
  );
}

function AuthorLine({
  author,
  score,
  created_at,
  type,
  typeOf,
  typeIcon: TypeIcon,
  feed = false,
  children,
}: {
  author: SearchResult | null;
  score?: number | null;
  created_at: number;
  type?: string;
  /** The event the type describes — the pill names only a spec by default. */
  typeOf?: NostrEvent;
  /** A D-list event's icon: its word always shows, beside the icon, whatever the technical view says. */
  typeIcon?: LucideIcon;
  /** An automated feed account — said quietly, so a reader knows the voice. */
  feed?: boolean;
  /** Trailing meta (a news row's outlet) — rides the same baseline. */
  children?: ReactNode;
}) {
  const tierRing = useTierRing();
  const compromisedRing = useCompromisedRing(author?.pubkey, "sm");
  const compact = useContext(ContentFirstContext);
  return (
    <div
      className={`flex min-w-0 items-center ${compact ? "gap-1" : "gap-1.5"}`}
      data-testid="serp-author"
      data-compact={compact ? "true" : undefined}
    >
      <Avatar
        className={`${compact ? "h-4 w-4" : "h-6 w-6"} border border-slate-200/80 dark:border-slate-800/80 ${compromisedRing ?? tierRing(score ?? null) ?? ""}`}
      >
        {author?.picture ? <AvatarImage src={author.picture} alt="" className="object-cover" /> : null}
        <AvatarFallback className="overflow-hidden">
          <DefaultAvatarImg />
        </AvatarFallback>
      </Avatar>
      {/* Name (14px, Google's source line) and the 12px meta share one baseline —
          centring boxes of two font sizes leaves the meta riding high. */}
      <div className="flex min-w-0 items-baseline gap-1.5 leading-5">
        <span
          className={
            compact
              ? "truncate text-xs font-medium text-slate-500 dark:text-slate-400"
              : "truncate text-sm font-medium text-slate-600 dark:text-slate-300"
          }
        >
          {author ? <ProfileEmojiText pubkey={author.pubkey} text={getDisplayLabel(author)} /> : "Unknown"}
        </span>
        {author && <CompromisedMark pubkey={author.pubkey} />}
        <span className="shrink-0 text-xs text-slate-400 dark:text-slate-500">· {ago(created_at)}</span>
        {type && TypeIcon ? (
          <span
            className="inline-flex shrink-0 items-center gap-1 text-xs text-slate-400 dark:text-slate-500"
            data-testid="serp-type"
          >
            · <TypeIcon className="h-3 w-3" />
            {type}
          </span>
        ) : (
          type && <KindPill event={typeOf} label={type} className="self-center" />
        )}
        {typeOf && <ViaRelay event={typeOf} />}
        {feed && (
          <span
            className="inline-flex shrink-0 items-center gap-0.5 text-xs text-slate-400 dark:text-slate-500"
            title="An automated feed account"
            data-testid="serp-feed"
          >
            · <Rss className="h-3 w-3" /> feed
          </span>
        )}
        {children}
      </div>
      {useContext(RowMenuContext)}
    </div>
  );
}

/** "⚡ 12 · 4 replies" — quiet, and silent at zero. */
export function EngagementLine({ zaps, replies, testId }: { zaps: number; replies: number; testId?: string }) {
  if (zaps <= 0 && replies <= 0) return null;
  const parts: string[] = [];
  if (zaps > 0) parts.push(`⚡ ${zaps}`);
  if (replies > 0) parts.push(`${replies} ${replies === 1 ? "reply" : "replies"}`);
  return (
    <p className="mt-1.5 text-xs text-slate-400 dark:text-slate-500" data-testid={testId}>
      {parts.join(" · ")}
    </p>
  );
}

type SerpRowProps = {
  event: NostrEvent;
  author: SearchResult | null;
  score?: number | null;
  query: string;
  /** Zap / reply counts when the caller fetched them (the home feed does). */
  engagement?: { zaps: number; replies: number };
  /** "· Note", "· Event" — only worth saying where kinds mix. */
  showType?: boolean;
  /** The Top page's reading: a shared page's source is its site, not the person who
   *  shared it, and a note's author is a small muted line — as Google shows a result. */
  contentFirst?: boolean;
};

/** Whether the row reads content first (SerpRowProps.contentFirst), for every part of it. */
const ContentFirstContext = createContext(false);

/** The row's …, for whichever line says where the row is from. */
const RowMenuContext = createContext<ReactNode>(null);

/** The row is a link to the event's page — a div that navigates, so the anchors inside stay legal HTML. */
function rowPropsFor(event: NostrEvent, open: () => void) {
  return {
    role: "link" as const,
    tabIndex: 0,
    onClick: open,
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
        e.preventDefault();
        open();
      }
    },
    className:
      "group flex cursor-pointer items-start gap-4 rounded-lg px-2 py-3.5 -mx-2 hover:bg-slate-50 dark:hover:bg-slate-900 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-accent/40",
    "data-testid": `serp-row-${event.id}`,
  };
}

export const SerpRow = memo(function SerpRow(props: SerpRowProps) {
  const { event, author } = props;
  const at = useId();
  const answered = useMemo(() => answeredIn(event) as NostrEvent | null, [event]);
  const name = useRowAuthor(answered, answered === event && author ? getDisplayLabel(author) : undefined);
  const menu = useMemo(
    () =>
      answered && (
        <span className="-my-1.5 ml-auto flex shrink-0 items-center gap-1">
          <RowAnswers event={answered} />
          <RowMenu event={answered} author={name} at={at} />
        </span>
      ),
    [answered, name, at],
  );
  return (
    <ContentFirstContext.Provider value={!!props.contentFirst}>
      <RowMenuContext.Provider value={menu}>
        <SerpRowBody {...props} />
      </RowMenuContext.Provider>
      {/* Beside the row, not in it: a click in the row opens the post. */}
      {answered && <RowPlace event={answered} author={name} at={at} />}
    </ContentFirstContext.Provider>
  );
});

function SerpRowBody(props: SerpRowProps) {
  // A Trusted List's content is its members again, as JSON: the row would say
  // "Structured data". It is a people list — drawn as one, with its scores.
  // A bookmark set has no words of its own, or only sealed ones: its card
  // says what it holds and shows the first few.
  // Every Trusted List (30392–30395) the same way: the lists of things are ITEM_LIST_KINDS.
  if (props.event.kind === TRUSTED_PEOPLE_KIND || ITEM_LIST_KINDS.has(props.event.kind))
    return <ListCard event={props.event} author={props.author} score={props.score} />;
  // Kinds with a card of their own that a row of words would leave empty (lib/embedShape):
  // a people list's faces, a meeting space or meeting, a relay list, a user status.
  const shape = OWN_CARD_KINDS.has(props.event.kind) ? embedShapeOf(props.event) : null;
  if (shape === "people-list") return <ListCard event={props.event} author={props.author} score={props.score} />;
  if (shape === "live") return <LiveCard event={props.event} author={props.author} score={props.score} />;
  if (shape === "relay-list") return <RelayListCard event={props.event} author={props.author} score={props.score} />;
  if (shape === "status") return <UserStatusCard event={props.event} author={props.author} score={props.score} />;
  // A NIP-34 status or repo state, or a release, says its meaning in its tags: its card says it.
  const typed = { event: props.event, author: props.author, score: props.score };
  if (GIT_STATUS_KIND_SET.has(props.event.kind)) return <GitStatusCard {...typed} />;
  if (props.event.kind === REPO_STATE_KIND) return <RepoStateCard {...typed} />;
  if (props.event.kind === RELEASE_KIND) return <ReleaseCard {...typed} />;
  // A legacy NIP-34 reply is a comment that names its kind: a bare row of its words says nothing of git.
  if (props.event.kind === GIT_REPLY_KIND)
    return (
      <EmbeddedNoteCard
        event={props.event}
        author={
          props.author
            ? { name: props.author.name, display_name: props.author.displayName, picture: props.author.picture }
            : undefined
        }
        href={eventPath(props.event)}
        trustScore01={props.score}
      />
    );
  // A dated NIP-52 event is its date first: the card the Events tab draws, its tile leading.
  if (CALENDAR_EVENT_KINDS.has(props.event.kind) && props.event.tags.some((t) => t[0] === "start" && t[1]))
    return <EventCard {...typed} dateTile rsvp={false} />;
  // A web bookmark is one link with its saver's words: the page's row, not a list of nothing.
  const bookmark = props.event.kind === WEB_BOOKMARK_KIND ? webBookmarkOf(props.event) : null;
  if (bookmark) return <WebBookmarkRow {...props} bookmark={bookmark} />;
  // A repost (NIP-18) is the post it reposts, under who reposted it — never its JSON.
  if (props.event.kind === 6 || props.event.kind === 16) return <RepostRow {...props} />;
  if (props.event.kind === 9802 && parseHighlight(props.event)) return <HighlightRow {...props} />;
  // A reaction, a zap, a report, a score…: its meaning is in its tags, said as the All tab says it.
  if (ACTIVITY_KINDS.has(props.event.kind) && readKind(props.event)?.title) return <ActivityRow {...props} />;
  return <NoteRow {...props} />;
}

/**
 * What someone did — a reaction, a zap, a deletion, a report, a vote, an
 * award, a trust score — the way the All tab's row says it (lib/resultSummary,
 * through lib/resultReaders): what happened and to whom, a few facts, and the
 * event it is about, quoted in two lines once it is in hand. Its `content` (a
 * reaction's "+", a zap's nothing) is never the row's words.
 */
function ActivityRow({ event, author, score, query, engagement, showType = true }: SerpRowProps) {
  const [, setLocation] = useLocation();
  const open = useCallback(() => setLocation(eventPath(event)), [event, setLocation]);
  const s = useMemo(() => summaryOf(event), [event]);
  // A zap is its payer's, once their signed request vouches for them.
  const title = s.title ? (s.by ? `${s.title} from ${who(s.by)}` : s.title) : null;
  return (
    <div {...rowPropsFor(event, open)}>
      <div className="min-w-0 flex-1" data-testid={`serp-activity-${event.id}`}>
        <AuthorLine
          author={author}
          score={score}
          created_at={event.created_at}
          type={showType ? typeLabelFor(event) : undefined}
          typeOf={event}
        />
        {title && (
          <p
            className="mt-1.5 line-clamp-2 break-words text-base font-semibold leading-snug text-slate-900 transition-colors group-hover:text-brand-primary dark:text-slate-100"
            data-testid="serp-activity-title"
          >
            <Headline text={title} query={query} tags={event.tags} />
          </p>
        )}
        {s.body && (
          <div className="mt-1">
            <Snippet text={s.body} query={query} lines={2} tags={event.tags} />
          </div>
        )}
        {s.facts.length > 0 && (
          <p className="mt-1 truncate text-xs text-slate-500 dark:text-slate-400" data-testid="serp-activity-facts">
            <Headline text={s.facts.join(" · ")} query="" />
          </p>
        )}
        {s.ref && <RefQuote target={s.ref} query={query} quote={quotesItsTarget(event)} kind={event.kind} />}
        {engagement && <EngagementLine zaps={engagement.zaps} replies={engagement.replies} testId="serp-engagement" />}
      </div>
    </div>
  );
}

/** The event an activity is about, as two quoted lines once in hand; a link while it is not, or may not be shown. */
function RefQuote({
  target,
  query,
  quote,
  kind,
}: {
  target: ResultRef;
  query: string;
  quote: boolean;
  /** The activity's own kind: a deletion's link says what it deleted. */
  kind: number;
}) {
  const [, navigate] = useLocation();
  const { event: quoted, settled } = useRefEvent(quote ? target : null);
  if (!quoted) {
    if (quote && !settled) return null;
    return (
      <Link
        href={refPath(target)}
        onClick={(e) => e.stopPropagation()}
        className="mt-1.5 inline-flex items-center text-xs font-medium text-brand-link hover:underline"
        data-testid="serp-activity-ref-link"
      >
        ↳ {quote ? "not found on the relays we asked" : kind === 5 ? "what it deleted" : "what it is about"}
      </Link>
    );
  }
  const q = summaryOf(quoted);
  const words = q.title || q.quote || q.body || kindLabel(quoted);
  return (
    <div
      role="link"
      tabIndex={0}
      onClick={(e) => {
        e.stopPropagation();
        navigate(eventPath(quoted));
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") navigate(eventPath(quoted));
      }}
      className="mt-2 cursor-pointer rounded-xl border border-slate-200 bg-white/70 px-3 py-2 transition-colors hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900/60 dark:hover:border-slate-700"
      data-testid="serp-activity-ref"
    >
      <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
        <MentionChip uri={`nostr:${nip19.npubEncode(quoted.pubkey)}`} />
      </div>
      <div className="mt-0.5 text-[13px] [&>p]:text-slate-600 dark:[&>p]:text-slate-300">
        <Snippet text={words.slice(0, 240)} query={query} lines={2} tags={quoted.tags} />
      </div>
    </div>
  );
}

/**
 * A NIP-18 repost: who reposted, then the reposted post as its own card. Its
 * content carries the post as JSON, or is empty and names it: by `e`, or — a
 * generic repost (16) of a replaceable event — by its `a` address, which names
 * the latest version rather than the one reposted. Its `k` says what kind it
 * is before the post arrives.
 */
function RepostRow({ event, author, score, query, engagement, showType = true }: SerpRowProps) {
  const [, setLocation] = useLocation();
  const open = useCallback(() => setLocation(eventPath(event)), [event, setLocation]);
  const refs = useMemo(() => analyzeNote(event), [event]);
  const inner = refs.repostEvent ?? null;
  const innerAuthor = useLiveProfiles(inner ? [inner.pubkey] : []).get(inner?.pubkey ?? "");
  const addr = !inner && event.kind === 16 ? refs.addrs[0] : undefined;
  const k = tagVal(event, "k");
  const what = event.kind === 16 && k && /^\d+$/.test(k) ? kindTypeLabel(Number(k)).toLowerCase() : "note";
  const naddr = (() => {
    if (!addr) return null;
    try {
      return nip19.naddrEncode({
        kind: addr.kind,
        pubkey: addr.pubkey,
        identifier: addr.identifier,
        relays: addr.relays,
      });
    } catch {
      return null;
    }
  })();
  const nevent = (() => {
    if (inner || naddr || !refs.repostId || !/^[0-9a-f]{64}$/i.test(refs.repostId)) return null;
    try {
      return nip19.neventEncode({ id: refs.repostId.toLowerCase(), relays: refs.quoteRelays.slice(0, 2) });
    } catch {
      return null;
    }
  })();
  const stop = (e: React.MouseEvent) => e.stopPropagation();
  return (
    <div {...rowPropsFor(event, open)}>
      <div className="min-w-0 flex-1" data-testid={`serp-repost-${event.id}`}>
        <AuthorLine
          author={author}
          score={score}
          created_at={event.created_at}
          type={showType ? typeLabelFor(event) : undefined}
          typeOf={event}
        />
        {inner ? (
          <div onClick={stop}>
            <EmbeddedNoteCard
              event={inner}
              author={innerAuthor as ProfileLite | undefined}
              href={eventPath(inner)}
              nested
            />
          </div>
        ) : naddr ? (
          <Link
            href={`/e/${naddr}`}
            onClick={stop}
            className="mt-1.5 inline-flex items-center text-xs font-medium text-brand-link hover:underline"
            data-testid="serp-repost-link"
          >
            ↳ reposted {what}
          </Link>
        ) : nevent ? (
          <div onClick={stop}>
            <QuotedNoteCard id={refs.repostId!.toLowerCase()} uri={`nostr:${nevent}`} query={query} />
          </div>
        ) : (
          <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400">
            Reposted {/^[aeiou]/.test(what) ? "an" : "a"} {what}
          </p>
        )}
        {engagement && <EngagementLine zaps={engagement.zaps} replies={engagement.replies} testId="serp-engagement" />}
      </div>
    </div>
  );
}

/**
 * A NIP-B0 web bookmark (kind 39701), the way a search engine shows a page:
 * who saved it, the site, the page's name out to the page, and the saver's
 * words. The site's own picture joins once the row is near. Title and site
 * open the page; the rest of the row opens the bookmark.
 */
function WebBookmarkRow({
  event,
  author,
  score,
  query,
  engagement,
  showType = true,
  bookmark,
}: SerpRowProps & { bookmark: WebBookmark }) {
  const [, setLocation] = useLocation();
  const open = useCallback(() => setLocation(eventPath(event)), [event, setLocation]);
  const rowRef = useRef<HTMLDivElement | null>(null);
  const meta = useLinkMetadata(bookmark.url, rowRef);
  const [thumbFailed, setThumbFailed] = useState(false);
  const title = bookmark.title ?? meta?.title ?? bookmark.url.replace(/^https?:\/\//i, "");
  const description = bookmark.description || meta?.description || "";
  const thumb = !thumbFailed ? (meta?.image ?? null) : null;
  // The page's own picture under a bookmark its saver flagged (NIP-36) is the placeholder.
  const warned = !!contentWarningOf(event);
  const out = {
    href: bookmark.url,
    target: "_blank",
    rel: "noopener",
    onClick: (e: React.MouseEvent) => e.stopPropagation(),
  };
  return (
    <div {...rowPropsFor(event, open)} ref={rowRef}>
      <div className="min-w-0 flex-1" data-testid={`web-bookmark-${event.id}`}>
        <AuthorLine
          author={author}
          score={score}
          created_at={postedAtOf(event)}
          type={showType ? typeLabelFor(event) : undefined}
          typeOf={event}
        />
        <a
          {...out}
          className="mt-1.5 flex min-w-0 items-center gap-1.5 text-xs leading-4 text-slate-500 hover:text-brand-primary dark:text-slate-400"
          data-testid="web-bookmark-source"
        >
          <Favicon host={bookmark.host} className="h-4 w-4 shrink-0 rounded-sm object-contain" />
          <span className="truncate font-medium text-slate-600 dark:text-slate-300">{bookmark.host}</span>
        </a>
        <a
          {...out}
          className="mt-1 line-clamp-2 block break-words text-lg font-semibold leading-[1.3] text-slate-900 transition-colors hover:text-brand-primary hover:underline dark:text-slate-100 sm:text-xl"
          data-testid="web-bookmark-title"
        >
          <Headline text={title} query={query} tags={event.tags} />
        </a>
        {description && (
          <div className="mt-1.5 [&>p]:text-slate-600 dark:[&>p]:text-slate-300">
            <Snippet text={description} query={query} lines={2} tags={event.tags} />
          </div>
        )}
        {engagement && <EngagementLine zaps={engagement.zaps} replies={engagement.replies} testId="serp-engagement" />}
      </div>
      {thumb && warned ? (
        <SensitiveTile className="h-[92px] w-[92px] shrink-0 rounded-xl" />
      ) : (
        thumb && (
          <a {...out} className="shrink-0" tabIndex={-1}>
            <img
              src={thumb}
              alt=""
              loading="lazy"
              referrerPolicy="no-referrer"
              onError={() => setThumbFailed(true)}
              className="h-[92px] w-[92px] rounded-xl bg-slate-100 object-cover shadow-sm dark:bg-slate-800"
              data-testid="web-bookmark-thumb"
            />
          </a>
        )
      )}
    </div>
  );
}

/**
 * A NIP-84 highlight: what its highlighter said, the passage in a
 * highlighter's colour, and the text it is from — the article by title and
 * author, the page by name and site — with that text's picture on the right.
 */
function HighlightRow({ event, author, score, query, engagement, showType = true }: SerpRowProps) {
  const [, setLocation] = useLocation();
  const open = useCallback(() => setLocation(eventPath(event)), [event, setLocation]);
  const hl = useMemo(() => parseHighlight(event)!, [event]);
  const sourceEvent = useHighlightSourceEvent(hl.source.ref);
  const rowRef = useRef<HTMLDivElement | null>(null);
  const meta = useLinkMetadata(hl.source.ref ? null : hl.source.url, rowRef);
  const cover = sourceEvent ? tagVal(sourceEvent, "image") : meta?.image;
  const thumb = cover && /^https?:\/\//i.test(cover) ? cover : null;
  return (
    <div {...rowPropsFor(event, open)} ref={rowRef}>
      <div className="min-w-0 flex-1">
        <AuthorLine
          author={author}
          score={score}
          created_at={event.created_at}
          type={showType ? typeLabelFor(event) : undefined}
          typeOf={event}
          feed={isFeedAccount(author)}
        />
        {hl.comment && (
          <div className="mt-2" data-testid="serp-highlight-comment">
            <Snippet text={hl.comment} query={query} lines={2} tags={event.tags} />
          </div>
        )}
        <div className="mt-2">
          <HighlightQuote lines={hl.comment ? 3 : 4} testId="serp-highlight-passage">
            <Headline text={hl.passage} query={query} tags={event.tags} />
          </HighlightQuote>
        </div>
        <HighlightSourceLine
          source={hl.source}
          sourceEvent={sourceEvent}
          pageTitle={meta?.title}
          testId="serp-highlight-source"
        />
        {engagement && <EngagementLine zaps={engagement.zaps} replies={engagement.replies} testId="serp-engagement" />}
      </div>
      {thumb && (
        <MediaImg
          src={thumb}
          preset="media_320"
          alt=""
          loading="lazy"
          className="h-[92px] w-[92px] shrink-0 rounded-xl bg-slate-100 object-cover dark:bg-slate-800"
          data-testid="serp-highlight-thumb"
        />
      )}
    </div>
  );
}

/** NIP-34 patches, pull requests and issues: titled by `subject` or their text (lib/gitPatch), never a `title` tag. */
const GIT_ITEM_KINDS = new Set([1617, 1618, 1621]);

/** The kinds whose row reads through lib/resultSummary's reader: listings, streams, apps and git items. */
function readsAsSummary(event: NostrEvent): boolean {
  return (
    (LISTING_EMBED_KINDS.has(event.kind) && parseListing(event) !== null) ||
    event.kind === 30311 ||
    event.kind === 32267 ||
    GIT_ITEM_KINDS.has(event.kind)
  );
}

function NoteRow({ event, author, score, query, engagement, showType = true }: SerpRowProps) {
  const contentFirst = useContext(ContentFirstContext);
  const menu = useContext(RowMenuContext);
  const [, setLocation] = useLocation();
  const open = useCallback(() => setLocation(eventPath(event)), [event, setLocation]);
  // Dead news thumbs (expired signed URLs) vanish rather than render broken.
  const [newsThumbFailed, setNewsThumbFailed] = useState(false);
  // A dead row thumbnail gives its picture's chip back to the text.
  const [thumbFailed, setThumbFailed] = useState(false);

  // Communities, stalls, handlers, reviews and the rest read through lib/thing:
  // several keep their name in JSON content, where the row would say "Structured data".
  const thing = THING_KINDS.has(event.kind) ? describeThing(event) : null;
  // A profile's content is its fields as JSON (NIP-01/24): read as the person, never as "Structured data".
  const profile = event.kind === 0 ? summaryOf(event) : null;
  // A listing (NIP-99, NIP-15), a stream and a git item read the way their All row reads them:
  // a NIP-15 product's name is JSON in content, a stream's state is the Live tab's, not its
  // tag, and an issue is titled by its `subject`, a patch by its own text.
  const read = useMemo(() => (readsAsSummary(event) ? summaryOf(event) : null), [event]);
  // The short facts a reader gives — a price, a goal, a stream's state — on one quiet line.
  // A market and a ballot draw their own summary below.
  const facts =
    read?.facts ??
    (thing && thing.detail.type !== "market" && thing.detail.type !== "ballot" ? summaryOf(event).facts : []);
  const title =
    profile?.title ??
    thing?.title ??
    read?.title ??
    tagVal(event, "title") ??
    tagVal(event, "name") ??
    // An untitled publication, section or shelf reads by its slug ("Section 3"), not by nothing.
    (articleTitle(event) || undefined);
  // The link is the point (a share, or a feed's headline-link-summary): the
  // row shows the page the way a search engine does, not a note with a URL.
  // A Primal/Habla/… link names a Nostr thing and resolves natively below, so it is never a page result.
  const feed = isFeedAccount(author);
  // Marked sensitive (NIP-36): no picture a link brings — the page's own, a preview's — shows in the row.
  const warned = !!contentWarningOf(event);
  // A voice message's content is its file, not a link it shares.
  const shared = useMemo(
    () =>
      !title && event.content && !VOICE_KINDS.has(event.kind)
        ? linkResultOf(event.content, { feedAccount: feed })
        : null,
    [event, title, feed],
  );
  const news = shared && !clientRef(shared.url) ? shared : null;
  // The page's own title, description and picture — asked once the row is near.
  const rowRef = useRef<HTMLDivElement | null>(null);
  const linkMeta = useLinkMetadata(news?.url ?? null, rowRef);

  // A wiki page is AsciiDoc; the row shows its words, not "[[comedian]]".
  // So is a publication's section, whose `== Article I` and `link:url[label]`
  // would read as markup; a shelf has no words, so what it holds stands in.
  // A designation is its rows, read for people; anything else with no
  // content gets the author's own NIP-31 `alt` line, when they wrote one.
  // Ciphertext and JSON are not for reading: the row says what they are.
  // A news or song row returns before any of this is shown, so it reads nothing.
  const shape =
    news || thing || profile || read || event.kind === 10040 || event.kind === 30818
      ? null
      : contentShape(event.content);
  const opaque = shape?.kind === "encrypted" || shape?.kind === "json";
  // A profile, a long-form piece and a voice message each have a line of their own; the rest read below.
  const ownLine = profile
    ? (profile.body ?? "")
    : // An article's line is its NIP-23 `summary`, else its opening words — never its markdown.
      BRIEF_KINDS.has(event.kind)
      ? articleBrief(event)
      : // A voice message's content is its file (NIP-A0): the player below plays it, the words are a caption.
        VOICE_KINDS.has(event.kind)
        ? event.content.replace(/https?:\/\/\S+/g, " ").trim()
        : null;
  const genericBody = news
    ? ""
    : thing
      ? thing.detail.type === "ballot"
        ? "" // its answers draw below, row by row
        : (thing.description ?? "")
      : read
        ? (read.body ?? "")
        : opaque
          ? tagVal(event, "alt") || ""
          : event.kind === 10040
            ? describeDesignation(event).summary
            : (event.kind === 30818
                ? wikiPlainText(event.content)
                : event.kind === PUBLICATION_SECTION_KIND
                  ? sectionPlainText(event)
                  : event.kind === BOOKSHELF_KIND
                    ? shelfLine(event)
                    : event.content) ||
              tagVal(event, "summary") ||
              tagVal(event, "description") ||
              tagVal(event, "alt") ||
              "";
  const body = ownLine ?? genericBody;
  const shapeLine =
    shape?.kind === "encrypted"
      ? "Encrypted — only its owner can read it"
      : shape?.kind === "json"
        ? `Structured data · ${shape.fields} ${shape.fields === 1 ? "field" : "fields"}`
        : null;
  // Same link a feed would card for this note, so the two never disagree.
  // What the text holds, read once per text: a row re-renders on every streamed author score.
  const cardLink = useMemo(() => (body ? primaryLink(parseNoteContent(body)) : null), [body]);
  const quoted = useMemo(() => quotedIn(body).slice(0, 1), [body]);
  const address = useMemo(() => (quoted.length ? [] : addressesIn(body).slice(0, 1)), [body, quoted]);
  // What the row actually shows — text past the clip isn't on screen.
  const shown = useMemo(() => clipAtToken(body, 300), [body]);
  const thumb = useMemo(() => rowThumbMedia(event), [event]);
  // A Primal link names a Nostr thing: an article is its card, the way the
  // note card on a profile shows it (Benjamin, 2026-09-25: megistus's row
  // said "primal.net" where the profile showed White Noise's "We're back").
  // Asked on every render, above the news and song returns: a row turns into
  // a news card when a feed author loads, and the hook count must not move.
  // A news row has no body, so it asks about nothing.
  const cardRef = cardLink ? clientRef(cardLink) : null;
  const cardEntity = useClientLink(cardRef);
  const linkedArticle =
    cardEntity.status === "done" && cardEntity.entity?.kind === "article" ? cardEntity.entity : null;
  // While a Primal link resolves, no metadata card either: it would flash and go.
  const plainCardLink =
    cardLink && !cardRef
      ? cardLink
      : cardLink && cardEntity.status === "done" && cardEntity.entity === null
        ? cardLink
        : null;

  const rowProps = rowPropsFor(event, open);
  // The file a voice message plays (NIP-A0), with its imeta's running time.
  const voiceUrl = VOICE_KINDS.has(event.kind) ? embedAudioUrl(event) : null;
  const voice = voiceUrl
    ? { url: voiceUrl, durationSec: mediaItemsOf(event).find((i) => i.url === voiceUrl)?.durationSec }
    : null;

  if (news && wavlakeTrackId(news.url)) {
    // The link IS a song (Wavlake, or a StableKraft storefront on its
    // catalogue): play it here, in the row, instead of pointing at the page.
    return (
      <div {...rowProps}>
        <div className="min-w-0 flex-1">
          <div className="min-w-0" data-testid="news-source">
            <AuthorLine author={author} score={score} created_at={event.created_at}>
              <span className="hidden min-w-0 items-center gap-1 text-xs text-slate-400 dark:text-slate-500 sm:inline-flex">
                ·
                <Favicon host={news.domain} className="h-3.5 w-3.5 shrink-0 rounded-sm object-contain" />
                <span className="truncate">{news.domain}</span>
              </span>
            </AuthorLine>
          </div>
          {/* The poster's words — the headline was only ever the note's text. */}
          <div className="mt-1.5 [&>p]:text-slate-700 dark:[&>p]:text-slate-200">
            <Snippet text={[news.headline, news.words].filter(Boolean).join(" ")} query={query} lines={2} />
          </div>
          <div onClick={(e) => e.stopPropagation()}>
            <WavlakeTrackCard url={news.url} />
          </div>
          {engagement && (
            <EngagementLine zaps={engagement.zaps} replies={engagement.replies} testId="serp-engagement" />
          )}
        </div>
      </div>
    );
  }

  if (news) {
    // A link result, the way Google shows a page: who shared it, the source
    // line (site name, domain), the page's title, a description, a picture.
    // Title, source and picture open the page; the rest of the row opens the note.
    const text = linkResultText(news, linkMeta);
    const siteName =
      linkMeta?.siteName && linkMeta.siteName.toLowerCase() !== news.domain.toLowerCase() ? linkMeta.siteName : null;
    const thumb = news.imageUrl ?? linkMeta?.image ?? null;
    const thumbCls = "h-[92px] w-[92px] rounded-xl bg-slate-100 object-cover shadow-sm dark:bg-slate-800";
    const out = {
      href: news.url,
      target: "_blank",
      rel: "noopener",
      onClick: (e: React.MouseEvent) => e.stopPropagation(),
    };
    return (
      <div {...rowProps} ref={rowRef}>
        <div className="min-w-0 flex-1">
          {!contentFirst && (
            <AuthorLine
              author={author}
              score={score}
              created_at={event.created_at}
              type={feed || news.headline ? "News" : undefined}
              typeOf={event}
              feed={feed}
            />
          )}
          <div className="flex items-center">
            <a
              {...out}
              className={`${contentFirst ? "" : "mt-1.5"} flex min-w-0 items-center gap-1.5 text-xs leading-4 text-slate-500 hover:text-brand-primary dark:text-slate-400`}
              data-testid="news-source"
            >
              <Favicon host={news.domain} className="h-4 w-4 shrink-0 rounded-sm object-contain" />
              <span className="truncate font-medium text-slate-600 dark:text-slate-300">{siteName ?? news.domain}</span>
              {/* The domain beside the name from `sm:` up; a phone shows the name alone. */}
              {siteName && (
                <span className="hidden truncate text-slate-400 dark:text-slate-500 sm:inline">· {news.domain}</span>
              )}
            </a>
            {contentFirst && menu}
          </div>
          {text.title && (
            <a
              {...out}
              className="mt-1 line-clamp-2 block break-words text-lg font-semibold leading-[1.3] text-slate-900 transition-colors hover:text-brand-primary hover:underline dark:text-slate-100 sm:text-xl"
              data-testid="news-headline"
            >
              <Headline text={text.title} query={query} />
            </a>
          )}
          {text.description && (
            <div className="mt-1.5 [&>p]:text-slate-600 dark:[&>p]:text-slate-300">
              <Snippet text={text.description} query={query} lines={2} />
            </div>
          )}
          <TranslateLine text={`${text.title ?? ""}\n${text.description ?? ""}`.trim()} />
          {engagement && (
            <EngagementLine zaps={engagement.zaps} replies={engagement.replies} testId="serp-engagement" />
          )}
        </div>
        {thumb && warned ? (
          <SensitiveTile className={`shrink-0 ${thumbCls}`} />
        ) : (
          thumb &&
          !newsThumbFailed && (
            <a {...out} className="shrink-0" tabIndex={-1}>
              <img
                src={thumb}
                alt=""
                loading="lazy"
                referrerPolicy="no-referrer"
                onError={() => setNewsThumbFailed(true)}
                className={thumbCls}
                data-testid="news-thumb"
              />
            </a>
          )
        )}
      </div>
    );
  }

  // The picture on the right is this URL; a chip for it in the text is the
  // same picture's address, said again.
  const thumbUrl = !thumbFailed && (thumb.poster === thumb.url || thumb.isVideo) ? thumb.url : null;
  return (
    <div {...rowProps}>
      <div className="min-w-0 flex-1">
        <AuthorLine
          author={author}
          score={score}
          created_at={postedAtOf(event)}
          type={showType ? typeLabelFor(event) : undefined}
          typeIcon={showType ? dlistTypeFor(event)?.icon : undefined}
          typeOf={event}
          feed={isFeedAccount(author)}
        />
        {/* A chat message says where it was said (its channel, its stream, its group). */}
        {CHAT_KINDS.has(event.kind) && <ChatContextLine event={event} className="mt-1" />}
        {title && (
          <div className="mt-1.5 text-lg font-semibold leading-[1.3] text-slate-900 transition-colors group-hover:text-brand-primary dark:text-slate-100 sm:text-xl [&>p]:text-lg [&>p]:font-semibold [&>p]:leading-[1.3] sm:[&>p]:text-xl">
            <Snippet text={title} query={query} lines={2} tags={event.tags} />
          </div>
        )}
        {shapeLine && (
          <p
            className="mt-1.5 inline-flex items-center gap-1 text-xs text-slate-400 dark:text-slate-500"
            data-testid="serp-content-shape"
          >
            {shape?.kind === "encrypted" ? <Lock className="h-3 w-3" /> : <Braces className="h-3 w-3" />} {shapeLine}
          </p>
        )}
        {body && (
          <div className={title ? "mt-1.5" : "mt-2"}>
            <Snippet
              text={shown}
              query={query}
              lines={title ? 2 : 3}
              hide={linkedArticle ? cardLink : thumbUrl}
              tags={event.tags}
            />
            {/* X's "Translate post" for text in another language — on-device, quiet. */}
            <TranslateLine text={body.slice(0, 1000)} />
          </div>
        )}
        {/* A voice message plays in its row, as on the Media tab's card. */}
        {voice && (
          <div className="mt-2 max-w-md" data-noopen onClick={(e) => e.stopPropagation()}>
            <EmbeddedTrackCard
              id={`serp:${event.id}`}
              title={kindLabel(event)}
              artist={author ? getDisplayLabel(author) : undefined}
              audio={voice.url}
              durationSec={voice.durationSec}
            />
          </div>
        )}
        {facts.length > 0 && (
          <p
            className="mt-1 truncate text-xs text-slate-500 dark:text-slate-400"
            data-testid={`serp-facts-${event.id}`}
          >
            {facts.join(" · ")}
          </p>
        )}
        {thing?.detail.type === "market" && (
          <div className="mt-2.5 max-w-md">
            <MarketSummary detail={thing.detail} link={thing.link} testId={`serp-market-${event.id}`} />
          </div>
        )}
        {thing?.detail.type === "ballot" && (
          <div className="mt-2.5 max-w-md">
            <BallotAnswers detail={thing.detail} testId={`serp-ballot-${event.id}`} />
          </div>
        )}
        {/* A poll's options, compactly — its tally is on its page. */}
        {POLL_KINDS.has(event.kind) && (
          <div className="max-w-md" data-testid={`serp-poll-${event.id}`}>
            <PollCard event={event} compact />
          </div>
        )}
        {linkedArticle && (
          <div onClick={(e) => e.stopPropagation()}>
            <EmbeddedArticleCard event={linkedArticle.event} author={linkedArticle.author} />
          </div>
        )}
        {plainCardLink && (
          <div onClick={(e) => e.stopPropagation()}>
            <LinkPreviewCard
              url={plainCardLink}
              showImage={!thumb.url && !warned}
              sensitive={warned}
              context={[title, shown].filter(Boolean).join("\n")}
            />
          </div>
        )}
        {quoted.map((q) => (
          <div key={q.id} onClick={(e) => e.stopPropagation()}>
            <QuotedNoteCard id={q.id} uri={q.uri} query={query} />
          </div>
        ))}
        {/* A linked article, list or video by address: a way to it, in place of the key the text held. */}
        {address.map((a) => (
          <Link
            key={a.uri}
            href={`/e/${a.uri.slice("nostr:".length)}`}
            onClick={(e: React.MouseEvent) => e.stopPropagation()}
            className="mt-1.5 inline-flex items-center text-xs font-medium text-brand-link hover:underline"
            data-testid="serp-address-link"
          >
            ↳ {kindTypeLabel(a.kind).toLowerCase()}
          </Link>
        ))}
        {engagement && <EngagementLine zaps={engagement.zaps} replies={engagement.replies} testId="serp-engagement" />}
      </div>
      <RowThumb event={event} author={author} score={score} onFail={() => setThumbFailed(true)} />
    </div>
  );
}
