/**
 * A link on its own page (ADR 0007, tier three), drawn as the announcement of
 * the page it names: the picture across the top, the publication over the
 * headline, who wrote it and when, what it says, and one button to go and
 * read it. Then who you trust that stands behind it, and more from the list.
 *
 * Everything is the item's (components/items/urlItem): a submission carries
 * the page's own title, summary and picture as the person who sent it in
 * found them, so nothing is asked of the site and the page reads the same
 * for every reader. The picture comes through the image proxy. Readers see
 * the story; the concept kicker and the field fold are the admin's.
 *
 * Two things are the network's and not the publisher's: who shared it, said
 * with the story, and whether it is news. A link the network tagged News
 * wears that over the headline with the areas the taggings say it affects,
 * named by city (lib/nearCity), never as the map cells they are written in,
 * and drawn on a small map further down.
 */
import { useMemo, useState } from "react";
import { Link } from "wouter";
import { Archive, ArrowUpRight, Lock, MapPin } from "lucide-react";
import { DListItemNeighbours } from "@/components/dictionary/DListItemNeighbours";
import { Favicon } from "@/components/share/LinkPreview";
import { AdminDefinition, ConceptLink, type FieldCells, type ItemEvent } from "@/components/share/DListItemParts";
import { AreasMap } from "@/components/items/AreasMap";
import { newsOf, URL_FIELDS, urlItemOf, type Paywall } from "@/components/items/urlItem";
import { useNetworkView, WhoStandsBehindIt } from "@/components/items/WhoStandsBehindIt";
import { useActiveAccountDisplay } from "@/hooks/useActiveAccountDisplay";
import type { ReadyItemView } from "@/hooks/useItemView";
import { useProfileMap } from "@/hooks/useProfileMap";
import { useEventTags } from "@/hooks/useTags";
import { Chip } from "@/components/ui/chip";
import { languageName } from "@/lib/books";
import { fieldCell, undeclaredFields } from "@/lib/dlistFields";
import { proxiedSrc } from "@/lib/imageProxy";
import { areasSaid } from "@/lib/nearCity";
import { getDisplayLabel } from "@/lib/profileSearch";
import { relativeTime } from "@/lib/relativeTime";
import { npubFromPubkey } from "@/lib/shareId";
import { tagAddressOf } from "@/lib/tagTarget";

