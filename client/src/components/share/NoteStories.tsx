import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link } from "wouter";
import { fetchUnfurl } from "@/services/unfurl";
import { useNearViewport } from "@/hooks/useNearViewport";
import { useConnectionSpeed } from "@/lib/connection";
import { MediaImg } from "@/components/ui/media-img";
import { relativeTime } from "@/lib/relativeTime";
import { contentWarningOf } from "@/lib/nip36";
import { isPictureBlock, noteStory, type NoteStory } from "@/lib/noteStory";
import type { MinimalEvent } from "@/lib/noteRefs";
import { cn } from "@/lib/utils";

/**
 * The profile page's topic blocks drawn as a front page (lib/noteTopics, lib/noteStory): a
 * curated list as a lead story beside its next headlines, a topic as two columns of headlines
 * with a thumbnail each, or as a photo grid when its notes are mostly pictures. Every story
 * opens the note's own page, where the link, its preview and the replies are.
 *
 * Headlines are the author's own lines. The link-preview service (services/unfurl) adds a
 * picture and a summary when the site gives one, asked only for stories scrolled near, and not
 * on a slow connection. A note marked sensitive (NIP-36) shows its words only.
 */

/** Start asking a little before the story is read, as link previews do. */
const NEAR = "400px";

interface Card {
  title: string | null;
  description: string | null;
  image: string | null;
}

function useStoryCard(url: string | null, near: boolean): Card | null {
  const [card, setCard] = useState<Card | null>(null);
  const speed = useConnectionSpeed();
  const wanted = !!url && near && speed === "normal";
  useEffect(() => {
    if (!wanted || !url) return;
    let alive = true;
    void fetchUnfurl(url).then((m) => {
      if (alive && m?.kind === "page") setCard({ title: m.title, description: m.description, image: m.image });
    });
    return () => {
      alive = false;
    };
  }, [url, wanted]);
  return card;
}

const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

/** What a story shows: its words, summary, picture and footer line. */
function useStoryView(ev: MinimalEvent, story: NoteStory, near: boolean) {
  const card = useStoryCard(story.shape === "link" ? story.url : null, near);
  const covered = !!contentWarningOf(ev);
  const isLink = story.shape === "link";
  const headline = isLink ? story.headline || card?.title || story.host || "" : story.headline;
  // A summary that only repeats the headline says nothing.
  const described = card?.description && !norm(card.description).startsWith(norm(headline)) ? card.description : "";
  const summary = isLink ? described || story.body : "";
  const picture = covered ? null : (story.images[0] ?? card?.image ?? null);
  const foot = [isLink ? story.host : null, relativeTime(ev.created_at)].filter(Boolean).join(" · ");
  return { isLink, headline, summary, picture, foot };
}

const HEAD = "font-bold text-slate-900 group-hover:underline dark:text-slate-100";
const WORDS = "text-slate-700 dark:text-slate-300";
const SUMMARY = "text-slate-600 dark:text-slate-400";
const FOOT = "text-xs text-slate-500 dark:text-slate-400";
const PICTURE = "bg-slate-100 object-cover dark:bg-slate-800";

