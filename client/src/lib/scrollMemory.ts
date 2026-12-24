/**
 * Where the reader was on each history entry, put back when they return to it.
 *
 * The browser's own restoration is off (`scrollRestoration = "manual"`, main.tsx): it runs
 * before a page's content has arrived, on a document still too short to scroll. This waits
 * until the page is tall enough, and gives up the moment the reader moves on their own.
 * lib/historyState says which entry is on screen and when one is returned to.
 */
const STORE_KEY = "bs:scroll";
const KEPT = 100;
/** How long a page may take to grow back to where the reader was. */
const WAIT_MS = 8_000;
const READER_MOVES = ["wheel", "touchmove", "keydown", "pointerdown"] as const;

const positions = new Map<string, number>();
let stop: (() => void) | null = null;

/** A remembered position is on its way back: the app's scroll to the top stands aside. */
export function isRestoringScroll(): boolean {
  return stop !== null;
}

/** The page being put back is left before it got there. */
export function cancelRestore(): void {
  stop?.();
}

/** Note where `entry` is scrolled to. While a position is being put back, the old one stands. */
export function rememberScroll(entry: string): void {
  if (stop) return;
  positions.delete(entry);
  positions.set(entry, Math.round(window.scrollY));
  while (positions.size > KEPT) positions.delete(positions.keys().next().value as string);
}

/** Put the reader back where they were on `entry`; nothing to do for one never scrolled. */
export function restoreScroll(entry: string): void {
  stop?.();
  const y = positions.get(entry);
  if (y === undefined) return;

  const root = document.documentElement;
  let frame = 0;
  let observer: ResizeObserver | undefined;
  const done = () => {
    cancelAnimationFrame(frame);
    clearTimeout(timer);
    observer?.disconnect();
    for (const type of READER_MOVES) window.removeEventListener(type, done, true);
    if (stop === done) stop = null;
  };
  const attempt = () => {
    if (root.scrollHeight - window.innerHeight < y - 1) return;
    window.scrollTo({ top: y, left: 0, behavior: "instant" });
    // Once more after the page's own effects of this frame have run.
    frame = requestAnimationFrame(() => {
      window.scrollTo({ top: y, left: 0, behavior: "instant" });
      done();
    });
  };
  const timer = setTimeout(done, WAIT_MS);
  stop = done;
  for (const type of READER_MOVES) window.addEventListener(type, done, { capture: true, passive: true });
  // The first try waits a frame: the page being returned to has rendered by then.
  frame = requestAnimationFrame(() => {
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(attempt);
      observer.observe(document.body);
    }
    attempt();
  });
}

/** Positions outlive the page: a reload, or Back from another site, finds them again. */
export function keepScrollPositions(): void {
  try {
    sessionStorage.setItem(STORE_KEY, JSON.stringify([...positions]));
  } catch {
    /* without storage, only the pages of this load are remembered */
  }
}

export function loadScrollPositions(): void {
  try {
    for (const [entry, y] of JSON.parse(sessionStorage.getItem(STORE_KEY) ?? "[]") as [string, number][])
      positions.set(entry, y);
  } catch {
    /* as above */
  }
}
