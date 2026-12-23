/**
 * A podcast before it is listed, as the card the assistant hands over in its conversation (ADR
 * 0007, tier three): the shape a reader knows from a podcast app. Its cover, its name and whose it
 * is, what it is about, and its feed, which is what says which show it is.
 *
 * Only what the item itself says. What it asks of anyone else: the cover, through our own image
 * origin. The feed's host is contacted only when its link is pressed.
 */
import { useState } from "react";
import { ExternalLink, Podcast as PodcastIcon, Rss } from "lucide-react";
import type { NostrEvent } from "nostr-tools";
import { EmojiText } from "@/components/ui/custom-emoji";
import { podcastOf } from "@/components/items/podcast";
import { useSettled } from "@/hooks/useSettled";
import type { ResolvedConcept } from "@/lib/conceptResolution";
import { proxiedSrc } from "@/lib/imageProxy";

const hostOf = (url: string) => new URL(url).hostname.replace(/^www\./i, "");

export default function PodcastDraft({ event, resolved }: { event: NostrEvent; resolved: ResolvedConcept }) {
  const show = podcastOf(event, resolved.governing);
  // Asked for once its address has stopped changing: typed by hand, each letter is another address.
  const cover = useSettled(show?.image ?? null);
  const [broken, setBroken] = useState<string | null>(null);
  if (!show) return null;
  const facts = [show.category, show.language].filter(Boolean).join(" · ");
  const link = "inline-flex min-w-0 items-center gap-1 text-brand-link hover:underline";

  return (
    <div className="space-y-3" data-testid="podcast-draft">
      <div className="flex items-start gap-4">
        {cover && broken !== cover ? (
          <img
            src={proxiedSrc(cover, "media_320")}
            referrerPolicy="no-referrer"
            alt={`Cover of ${show.title}`}
            onError={() => setBroken(cover)}
            className="h-20 w-20 shrink-0 rounded-xl object-cover shadow-md ring-1 ring-black/10 dark:ring-white/10"
          />
        ) : (
          <div
            className="flex h-20 w-20 shrink-0 items-center justify-center rounded-xl bg-slate-200 text-slate-400 ring-1 ring-black/10 dark:bg-slate-800 dark:text-slate-500"
            data-testid="podcast-draft-cover-missing"
          >
            <PodcastIcon className="h-8 w-8" aria-hidden />
          </div>
        )}
        <div className="min-w-0 flex-1 space-y-1">
          <h3
            className="break-words text-lg font-bold leading-tight tracking-tight text-slate-900 dark:text-slate-100"
            style={{ fontFamily: "var(--font-display)" }}
            data-testid="podcast-draft-title"
          >
            <EmojiText text={show.title} tags={event} />
          </h3>
          {show.author && (
            <p className="text-sm font-semibold text-slate-800 dark:text-slate-200" data-testid="podcast-draft-author">
              {show.author}
            </p>
          )}
          {facts && (
            <p className="text-xs text-slate-500 dark:text-slate-400" data-testid="podcast-draft-facts">
              {facts}
            </p>
          )}
        </div>
      </div>
      {show.description && (
        <p className="line-clamp-4 break-words text-sm text-slate-600 dark:text-slate-300">{show.description}</p>
      )}
      <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
        <a href={show.feed} target="_blank" rel="noopener noreferrer nofollow" className={link}>
          <Rss className="h-3 w-3 shrink-0" aria-hidden />
          <span className="truncate">Feed at {hostOf(show.feed)}</span>
          <ExternalLink className="h-3 w-3 shrink-0 opacity-60" aria-hidden />
        </a>
        {show.website && (
          <a href={show.website} target="_blank" rel="noopener noreferrer nofollow" className={link}>
            <span className="truncate">{hostOf(show.website)}</span>
            <ExternalLink className="h-3 w-3 shrink-0 opacity-60" aria-hidden />
          </a>
        )}
      </p>
    </div>
  );
}
