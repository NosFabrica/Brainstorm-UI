import { CompromisedMark } from "@/components/compromised/CompromisedMark";
import { CompromisedWatermark, WATERMARK_HOST } from "@/components/compromised/CompromisedWatermark";
import { useCompromisedRing } from "@/hooks/useCompromised";
import { memo, useState, useMemo, type MouseEvent } from "react";
import { EMBEDDED_THING_KINDS } from "@/components/share/ThingAddressRef";
import { useTierGranularity } from "@/hooks/useTierGranularity";
import { TierTile } from "@/components/score/TierTile";
import { useAuthorScores } from "@/hooks/useAuthorScores";
import { useLocation, Link } from "wouter";
import { Heart, Repeat2, MessageSquare } from "lucide-react";
import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/avatar";
import { HoverCard, HoverCardTrigger, HoverCardContent } from "@/components/ui/hover-card";
import { shareTierFor } from "@/components/share/TrustScoreBadge";
import { VerificationCoin, useTierRing, useCoinReplacedByRing } from "@/components/score/VerificationCoin";
import { NoteContent } from "@/components/share/NoteContent";
import { contentWarningOf } from "@/lib/nip36";
import { TranslateLine } from "@/components/share/TranslateLine";
import { parseNoteContent } from "@/lib/noteContent";
import { AnswerOnCard } from "@/components/share/answer/Answer";
import { underWays } from "@/lib/answerWays";
import { EmbeddedNoteCard } from "@/components/share/EmbeddedNoteCard";
import { NoteTagRow } from "@/components/share/NoteTagChips";
import type { NoteTag } from "@/services/tags";
import { EmbeddedArticleCard } from "@/components/share/EmbeddedArticleCard";
import { EmbeddedListCard } from "@/components/share/ListPreview";
import { ITEM_LIST_KINDS } from "@/lib/listItems";
import { useShareNav } from "@/components/share/ShareNavContext";
import { analyzeNote, addrCoord, noteHeadingOf, type MinimalEvent } from "@/lib/noteRefs";
import { kindTypeLabel } from "@/lib/kindLabel";
import { POLL_KINDS } from "@/lib/pollKinds";
import { LazyPollCard } from "@/components/share/LazyPollCard";
import { npubFromPubkey, eventPath } from "@/lib/shareId";
import { DefaultAvatarImg } from "@/components/share/DefaultAvatarImg";
import { EmojiText, ProfileEmojiText } from "@/components/ui/custom-emoji";
import { nameIn } from "@/lib/displayName";

/**
 * Click anywhere on a card to open it, EXCEPT on real interactive descendants
 * (links, buttons, video controls, or anything marked data-noopen). Nested
 * clickable cards stopPropagation so only the innermost one fires.
 */
export function openOnCardClick(href: string | undefined, navigate: (to: string) => void) {
  if (!href) return undefined;
  return (e: MouseEvent) => {
    if ((e.target as HTMLElement).closest("a, button, video, [data-noopen]")) return;
    e.stopPropagation();
    navigate(href);
  };
}

type ProfileLite = { name?: string; display_name?: string; picture?: string; nip05?: string };

// Posts longer than this get collapsed behind a "Show more".
const LONG_NOTE_CHARS = 280;

function ago(ts?: number): string {
  if (!ts) return "";
  const s = Math.floor(Date.now() / 1000 - ts);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 2592000) return `${Math.floor(s / 86400)}d ago`;
  return `${Math.floor(s / 2592000)}mo ago`;
}

/** A reply-to chip: small avatar + clickable @name (opens the nav confirm). */
function ReplyTarget({ pubkey, profiles }: { pubkey: string; profiles: Map<string, ProfileLite> }) {
  const requestNav = useShareNav();
  const tierRing = useTierRing();
  const scoreOf = useAuthorScores([pubkey]);
  const p = profiles.get(pubkey);
  const name = nameIn(p) ?? "someone";
  let npub = "";
  try {
    npub = npubFromPubkey(pubkey);
  } catch {
    /* ignore */
  }
  return (
    <button
      type="button"
      onClick={() => requestNav({ kind: "profile", target: npub || pubkey, label: name, picture: p?.picture })}
      className="inline-flex items-center gap-1 hover:underline"
    >
      <Avatar
        className={`h-4 w-4 rounded-full border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 ${tierRing(scoreOf(pubkey), false, "sm", true) ?? ""}`}
      >
        {p?.picture ? <AvatarImage src={p.picture} alt={name} className="object-cover" /> : null}
        <AvatarFallback className="overflow-hidden rounded-full">
          <DefaultAvatarImg />
        </AvatarFallback>
      </Avatar>
      <span className="font-medium text-brand-link">
        @<ProfileEmojiText pubkey={pubkey} text={name} />
      </span>
    </button>
  );
}

