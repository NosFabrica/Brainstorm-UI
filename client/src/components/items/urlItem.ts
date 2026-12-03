/**
 * A URL item as tier three reads it (ADR 0007), apart from its page: a thing
 * on the open web that someone submitted (an article, a document, a video)
 * with the page's own facts as that person found them. Light on purpose,
 * since the app's root reaches it through TierThreeProvider; the page itself
 * (UrlView) loads when an item's page draws it.
 *
 * Every field is read through the governing definition (`fieldCell` on a
 * declared field): a copy that drops or renames one leaves that fact out, and
 * one that drops the address leaves the item to tier two.
 */
import { NEWS_TAG } from "@/config/dictionary";
import type { ConceptDefinition } from "@/lib/conceptResolution";
import { fieldCell, httpUrl } from "@/lib/dlistFields";
import type { ItemPresentation } from "@/lib/itemPresentation";

/** The community concept's field names: what being keyed by that concept means. */
export const URL_FIELDS = {
  url: "url",
  title: "title",
  description: "description",
  site: "site-name",
  image: "image",
  publishedAt: "published-at",
  updatedAt: "updated-at",
  author: "author",
  format: "format",
  paywall: "paywall",
  language: "language",
  archiveUrl: "archive-url",
  /** The address again, as NIP-73 external content: for relays, never drawn. */
  external: "i",
} as const;

export type Paywall = "yes" | "no" | "partial";

export interface UrlItem {
  /** The page's address, http(s). */
  url: string;
  /** Its host without a leading `www.`: what a reader calls the site when it names none. */
  host: string;
  title: string;
  description: string | null;
  /** The publication's name, or the host when the item gives none. */
  site: string;
  image: string | null;
  /** Unix seconds. */
  publishedAt: number | null;
  updatedAt: number | null;
  author: string | null;
  format: string | null;
  paywall: Paywall | null;
  /** BCP 47, as the item wrote it. */
  language: string | null;
  archiveUrl: string | null;
}

const PAYWALLS: readonly Paywall[] = ["yes", "no", "partial"];

/** An ISO 8601 moment as unix seconds; null for anything a date can't be read from. */
function momentOf(written: string | null): number | null {
  if (!written) return null;
  const ms = Date.parse(written);
  return Number.isFinite(ms) ? Math.floor(ms / 1000) : null;
}

/**
 * The page the item names, read through the definition: null when the
 * definition doesn't declare the address field or the item's isn't an
 * http(s) address.
 */
/** What the item says in a field the definition declares; null when it declares none of that name. */
function readField(item: { tags: string[][] }, definition: ConceptDefinition, name: string): string | null {
  const decl = definition.fields.find((f) => f.name === name);
  return decl ? fieldCell(item, decl).value?.trim() || null : null;
}

export function urlItemOf(item: { tags: string[][] }, definition: ConceptDefinition): UrlItem | null {
  const read = (name: string) => readField(item, definition, name);
  const url = httpUrl(read(URL_FIELDS.url));
  if (!url) return null;
  const host = new URL(url).hostname.replace(/^www\./i, "");
  const paywall = read(URL_FIELDS.paywall)?.toLowerCase() as Paywall | undefined;
  return {
    url,
    host,
    title: read(URL_FIELDS.title) ?? host,
    description: read(URL_FIELDS.description),
    site: read(URL_FIELDS.site) ?? host,
    image: httpUrl(read(URL_FIELDS.image)),
    publishedAt: momentOf(read(URL_FIELDS.publishedAt)),
    updatedAt: momentOf(read(URL_FIELDS.updatedAt)),
    author: read(URL_FIELDS.author),
    format: read(URL_FIELDS.format)?.toLowerCase() ?? null,
    paywall: paywall && PAYWALLS.includes(paywall) ? paywall : null,
    language: read(URL_FIELDS.language),
    archiveUrl: httpUrl(read(URL_FIELDS.archiveUrl)),
  };
}

/**
 * How a link reads wherever it is one among many (ADR 0007): its headline,
 * then where it's from ahead of what it says, as a front page credits a
 * story, and its lead picture cut wide. All from the item; nothing is asked
 * of the site. A copy of the list that names the headline or the picture
 * otherwise keeps what its own display hints found (`shown`), field and all.
 */
export function urlPresentation(
  item: { tags: string[][] },
  definition: ConceptDefinition,
  shown: ItemPresentation,
): ItemPresentation {
  const page = urlItemOf(item, definition);
  if (!page) return shown;
  const title = readField(item, definition, URL_FIELDS.title);
  const image = page.image ?? shown.image;
  return {
    ...shown,
    title: title ?? shown.title ?? page.host,
    titleField: title ? URL_FIELDS.title : shown.titleField,
    summary: [page.site, page.description].filter(Boolean).join(" · "),
    summaryField: URL_FIELDS.description,
    image,
    imageField: page.image ? URL_FIELDS.image : shown.imageField,
    imageShape: image ? "wide" : shown.imageShape,
  };
}

/**
 * Whether the network calls the item news, and the areas its taggings say the
 * news affects, as geohashes: from the item's tags as its page reads them
 * (hooks/useTags). Only a tag the network carries; null when it isn't one.
 */
export function newsOf(
  tags: readonly { authorPubkey: string; slug: string; counted: boolean; areas?: string[] }[] | undefined,
): { areas: string[] } | null {
  const news = NEWS_TAG;
  if (!news) return null;
  const tag = tags?.find((t) => t.counted && t.authorPubkey === news.authorPubkey && t.slug === news.slug);
  return tag ? { areas: tag.areas ?? [] } : null;
}