export function UrlView({ event, view }: { event: ItemEvent; view: ReadyItemView }) {
  const { resolved: r, shown, links, usedFields } = view;
  const page = useMemo(() => urlItemOf(event, r.governing)!, [event, r.governing]);
  // The headline and picture as the item reads everywhere (urlPresentation): a copy's own names for them count.
  const title = shown.title ?? page.title;
  const image = shown.image ?? page.image;
  // A change worth saying: later than the day it was published, or the only date there is.
  const changed = page.updatedAt && (!page.publishedAt || page.updatedAt > page.publishedAt) ? page.updatedAt : null;
  const language = foreignLanguage(page.language);
  const format = page.format && !WEB_PAGE.includes(page.format) ? page.format.toUpperCase() : null;
  // The definition's other links: its own link is this page's address, already the read button.
  const elsewhere = links.filter((l) => l.href !== page.url && l.href !== page.archiveUrl);
  const network = useNetworkView(event);
  // What the network tagged it, read as the page's own tag chips read it (one request between them):
  // News, and the areas its taggings say the news affects.
  const news = newsOf(useEventTags(event.id, tagAddressOf(event)).data?.tags);
  const where = news ? areasSaid(news.areas) : null;
  const isAdmin = useActiveAccountDisplay()?.isAdmin === true;

  // The admin's fold: declared fields the page doesn't show, and tags outside the definition.
  const used = new Set<string>([...usedFields, ...Object.values(URL_FIELDS)]);
  const unshown: FieldCells = r.governing.fields
    .map((field) => ({ field, cell: fieldCell(event, field) }))
    .filter((c) => !used.has(c.field.name) && c.cell.value != null);
  const extras = undeclaredFields(event, r.governing.fields);

  return (
    <div className="space-y-6" data-testid="dlist-item-hero" data-definition="read" data-view="url">
      {isAdmin && (
        <p className="text-[11px] font-bold uppercase tracking-[0.15em] text-brand-primary" data-testid="url-concept">
          <ConceptLink event={event} list={r.governing.plural}>
            {r.governing.singular}
          </ConceptLink>
        </p>
      )}

      <article data-testid="url-story">
        {image && <Picture src={image} />}
        {news && (
          <p className="mb-2.5 flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <Chip tone="brand" data-testid="url-news">
              News
            </Chip>
            {where && (
              <span
                className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 dark:text-slate-300"
                data-testid="url-areas"
              >
                <MapPin className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                {where}
              </span>
            )}
          </p>
        )}
        <p
          className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.15em] text-slate-500 dark:text-slate-400"
          data-testid="url-site"
        >
          <Favicon host={page.host} className="h-4 w-4 rounded-sm" />
          {page.site}
          {/* The name is the sharer's word for the publication; the host is where the button really goes. */}
          {page.site !== page.host && (
            <span className="font-medium normal-case tracking-normal text-slate-400" data-testid="url-host">
              {page.host}
            </span>
          )}
        </p>
        <h1
          className="mt-2 break-words text-2xl font-bold leading-tight tracking-tight text-slate-900 dark:text-slate-100 sm:text-3xl"
          style={{ fontFamily: "var(--font-display)" }}
          data-testid="url-title"
        >
          {title}
        </h1>
        {(page.author || page.publishedAt || changed || language || format) && (
          <p
            className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-slate-500 dark:text-slate-400"
            data-testid="url-byline"
          >
            {page.author && (
              <span>
                By <span className="font-semibold text-slate-800 dark:text-slate-200">{page.author}</span>
              </span>
            )}
            {page.publishedAt && <Moment at={page.publishedAt} testid="url-published" />}
            {changed && <Moment at={changed} lead="Updated " testid="url-updated" />}
            {language && <span data-testid="url-language">In {language}</span>}
            {format && (
              <span
                className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold tracking-wide text-slate-600 dark:bg-slate-800 dark:text-slate-300"
                data-testid="url-format"
              >
                {format}
              </span>
            )}
          </p>
        )}
        {page.description && (
          <p
            className="mt-3 whitespace-pre-wrap break-words text-[17px] leading-relaxed text-slate-700 dark:text-slate-300"
            data-testid="url-summary"
          >
            {page.description}
          </p>
        )}
        <SharedBy pubkey={event.pubkey} at={event.created_at} />
      </article>

      {/* One thing to do: go and read it. The address is the item's own, a field the definition declares. */}
      <div className="space-y-2">
        <div className="flex flex-wrap gap-2" data-testid="url-actions">
          <a href={page.url} target="_blank" rel="noopener noreferrer nofollow" className={pill(true)}>
            Read on {page.site}
            <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
          </a>
          {page.archiveUrl && (
            <a href={page.archiveUrl} target="_blank" rel="noopener noreferrer nofollow" className={pill(false)}>
              <Archive className="h-4 w-4" aria-hidden="true" />
              Archived copy
            </a>
          )}
          {/* Whatever else the definition's templates build for this item. */}
          {elsewhere.map((l) => (
            <a key={l.href} href={l.href} target="_blank" rel="noopener noreferrer nofollow" className={pill(false)}>
              <Favicon host={l.host} className="h-4 w-4 rounded-sm" />
              {l.label}
            </a>
          ))}
        </div>
        {page.paywall && PAYWALL_SAYS[page.paywall] && (
          <p className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400" data-testid="url-paywall">
            <Lock className="h-3.5 w-3.5" aria-hidden="true" />
            {PAYWALL_SAYS[page.paywall]}
          </p>
        )}
      </div>

      {news && news.areas.length > 0 && (
        <section className="space-y-2" data-testid="url-where">
          <p className="text-[11px] font-bold uppercase tracking-[0.15em] text-slate-400 dark:text-slate-500">
            Where it affects
          </p>
          <AreasMap cells={news.areas} label={where ? `Map of the areas: ${where}` : "Map of the areas this affects"} />
        </section>
      )}

      <WhoStandsBehindIt network={network} noun="link" idPrefix="url" />

      <DListItemNeighbours event={event} resolved={r} />

      <AdminDefinition event={event} resolved={r} cells={unshown} extras={extras} />
    </div>
  );
}