export interface NoteCounts {
  replies: number;
  reposts: number;
  reactions: number;
}

function NoteCountsLine({ counts }: { counts: NoteCounts }) {
  const said = [
    { Icon: MessageSquare, n: counts.replies, of: "replies" },
    { Icon: Repeat2, n: counts.reposts, of: "reposts" },
    { Icon: Heart, n: counts.reactions, of: "reactions" },
  ].filter(({ n }) => n > 0);
  return (
    <div
      className="flex items-center gap-3 px-1 text-[11px] text-slate-500 dark:text-slate-400"
      data-testid="note-counts"
    >
      {said.map(({ Icon, n, of }) => (
        <span key={of} className="inline-flex items-center gap-1" title={`${n} ${of}`}>
          <Icon className="h-3 w-3" aria-hidden />
          {n}
        </span>
      ))}
    </div>
  );
}

/**
 * A single note on the share page, Primal-style: reposts show the original,
 * replies show the people answered (with avatars, excluding the author),
 * mentions resolve to names, quoted notes embed, and very long posts collapse
 * behind "Show more".
 *
 * Memoised: feeds and results render many, and re-render them all whenever
 * one arrives. What it reads of the note (its refs, its quotes, its cards) is
 * memoised on the props it comes from, so a card whose props didn't change
 * costs nothing.
 */
