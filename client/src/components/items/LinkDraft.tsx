/**
 * A link before it is listed, as the card the assistant hands over in its conversation (ADR 0007,
 * tier three): the page as a front page shows a story, small. Where it's from, its headline, what
 * it says it is, its lead picture; who wrote it and when, where that was said.
 *
 * Only what the item itself says. What it asks of anyone else: the picture, through our own image
 * origin. The site is contacted only when its link is pressed.
 */
import { useState } from "react";
import { ExternalLink, Globe } from "lucide-react";
import type { NostrEvent } from "nostr-tools";
import { EmojiText } from "@/components/ui/custom-emoji";
import { urlItemOf } from "@/components/items/urlItem";
import { useSettled } from "@/hooks/useSettled";
import type { ResolvedConcept } from "@/lib/conceptResolution";
import { proxiedSrc } from "@/lib/imageProxy";

const PAYWALL = { yes: "Behind a paywall", partial: "Some of it behind a paywall", no: null } as const;

export default function LinkDraft({ event, resolved }: { event: NostrEvent; resolved: ResolvedConcept }) {
  const page = urlItemOf(event, resolved.governing);
  // Asked for once its address has stopped changing: typed by hand, each letter is another address.
  const image = useSettled(page?.image ?? null);
  const [broken, setBroken] = useState<string | null>(null);
  if (!page) return null;

  const when = page.publishedAt
    ? new Date(page.publishedAt * 1000).toLocaleDateString(undefined, {
        day: "numeric",
        month: "short",
        year: "numeric",
        timeZone: "UTC",
      })
    : null;
  const facts = [
    page.author && `By ${page.author}`,
    when,
    page.format?.toUpperCase(),
    page.language,
    page.paywall && PAYWALL[page.paywall],
  ].filter(Boolean);

  return (
    <div className="space-y-3" data-testid="link-draft">
      {image && broken !== image && (
        <img
          src={proxiedSrc(image, "media_640")}
          referrerPolicy="no-referrer"
          alt=""
          onError={() => setBroken(image)}
          className="aspect-[1.91/1] w-full rounded-lg bg-slate-100 object-cover ring-1 ring-black/5 dark:bg-slate-800 dark:ring-white/10"
          data-testid="link-draft-image"
        />
      )}
      <div className="space-y-1">
        <p
          className="flex items-center gap-1.5 text-xs font-semibold text-slate-500 dark:text-slate-400"
          data-testid="link-draft-site"
        >
          <Globe className="h-3.5 w-3.5 shrink-0" aria-hidden />
          <span className="truncate">{page.site}</span>
        </p>
        <h3
          className="break-words text-lg font-bold leading-tight tracking-tight text-slate-900 dark:text-slate-100"
          style={{ fontFamily: "var(--font-display)" }}
          data-testid="link-draft-title"
        >
          <EmojiText text={page.title} tags={event} />
        </h3>
        {page.description && (
          <p className="line-clamp-4 break-words text-sm text-slate-600 dark:text-slate-300">{page.description}</p>
        )}
        {facts.length > 0 && (
          <p className="text-xs text-slate-500 dark:text-slate-400" data-testid="link-draft-facts">
            {facts.join(" · ")}
          </p>
        )}
      </div>
      <a
        href={page.url}
        target="_blank"
        rel="noopener noreferrer nofollow"
        className="flex max-w-full items-center gap-1 text-xs text-brand-link hover:underline"
        data-testid="link-draft-open"
      >
        <span className="truncate">{page.url.replace(/^https?:\/\/(?:www\.)?/i, "")}</span>
        <ExternalLink className="h-3 w-3 shrink-0 opacity-60" aria-hidden />
      </a>
    </div>
  );
}
