/**
 * Podcasts by name: Apple's public directory, which holds nearly every show with the address of
 * its feed, the one thing that says which show it is wherever it is played.
 *
 * Asked of our own origin (`GET /applepodcasts/search?term=…`, `/applepodcasts/lookup?id=…`),
 * which nginx proxies to itunes.apple.com and caches, never of Apple from the person's browser:
 * the link-preview rule (services/unfurl). In development Vite proxies the same path. Asked only
 * when someone adds a show.
 */
import { httpUrl } from "@/lib/dlistFields";
import { fetchUnfurl } from "@/services/unfurl";

export interface PodcastShow {
  /** Apple's id for the show: its page there. */
  id: string;
  title: string;
  author: string | null;
  feed: string;
  image: string | null;
  category: string | null;
}

const TIMEOUT_MS = 8000;
const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);

function showOf(row: Record<string, unknown>): PodcastShow | null {
  const [title, feed] = [str(row.collectionName), httpUrl(str(row.feedUrl))];
  if (!title || !feed || typeof row.collectionId !== "number") return null;
  return {
    id: String(row.collectionId),
    title,
    author: str(row.artistName),
    feed,
    image: httpUrl(str(row.artworkUrl600)),
    category: str(row.primaryGenreName),
  };
}

/** The shows an ask gave, or null: the directory didn't answer. */
async function ask(path: string): Promise<PodcastShow[] | null> {
  try {
    const res = await fetch(path, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!res.ok) return null;
    const { results } = (await res.json()) as { results?: unknown };
    return Array.isArray(results) ? results.flatMap((r) => showOf((r ?? {}) as Record<string, unknown>) ?? []) : null;
  } catch {
    return null;
  }
}

export const searchShows = (words: string) => ask(`/applepodcasts/search?term=${encodeURIComponent(words)}`);
export const showById = (id: string) => ask(`/applepodcasts/lookup?id=${encodeURIComponent(id)}`);

/** What a show says it is about, from its page in the directory: null when the page can't be read. */
export async function aboutShow(id: string): Promise<string | null> {
  const page = await fetchUnfurl(`https://podcasts.apple.com/podcast/id${id}`);
  const parts = page?.description?.split(" · ") ?? [];
  // The page puts the show's kind and how often it comes out first: "Documentary Podcast · Updated Weekly · …".
  while (parts.length && /\bPodcast$|^Updated |^Series$|^Completed?$/i.test(parts[0])) parts.shift();
  return parts.join(" · ").trim() || null;
}
