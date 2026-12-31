/** A news feed as the News Feeds list describes one: the community concept's field names. */
import { fieldReader } from "@/components/items/listedFields";
import type { ConceptDefinition } from "@/lib/conceptResolution";
import { httpUrl } from "@/lib/dlistFields";

export const FEED_FIELDS = {
  title: "title",
  feed: "feed-url",
  outlet: "outlet",
  site: "site-name",
  description: "description",
  language: "language",
  section: "section",
  country: "country",
  website: "website",
  image: "image",
} as const;

export interface NewsFeed {
  title: string;
  feed: string;
  /** Whose feed it is, by name. */
  outlet: string | null;
  description: string | null;
  language: string | null;
  section: string | null;
  country: string | null;
  website: string | null;
  image: string | null;
}

/** The feed the item names, read through the definition; null when it gives no title or no address. */
export function newsFeedOf(item: { tags: string[][] }, definition: ConceptDefinition): NewsFeed | null {
  const read = fieldReader(item, definition);
  const [title, feed] = [read(FEED_FIELDS.title), httpUrl(read(FEED_FIELDS.feed))];
  if (!title || !feed) return null;
  return {
    title,
    feed,
    outlet: read(FEED_FIELDS.site),
    description: read(FEED_FIELDS.description),
    language: read(FEED_FIELDS.language),
    section: read(FEED_FIELDS.section),
    country: read(FEED_FIELDS.country),
    website: httpUrl(read(FEED_FIELDS.website)),
    image: httpUrl(read(FEED_FIELDS.image)),
  };
}
