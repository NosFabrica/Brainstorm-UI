/** A podcast as the Podcasts list describes one: the community concept's field names. */
import type { ConceptDefinition } from "@/lib/conceptResolution";
import { fieldCell, httpUrl } from "@/lib/dlistFields";

export const PODCAST_FIELDS = {
  title: "title",
  feed: "feed-url",
  author: "author",
  description: "description",
  language: "language",
  category: "category",
  website: "website",
  image: "image",
} as const;

export interface Podcast {
  title: string;
  feed: string;
  author: string | null;
  description: string | null;
  language: string | null;
  category: string | null;
  website: string | null;
  image: string | null;
}

/** The show the item names, read through the definition; null when it gives no name or no feed. */
export function podcastOf(item: { tags: string[][] }, definition: ConceptDefinition): Podcast | null {
  const read = (name: string) => {
    const decl = definition.fields.find((f) => f.name === name);
    return decl ? fieldCell(item, decl).value?.trim() || null : null;
  };
  const [title, feed] = [read(PODCAST_FIELDS.title), httpUrl(read(PODCAST_FIELDS.feed))];
  if (!title || !feed) return null;
  return {
    title,
    feed,
    author: read(PODCAST_FIELDS.author),
    description: read(PODCAST_FIELDS.description),
    language: read(PODCAST_FIELDS.language),
    category: read(PODCAST_FIELDS.category),
    website: httpUrl(read(PODCAST_FIELDS.website)),
    image: httpUrl(read(PODCAST_FIELDS.image)),
  };
}
