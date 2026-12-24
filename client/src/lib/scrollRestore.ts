/**
 * Where each page was scrolled to, by history entry: Back and Forward return
 * there, and a new navigation starts at the top. The browser's own restoration
 * is off (main.tsx): it runs before a page that fetches its rows is tall
 * enough, so this waits for the height, briefly, and lets go the moment the
 * reader scrolls for themselves.
 *
 * Kept in memory, so a reload starts at the top as before. Read as history
 * moves, before the next page is drawn: afterwards the old page's height, and
 * so its offset, is gone.
 */
import { entryId, hasEntryId, restampEntry } from "@/lib/historyState";

/** Entries remembered; the oldest go first. */
const MAX_ENTRIES = 100;
/** How long a page may take to grow back to where it was. */
const GIVE_UP_MS = 1000;
/** What the reader does to scroll for themselves. */
const TAKES_OVER = ["wheel", "touchstart", "pointerdown", "keydown"] as const;

const offsets = new Map<string, number>();
let here: { id: string; path: string } | null = null;
let cameBack = false;
/** Where the page is being put back to, and for how long that is tried; null once it is there. */
let pending: { target: number; until: number } | null = null;

/** The scroller is the window, or `documentElement` or `body` in an iOS standalone app: whichever moved. */
const scrolledTo = () =>
  Math.max(window.scrollY || 0, document.documentElement?.scrollTop || 0, document.body?.scrollTop || 0);

function scrollTo(top: number): void {
  try {
    window.scrollTo({ top, left: 0, behavior: "instant" as ScrollBehavior });
  } catch {
    window.scrollTo(0, top);
  }
  if (document.documentElement) document.documentElement.scrollTop = top;
  // Only where it is the scroller: beside a window that scrolled, setting it too would move the page twice.
  if (document.body && (top === 0 || scrolledTo() === 0)) document.body.scrollTop = top;
}

const furthest = () =>
  Math.max(document.documentElement?.scrollHeight || 0, document.body?.scrollHeight || 0) - window.innerHeight;

function leave(): void {
  if (!here) return;
  offsets.delete(here.id);
  const at = scrolledTo();
  // Left at its top before it had grown back: that is no place the reader chose. Not told by whether
  // they took over, since the tap or key that leaves is one of those too.
  offsets.set(here.id, at === 0 && pending && Date.now() < pending.until ? pending.target : at);
  pending = null;
  if (offsets.size > MAX_ENTRIES) offsets.delete(offsets.keys().next().value!);
}

const arrive = () => (here = { id: entryId(), path: window.location.pathname });

/** Follows history from here on (wouter announces pushState and replaceState as events). Returns a stop. */
export function trackScroll(): () => void {
  arrive();
  const moved = (back: boolean) => () => {
    leave();
    cameBack = back;
    arrive();
  };
  const onPush = moved(false);
  const onPop = moved(true);
  const onReplace = () => {
    if (!here || hasEntryId()) return;
    // The same page rewriting its address wiped the stamp; a redirect is another page, new.
    if (window.location.pathname === here.path) return restampEntry(here.id);
    cameBack = false;
    arrive();
  };
  window.addEventListener("pushState", onPush);
  window.addEventListener("popstate", onPop);
  window.addEventListener("replaceState", onReplace);
  return () => {
    window.removeEventListener("pushState", onPush);
    window.removeEventListener("popstate", onPop);
    window.removeEventListener("replaceState", onReplace);
    here = null;
  };
}

/** The search results put themselves back, with what they remember of a search (SearchResults). */
const placesItself = () => window.location.pathname === "/" && window.location.search !== "";

/** Puts a page just opened where it belongs: where it was left, or its top. Returns a stop. */
export function placeScroll(): () => void {
  const target = cameBack && here && !placesItself() ? (offsets.get(here.id) ?? 0) : 0;
  scrollTo(0);
  // Again after paint, so late-arriving content can't bring the old page's offset back.
  if (target <= 0) {
    const raf = requestAnimationFrame(() => scrollTo(0));
    return () => cancelAnimationFrame(raf);
  }

  const until = Date.now() + GIVE_UP_MS;
  let raf = 0;
  pending = { target, until };
  const stop = () => {
    cancelAnimationFrame(raf);
    for (const type of TAKES_OVER) window.removeEventListener(type, stop, true);
  };
  const tryIt = () => {
    const room = furthest();
    // Out of time, a page all but as tall as it was is near enough; a short one stays at its top.
    if (room >= target || (Date.now() >= until && room >= target - window.innerHeight)) {
      scrollTo(Math.min(target, room));
      pending = null;
      return stop();
    }
    if (Date.now() >= until) return stop();
    raf = requestAnimationFrame(tryIt);
  };
  for (const type of TAKES_OVER) window.addEventListener(type, stop, { capture: true, passive: true });
  // At once where the page is already there, before it is painted at its top.
  tryIt();
  return stop;
}

/** Test seam. */
export function __resetScrollRestore(): void {
  offsets.clear();
  here = null;
  cameBack = false;
  pending = null;
}