function StoryRow({
  ev,
  story,
  href,
  thumb = true,
  className,
}: {
  ev: MinimalEvent;
  story: NoteStory;
  href: string;
  thumb?: boolean;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const near = useNearViewport(ref, NEAR);
  const v = useStoryView(ev, story, near);
  return (
    <div ref={ref} className={className} data-testid="share-story-row">
      <Link href={href} className="group flex gap-3 py-4 no-underline">
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          {v.isLink ? (
            <span className={cn("line-clamp-3 text-[15px] leading-snug", HEAD)}>{v.headline}</span>
          ) : (
            <span className={cn("line-clamp-4 whitespace-pre-line text-sm leading-relaxed", WORDS)}>{v.headline}</span>
          )}
          {v.summary && <span className={cn("line-clamp-2 text-[13px] leading-snug", SUMMARY)}>{v.summary}</span>}
          <span className={FOOT}>{v.foot}</span>
        </span>
        {thumb && v.picture && (
          <MediaImg
            src={v.picture}
            preset="media_320"
            alt=""
            loading="lazy"
            referrerPolicy="no-referrer"
            className={cn("h-[72px] w-[72px] shrink-0 rounded-lg", PICTURE)}
          />
        )}
      </Link>
    </div>
  );
}

type StoryView = ReturnType<typeof useStoryView>;

function LeadStory({ v, href, wide }: { v: StoryView; href: string; wide: boolean }) {
  return (
    <div data-testid="share-story-lead">
      <Link href={href} className="group flex flex-col gap-2.5 no-underline">
        {v.picture && (
          <MediaImg
            src={v.picture}
            preset="media_640"
            alt=""
            loading="lazy"
            referrerPolicy="no-referrer"
            className={cn("aspect-[1.91/1] w-full rounded-xl", PICTURE)}
          />
        )}
        {v.isLink ? (
          <span className={cn(wide ? "text-[26px]" : "text-[22px]", "leading-tight", HEAD)}>{v.headline}</span>
        ) : (
          <span className={cn("line-clamp-6 whitespace-pre-line text-base leading-relaxed", WORDS)}>{v.headline}</span>
        )}
        {v.summary && <span className={cn("line-clamp-3 text-sm leading-relaxed", SUMMARY)}>{v.summary}</span>}
        <span className={FOOT}>{v.foot}</span>
      </Link>
    </div>
  );
}

/** Notes only: anything else (a repost) keeps the card the rest of the page draws it with. */
const isStoryKind = (ev: MinimalEvent) => ev.kind === 1;

/**
 * A curated list ("Home Page"): its newest as the lead story. With a picture, the next
 * headlines stand beside it; without one, the lead runs the full width and they line up below,
 * so a headline alone never leaves a hole beside it.
 */
export function TopStories({
  events,
  hrefOf,
  fallback,
}: {
  events: MinimalEvent[];
  hrefOf: (ev: MinimalEvent) => string;
  fallback: (ev: MinimalEvent) => ReactNode;
}) {
  const [lead, ...rest] = events;
  if (!lead) return null;
  if (!isStoryKind(lead)) return <TopicStories events={events} hrefOf={hrefOf} fallback={fallback} />;
  return <FrontPage lead={lead} rest={rest} hrefOf={hrefOf} fallback={fallback} />;
}

function FrontPage({
  lead,
  rest,
  hrefOf,
  fallback,
}: {
  lead: MinimalEvent;
  rest: MinimalEvent[];
  hrefOf: (ev: MinimalEvent) => string;
  fallback: (ev: MinimalEvent) => ReactNode;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const near = useNearViewport(ref, NEAR);
  const leadStory = useMemo(() => noteStory(lead), [lead]);
  const stories = useMemo(() => rest.map((ev) => noteStory(ev)), [rest]);
  const v = useStoryView(lead, leadStory, near);
  const beside = !!v.picture;
  const rule = "border-b border-slate-100 last:border-0 dark:border-slate-800/60";
  const row = (ev: MinimalEvent, i: number, className: string) =>
    isStoryKind(ev) ? (
      <StoryRow key={ev.id} ev={ev} story={stories[i]} href={hrefOf(ev)} thumb={false} className={className} />
    ) : (
      <div key={ev.id} className={cn("py-4", className)}>
        {fallback(ev)}
      </div>
    );
  return (
    <div ref={ref} className={cn("grid gap-6", beside && "md:grid-cols-[3fr_2fr]")} data-testid="share-top-stories">
      <LeadStory v={v} href={hrefOf(lead)} wide={!beside} />
      {rest.length > 0 &&
        (beside ? (
          <div className="-my-4 flex flex-col">{rest.map((ev, i) => row(ev, i, rule))}</div>
        ) : (
          <div className="-mb-4 grid border-t border-slate-100 dark:border-slate-800/60 md:grid-cols-3 md:gap-x-6">
            {rest.map((ev, i) => row(ev, i, cn(rule, "md:border-b-0")))}
          </div>
        ))}
    </div>
  );
}

/** A topic's notes: a photo grid when they are mostly pictures, else two columns of headlines. */
export function TopicStories({
  events,
  hrefOf,
  fallback,
}: {
  events: MinimalEvent[];
  hrefOf: (ev: MinimalEvent) => string;
  fallback: (ev: MinimalEvent) => ReactNode;
}) {
  const stories = useMemo(() => events.map((ev) => noteStory(ev)), [events]);
  if (isPictureBlock(stories)) {
    return (
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" data-testid="share-topic-pictures">
        {events.map((ev, i) => {
          const src = contentWarningOf(ev) ? null : stories[i].images[0];
          return (
            <Link
              key={ev.id}
              href={hrefOf(ev)}
              className="block aspect-square overflow-hidden rounded-lg bg-slate-100 dark:bg-slate-800"
              aria-label={stories[i].headline || "Picture"}
            >
              {src ? (
                <MediaImg
                  src={src}
                  preset="media_320"
                  alt=""
                  loading="lazy"
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover"
                />
              ) : (
                <span className="line-clamp-4 p-3 text-xs text-slate-600 dark:text-slate-300">
                  {stories[i].headline}
                </span>
              )}
            </Link>
          );
        })}
      </div>
    );
  }
  const n = events.length;
  return (
    <div className="-my-4 grid sm:grid-cols-2 sm:gap-x-7" data-testid="share-topic-stories">
      {events.map((ev, i) => {
        // A rule under every story but the last of its column.
        const rule = cn(
          "border-b border-slate-100 dark:border-slate-800/60",
          i === n - 1 && "border-b-0",
          i >= n - (n % 2 === 0 ? 2 : 1) && "sm:border-b-0",
        );
        return isStoryKind(ev) ? (
          <StoryRow key={ev.id} ev={ev} story={stories[i]} href={hrefOf(ev)} className={rule} />
        ) : (
          <div key={ev.id} className={cn("py-4", rule)}>
            {fallback(ev)}
          </div>
        );
      })}
    </div>
  );
}
