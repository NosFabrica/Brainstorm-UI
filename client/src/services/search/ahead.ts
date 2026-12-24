/**
 * A tab's search, started while the pointer is still on its button (components/search/SearchResults)
 * and handed over whole when the tab opens: what it found, what is still coming, and its next pages.
 *
 * One at a time, on the side socket so it is never in front of the page's own, and dropped when the
 * pointer leaves, another tab is pointed at, the tab opens on something else, or nobody has
 * opened it in KEPT_MS.
 */
import { searchStream, type SearchHandle, type SearchParams, type SearchSnapshot } from "@/services/search";

/** A press that became a scroll, or a mouse left resting: the search isn't held open for it. */
export const KEPT_MS = 10_000;

interface Ahead {
  key: string;
  timer?: ReturnType<typeof setTimeout>;
  handle: SearchHandle;
  latest: SearchSnapshot | null;
  listener: ((snapshot: SearchSnapshot) => void) | null;
}

let ahead: Ahead | null = null;

/** Start `key`'s search; the one already started for it goes on. */
export function startAhead(key: string, query: string, params: SearchParams): void {
  if (ahead?.key === key) return;
  dropAhead();
  const mine: Ahead = { key, handle: (() => {}) as SearchHandle, latest: null, listener: null };
  ahead = mine;
  mine.timer = setTimeout(dropAhead, KEPT_MS);
  mine.handle = searchStream(query, { ...params, beside: true }, (snapshot) => {
    mine.latest = snapshot;
    mine.listener?.(snapshot);
  });
}

/** The search started for `key`, its snapshots going to `onSnapshot` from now on; null when there is none, or it failed. */
export function takeAhead(key: string, onSnapshot: (snapshot: SearchSnapshot) => void): SearchHandle | null {
  const mine = ahead;
  if (mine?.key !== key || mine.latest?.error) {
    dropAhead();
    return null;
  }
  ahead = null;
  clearTimeout(mine.timer);
  mine.listener = onSnapshot;
  // One that has found nothing yet leaves the page what it is showing.
  if (mine.latest?.eose || mine.latest?.hits.length) onSnapshot(mine.latest);
  return mine.handle;
}

/** Let the started search go. */
export function dropAhead(): void {
  clearTimeout(ahead?.timer);
  ahead?.handle();
  ahead = null;
}