export const ShareNoteCard = memo(function ShareNoteCard({
  event,
  profiles,
  eventsById,
  addrByCoord,
  href,
  forceExpanded = false,
  reading = false,
  showAuthor = false,
  authorScore,
  tags,
  counts,
  relayHints,
}: {
  event: MinimalEvent;
  profiles: Map<string, ProfileLite>;
  eventsById: Map<string, MinimalEvent>;
  addrByCoord?: Map<string, MinimalEvent>;
  /** When set, the whole card opens this path (e.g. the note's /e page). */
  href?: string;
  /** Show the full note with no "Show more" (used on the /e single-post view). */
  forceExpanded?: boolean;
  /** Set the body for reading — the /e single-post view (see NoteContent). */
  reading?: boolean;
  /** Show a clickable author header (avatar + name) — for multi-author feeds
   *  like the hashtag/topic page, where the poster isn't otherwise implied. */
  showAuthor?: boolean;
  /** Author's Web-of-Trust score (0..1) — drives the avatar's tier ring and the
   *  trust hovercard in the author header. */
  authorScore?: number | null;
  /** What the network says this note is about (rung C2). Passed in rather than
   *  fetched here: a page rendering several notes must read them in ONE batched
   *  query, not one per card — see ACCEPTANCE C2 and `useEventTagsBatch`. */
  tags?: NoteTag[];
  /** How it is doing, where the page counted: said at its foot, silent at zero. */
  counts?: NoteCounts;
  /** Where the event was found: a poll asks for its answers there too. */
  relayHints?: string[];
}) {
  const tierRing = useTierRing();
  const coinReplaced = useCoinReplacedByRing();
  const [granularity] = useTierGranularity();
  const [expanded, setExpanded] = useState(false);
  const [, navigate] = useLocation();
  // A repost renders the note it points at, not this event — so it needs none
  // of what follows. Every hook still runs for it (the card is rendered unkeyed
  // on the featured / single-event pages, so one instance can flip between a
  // repost and a plain note), but with inputs that make each a no-op rather
  // than parsing content and fetching a score nothing will read.
  const isRepost = event.kind === 6 || event.kind === 16;
  const hasMedia = useMemo(
    () =>
      !isRepost &&
      parseNoteContent(event.content || "").some((t) => t.type === "image" || t.type === "video" || t.type === "audio"),
    [event.content, isRepost],
  );
  const authorNpub = useMemo(() => {
    try {
      return npubFromPubkey(event.pubkey);
    } catch {
      return "";
    }
  }, [event.pubkey]);
  // Same fallback as EmbeddedNoteCard: callers that fetched a score pass it,
  // the rest (more-from-author, tagged notes) ride the shared house cache.
  const authorFallbackOf = useAuthorScores(isRepost || authorScore != null ? [] : [event.pubkey]);
  // A compromised author's ring is red whatever the trust display is set to.
  const compromisedRing = useCompromisedRing(event.pubkey);
  const onCardClick = openOnCardClick(href, navigate);
  const clickable = href ? "cursor-pointer" : "";
  const a = useMemo(() => analyzeNote(event), [event]);

  // Addressable refs (e.g. NIP-23 articles) resolved to events, deduped by coord.
  const { articles, listCoords } = useMemo(() => {
    const articles: MinimalEvent[] = [];
    if (addrByCoord) {
      const seen = new Set<string>();
      for (const ad of a.addrs) {
        const key = addrCoord(ad);
        // A market or ballot is drawn where it is named (NoteContent's ThingAddressRef), not again below.
        if (EMBEDDED_THING_KINDS.has(ad.kind)) continue;
        if (seen.has(key)) continue;
        seen.add(key);
        const ev = addrByCoord.get(key);
        if (ev) articles.push(ev);
      }
    }
    const listCoords = new Set(
      articles
        .filter((ev) => ITEM_LIST_KINDS.has(ev.kind))
        .map((ev) => `${ev.kind}:${ev.pubkey}:${ev.tags.find((t) => t[0] === "d")?.[1] ?? ""}`),
    );
    return { articles, listCoords };
  }, [a, addrByCoord]);

  // Quoted notes resolved to events; NoteContent leaves their inline stubs out, since the cards below show them.
  const { quoted, embeddedIds } = useMemo(() => {
    const quoted = a.quoteIds.map((id) => eventsById.get(id)).filter(Boolean) as MinimalEvent[];
    return { quoted, embeddedIds: new Set(quoted.map((q) => q.id)) };
  }, [a, eventsById]);
  const contentWarning = useMemo(() => contentWarningOf(event), [event]);

  if (isRepost) {
    // NIP-18: the post itself in the content, else a generic repost's `a` (a replaceable
    // event, its latest version), else its `e`; its `k` names the kind before either arrives.
    const reposted = event.kind === 16 ? a.addrs[0] : undefined;
    // The store's copy of the `e` first; the JSON only when it is signed and is that note (lib/embeddedEvent).
    const inner =
      (a.repostId ? eventsById.get(a.repostId) : undefined) ??
      a.repostEvent ??
      (reposted ? addrByCoord?.get(addrCoord(reposted)) : undefined);
    const k = event.kind === 16 ? event.tags.find((t) => t[0] === "k")?.[1] : undefined;
    const what = k && /^\d+$/.test(k) ? kindTypeLabel(Number(k)).toLowerCase() : "note";
    return (
      <div data-testid="note-repost" onClick={onCardClick} className={clickable}>
        <p className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-slate-500 dark:text-slate-400">
          <Repeat2 className="h-3.5 w-3.5 text-emerald-600" /> Reposted
        </p>
        {inner && reading && inner.kind === 1 ? (
          // On the repost's own page the reposted note IS the content — set
          // it for reading, not shrunk into a quote card.
          <>
            <ShareNoteCard
              event={inner}
              profiles={profiles}
              eventsById={eventsById}
              addrByCoord={addrByCoord}
              forceExpanded
              reading
              showAuthor
            />
            {/* Its replies live on its own page. */}
            <Link
              href={eventPath(inner)}
              className="mt-3 inline-block text-sm font-semibold text-brand-link hover:underline"
              data-testid="repost-open-original"
            >
              Open the original note and its replies →
            </Link>
          </>
        ) : inner ? (
          <EmbeddedNoteCard
            event={inner}
            author={profiles.get(inner.pubkey)}
            profiles={profiles}
            href={eventPath(inner)}
          />
        ) : (
          <p className="text-sm text-slate-400 dark:text-slate-500" data-testid="note-repost-missing">
            Reposted {/^[aeiou]/.test(what) ? "an" : "a"} {what}
          </p>
        )}
        <p className="mt-1.5 text-xs text-slate-400 dark:text-slate-500">{ago(event.created_at)}</p>
        {/* Answering a repost is answering the post. */}
        {inner && <AnswerOnCard event={inner} author={nameIn(profiles.get(inner.pubkey))} />}
      </div>
    );
  }

  // Reply targets = people replied to, excluding the note's own author (don't
  // show the profile owner replying to themselves).
  const replyTargets = a.replyToPubkeys.filter((pk) => pk !== event.pubkey);

  // Notes with media (video/image/audio) always render expanded — collapsing a
  // post behind "Show more" would cut off its video/image. Only long text-only
  // notes get the height clamp.
  const isLong = !hasMedia && (event.content?.length ?? 0) > LONG_NOTE_CHARS;
  const collapsed = isLong && !expanded && !forceExpanded;

  const heading = noteHeadingOf(event);
  // Where it can be answered, the reply button says how many have (useAnswers): not twice.
  const answerable = underWays(event).length > 0;
  const authorProfile = profiles.get(event.pubkey);
  const authorName = nameIn(authorProfile) || (authorNpub ? `${authorNpub.slice(0, 10)}…` : "Someone");
  const authorHandle = authorProfile?.nip05
    ? authorProfile.nip05.replace(/^_@/, "@")
    : authorNpub
      ? `@${authorNpub.slice(0, 12)}…`
      : "";
  const effectiveAuthorScore = authorScore ?? authorFallbackOf(event.pubkey);
  const authorTier = typeof effectiveAuthorScore === "number" ? shareTierFor(effectiveAuthorScore, granularity) : null;
  // Through the hook, not an inline boxShadow — the old style drew in EVERY
  // display mode (number and off included); the ring is tier/word chrome.
  const authorRing = compromisedRing ?? tierRing(effectiveAuthorScore) ?? "";

  return (
    <div data-testid="note-card" onClick={onCardClick} className={`${WATERMARK_HOST} ${clickable}`}>
      <CompromisedWatermark pubkey={event.pubkey} postedAt={event.created_at} eventId={event.id} />
      {showAuthor && (
        <div className="mb-2.5 flex items-center gap-2.5" data-testid="note-author">
          <HoverCard openDelay={150} closeDelay={80}>
            <HoverCardTrigger asChild>
              <div
                role="link"
                tabIndex={0}
                data-noopen
                onClick={(e) => {
                  e.stopPropagation();
                  if (authorNpub) navigate(`/p/${authorNpub}`);
                }}
                className="group/author flex min-w-0 flex-1 cursor-pointer items-center gap-2.5"
              >
                <Avatar className={`h-9 w-9 shrink-0 border border-slate-200 dark:border-slate-800 ${authorRing}`}>
                  {authorProfile?.picture ? (
                    <AvatarImage src={authorProfile.picture} alt={authorName} className="object-cover" />
                  ) : null}
                  <AvatarFallback className="overflow-hidden">
                    <DefaultAvatarImg />
                  </AvatarFallback>
                </Avatar>
                <div className="min-w-0">
                  <p className="flex min-w-0 items-center gap-1.5 text-sm font-semibold text-slate-900 dark:text-slate-100">
                    <span className="truncate group-hover/author:underline" data-testid="note-author-name">
                      <ProfileEmojiText pubkey={event.pubkey} text={authorName} />
                    </span>
                    <CompromisedMark pubkey={event.pubkey} />
                  </p>
                  {authorHandle && (
                    <p className="truncate text-xs text-slate-500 dark:text-slate-400">{authorHandle}</p>
                  )}
                </div>
              </div>
            </HoverCardTrigger>
            {authorTier && typeof effectiveAuthorScore === "number" && (
              <HoverCardContent
                align="start"
                className="w-64 rounded-2xl border border-slate-200 bg-white p-4 shadow-xl dark:border-slate-800 dark:bg-slate-900"
                data-testid="note-author-trust"
              >
                <div className="flex items-center gap-3">
                  <Avatar className={`h-10 w-10 shrink-0 ${authorRing}`}>
                    {authorProfile?.picture ? (
                      <AvatarImage src={authorProfile.picture} alt={authorName} className="object-cover" />
                    ) : null}
                    <AvatarFallback className="overflow-hidden">
                      <DefaultAvatarImg />
                    </AvatarFallback>
                  </Avatar>
                  <div className="min-w-0">
                    <p className="flex min-w-0 items-center gap-1.5 text-sm font-bold text-slate-900 dark:text-slate-100">
                      <span className="truncate">
                        <ProfileEmojiText pubkey={event.pubkey} text={authorName} />
                      </span>
                      <CompromisedMark pubkey={event.pubkey} />
                    </p>
                    {authorHandle && (
                      <p className="truncate text-xs text-slate-500 dark:text-slate-400">{authorHandle}</p>
                    )}
                  </div>
                </div>
                <TierTile score01={effectiveAuthorScore} pov="global" caption="Verification Score" className="mt-3" />
                <p className="mt-2.5 text-[11px] leading-snug text-slate-400 dark:text-slate-500">
                  Ranked into this topic by trusted accounts — not follower counts.
                </p>
              </HoverCardContent>
            )}
          </HoverCard>
          {typeof effectiveAuthorScore === "number" && (
            <VerificationCoin
              score01={effectiveAuthorScore}
              pov="global"
              size={24}
              className={tierRing(effectiveAuthorScore) && coinReplaced ? "sr-only ml-auto" : "ml-auto"}
            />
          )}
          <span className="shrink-0 text-xs text-slate-400 dark:text-slate-500">{ago(event.created_at)}</span>
        </div>
      )}
      {a.isReply && replyTargets.length > 0 && (
        <p
          className="mb-1.5 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-slate-500 dark:text-slate-400"
          data-testid="note-reply-context"
        >
          <MessageSquare className="h-3.5 w-3.5 text-slate-400 dark:text-slate-500" />
          <span>Replying to</span>
          {replyTargets.slice(0, 3).map((pk) => (
            <ReplyTarget key={pk} pubkey={pk} profiles={profiles} />
          ))}
          {replyTargets.length > 3 && (
            <span className="text-slate-400 dark:text-slate-500">+{replyTargets.length - 3}</span>
          )}
        </p>
      )}

      {/* A thread's title (NIP-7D) or a note's subject (NIP-14): its heading. */}
      {heading &&
        (reading ? (
          <h1
            className="mb-3 break-words text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100 sm:text-2xl"
            style={{ fontFamily: "var(--font-display)" }}
            data-testid="note-heading"
          >
            <EmojiText text={heading} tags={event} />
          </h1>
        ) : (
          <p
            className="mb-1 break-words text-[15px] font-semibold leading-snug text-slate-900 dark:text-slate-100"
            data-testid="note-heading"
          >
            <EmojiText text={heading} tags={event} />
          </p>
        ))}

      <div className={collapsed ? "relative max-h-32 overflow-hidden" : undefined}>
        <NoteContent
          key={event.id}
          content={event.content}
          compact={!reading}
          reading={reading}
          profiles={profiles}
          linkCard
          imageOpensThread={!!href}
          tags={event.tags}
          contentWarning={contentWarning}
          embeddedIds={embeddedIds}
          // A linked list is drawn as its card below: the card is its link.
          embeddedCoords={listCoords}
          embedThings
          authorName={nameIn(profiles.get(event.pubkey))}
        />
        {/* X's "Translate post" for notes in another language — on-device, quiet. */}
        {event.content?.trim() && <TranslateLine text={event.content} />}
        {collapsed && (
          <div className="absolute inset-x-0 bottom-0 h-12 bg-gradient-to-t from-white to-transparent dark:from-slate-900" />
        )}
      </div>
      {isLong && !forceExpanded && (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="mt-1 text-xs font-semibold text-brand-link hover:underline"
          data-testid="note-show-more"
        >
          {expanded ? "Show less" : "Show more"}
        </button>
      )}

      {/* A poll's options under its question: the tally on its own page, the options in a list. */}
      {POLL_KINDS.has(event.kind) && <LazyPollCard event={event} compact={!reading} relayHints={relayHints} />}

      {quoted.map((qe) => (
        <EmbeddedNoteCard
          key={qe.id}
          event={qe}
          author={profiles.get(qe.pubkey)}
          profiles={profiles}
          href={eventPath(qe)}
        />
      ))}

      {articles.map((ae) =>
        // A linked bookmark set is a list, not an article with the default cover.
        ITEM_LIST_KINDS.has(ae.kind) ? (
          <EmbeddedListCard key={ae.id} event={ae} author={profiles.get(ae.pubkey)} />
        ) : (
          <EmbeddedArticleCard key={ae.id} event={ae} author={profiles.get(ae.pubkey)} />
        ),
      )}

      {!showAuthor && <p className="mt-1.5 text-xs text-slate-400 dark:text-slate-500">{ago(event.created_at)}</p>}

      {/* Read-only here. The affordance to ADD a tag lives on the note's own
          page, where there's room for a picker and the reader has the whole
          post in view — a picker per card in a six-note list is clutter. */}
      {tags && tags.length > 0 && <NoteTagRow tags={tags} />}
      {/* The post's own page has its row for this, at the head of the comments. */}
      {!reading && (
        <AnswerOnCard
          event={event}
          author={nameIn(authorProfile)}
          beside={counts && <NoteCountsLine counts={answerable ? { ...counts, replies: 0 } : counts} />}
        />
      )}
    </div>
  );
});
