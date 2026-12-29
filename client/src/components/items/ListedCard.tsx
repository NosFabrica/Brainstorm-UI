/**
 * A thing before it is listed, as the card the assistant hands over in its conversation (ADR 0007,
 * tier three), for the lists whose things are each a picture, a name and a few facts: a podcast, a
 * news outlet, a feed.
 *
 * Only what the item itself says. What it asks of anyone else: the picture, through our own image
 * origin. A site is contacted only when its link is pressed.
 */
import { useState } from "react";
import { ExternalLink, type LucideIcon } from "lucide-react";
import type { NostrEvent } from "nostr-tools";
import { EmojiText } from "@/components/ui/custom-emoji";
import { useSettled } from "@/hooks/useSettled";
import { cn } from "@/lib/utils";
import { proxiedSrc } from "@/lib/imageProxy";

export const siteOf = (url: string) => new URL(url).hostname.replace(/^www\./i, "");

export function ListedCard({
  event,
  as,
  Icon,
  image,
  alt,
  logo,
  title,
  by,
  facts,
  about,
  also,
  links,
}: {
  event: NostrEvent;
  /** What its parts are found by in a test: "podcast-draft". */
  as: string;
  /** Stands in for a picture there isn't. */
  Icon: LucideIcon;
  image: string | null;
  alt: string;
  /** A logo is shown whole, on white: one drawn for paper is lost on a dark card. */
  logo?: boolean;
  title: string;
  by?: string | null;
  facts: (string | null)[];
  about: string | null;
  also?: string | null;
  links: { to: string; says: string; Icon?: LucideIcon }[];
}) {
  // Asked for once its address has stopped changing: typed by hand, each letter is another address.
  const picture = useSettled(image);
  const [broken, setBroken] = useState<string | null>(null);
  const known = facts.filter(Boolean).join(" · ");

  return (
    <div className="space-y-3" data-testid={as}>
      <div className="flex items-start gap-4">
        {picture && broken !== picture ? (
          <img
            src={proxiedSrc(picture, "media_320")}
            referrerPolicy="no-referrer"
            alt={alt}
            onError={() => setBroken(picture)}
            className={cn(
              "h-20 w-20 shrink-0 rounded-xl shadow-md ring-1 ring-black/10 dark:ring-white/10",
              logo ? "bg-white object-contain p-2" : "object-cover",
            )}
            data-testid={`${as}-cover`}
          />
        ) : (
          <div
            className="flex h-20 w-20 shrink-0 items-center justify-center rounded-xl bg-slate-200 text-slate-400 ring-1 ring-black/10 dark:bg-slate-800 dark:text-slate-500"
            data-testid={`${as}-cover-missing`}
          >
            <Icon className="h-8 w-8" aria-hidden />
          </div>
        )}
        <div className="min-w-0 flex-1 space-y-1">
          <h3
            className="break-words text-lg font-bold leading-tight tracking-tight text-slate-900 dark:text-slate-100"
            style={{ fontFamily: "var(--font-display)" }}
            data-testid={`${as}-title`}
          >
            <EmojiText text={title} tags={event} />
          </h3>
          {by && (
            <p className="text-sm font-semibold text-slate-800 dark:text-slate-200" data-testid={`${as}-author`}>
              {by}
            </p>
          )}
          {known && (
            <p className="text-xs text-slate-500 dark:text-slate-400" data-testid={`${as}-facts`}>
              {known}
            </p>
          )}
        </div>
      </div>
      {about && <p className="line-clamp-4 break-words text-sm text-slate-600 dark:text-slate-300">{about}</p>}
      {also && <p className="break-words text-xs text-slate-500 dark:text-slate-400">{also}</p>}
      {links.length > 0 && (
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
          {links.map(({ to, says, Icon: Mark }) => (
            <a
              key={to}
              href={to}
              target="_blank"
              rel="noopener noreferrer nofollow"
              className="inline-flex min-w-0 items-center gap-1 text-brand-link hover:underline"
            >
              {Mark && <Mark className="h-3 w-3 shrink-0" aria-hidden />}
              <span className="truncate">{says}</span>
              <ExternalLink className="h-3 w-3 shrink-0 opacity-60" aria-hidden />
            </a>
          ))}
        </p>
      )}
    </div>
  );
}