/**
 * Who brought the page here, and when: the story above is the publisher's,
 * this is the one fact that is the network's, so it sits with the story
 * instead of at the foot of the page.
 */
function SharedBy({ pubkey, at }: { pubkey: string; at: number }) {
  const sharers = useMemo(() => [pubkey], [pubkey]);
  const known = useProfileMap(sharers).get(pubkey);
  let npub = known?.npub ?? "";
  try {
    npub ||= npubFromPubkey(pubkey);
  } catch {
    /* unlinkable */
  }
  const name = getDisplayLabel(known ?? { pubkey, npub });
  return (
    <p className="mt-3 text-sm text-slate-500 dark:text-slate-400" data-testid="url-shared-by">
      Shared by{" "}
      {npub ? (
        <Link href={`/p/${npub}`} className="font-semibold text-slate-800 hover:text-brand-primary dark:text-slate-200">
          {name}
        </Link>
      ) : (
        <span className="font-semibold text-slate-800 dark:text-slate-200">{name}</span>
      )}
      {isMoment(at) && (
        <>
          {" · "}
          <Moment at={at} testid="url-shared-at" />
        </>
      )}
    </p>
  );
}

/** What a paywall means to someone about to click; an open page needs no line. */
const PAYWALL_SAYS: Record<Paywall, string | null> = {
  yes: "Subscribers only",
  partial: "Limited free access",
  no: null,
};

/** Formats that are the web page a reader expects, so not worth a word. */
const WEB_PAGE = ["html", "htm", "xhtml"];

/** The language's name when it isn't the one this reader's browser speaks; null when it is, or can't be named. */
function foreignLanguage(code: string | null): string | null {
  if (!code) return null;
  const primary = (tag: string) => tag.trim().toLowerCase().split("-")[0];
  const readers = typeof navigator === "undefined" ? "" : navigator.language;
  if (primary(code) === primary(readers)) return null;
  return languageName(code) ?? languageName(primary(code));
}

const WEEK = 7 * 24 * 60 * 60;

/** Whether unix seconds name a day a calendar holds: an event's own date is whatever its author wrote. */
const isMoment = (at: number) => Number.isFinite(new Date(at * 1000).getTime());

/** A moment as a reader says it: how long ago within the week, the date after that; nothing for one that isn't a date. */
function Moment({ at, lead = "", testid }: { at: number; lead?: string; testid: string }) {
  if (!isMoment(at)) return null;
  const date = new Date(at * 1000);
  const age = Date.now() / 1000 - at;
  const said =
    age >= 0 && age < WEEK
      ? relativeTime(at)
      : date.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
  return (
    <time dateTime={date.toISOString()} title={date.toLocaleString()} data-testid={testid}>
      {lead}
      {said}
    </time>
  );
}

/** A pill button: the thing to do in brand colour, the rest outlined. */
const pill = (primary: boolean) =>
  `inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold transition-colors ${
    primary
      ? "bg-brand-primary text-white hover:bg-brand-primary/90"
      : "border border-slate-200 bg-white text-slate-800 hover:border-brand-primary/40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
  }`;

/** The page's own picture, wide as a front page runs one; gone if it won't load. */
function Picture({ src }: { src: string }) {
  const [broken, setBroken] = useState(false);
  if (broken) return null;
  return (
    <img
      src={proxiedSrc(src, "media_1280")}
      referrerPolicy="no-referrer"
      alt=""
      onError={() => setBroken(true)}
      className="-mx-4 -mt-4 mb-5 block aspect-[1200/630] w-[calc(100%+2rem)] max-w-none rounded-t-2xl bg-slate-100 object-cover dark:bg-slate-800 sm:-mx-5 sm:-mt-5 sm:w-[calc(100%+2.5rem)]"
      data-testid="url-image"
    />
  );
}
