/**
 * One ledger for what occupies the bottom of the window — the phone tab bar,
 * the now-playing bar. Each part publishes its own height as
 * `--bs-chrome-<key>`; the total is `--bs-bottom-chrome`, and the page is
 * padded by it, so content is never hidden under the stack and every floating
 * bottom-anchored thing (back to top, the scoring pill) offsets by one number.
 * Framework-free; components register in an effect and unregister on cleanup.
 */
const parts = new Map<string, string>();

function publish() {
  if (typeof document === "undefined") return;
  const root = document.documentElement.style;
  if (parts.size === 0) {
    root.removeProperty("--bs-bottom-chrome");
    document.body.style.paddingBottom = "";
    return;
  }
  const total = `calc(0px + ${[...parts.values()].join(" + ")})`;
  root.setProperty("--bs-bottom-chrome", total);
  document.body.style.paddingBottom = total;
}

/** Occupy `height` (any CSS length) under `key`; returns the release. */
export function registerBottomChrome(key: string, height: string): () => void {
  parts.set(key, height);
  if (typeof document !== "undefined") document.documentElement.style.setProperty(`--bs-chrome-${key}`, height);
  publish();
  return () => {
    if (parts.get(key) !== height) return; // a newer registration owns the key
    parts.delete(key);
    if (typeof document !== "undefined") document.documentElement.style.removeProperty(`--bs-chrome-${key}`);
    publish();
  };
}

/**
 * What floats in the bottom corner on every page (the assistant's button) is no part of the stack:
 * a bar across the foot, and the page's own padding, have nothing to make room for. It says how
 * much of the corner it takes as `--bs-corner-chrome`, and what else floats down there (back to
 * top, a page's own button) adds that to its offset and stands over it. Returns the release.
 */
let corner: string | null = null;
export function registerCornerChrome(height: string): () => void {
  corner = height;
  if (typeof document !== "undefined") document.documentElement.style.setProperty("--bs-corner-chrome", height);
  return () => {
    if (corner !== height) return; // a newer registration owns the corner
    corner = null;
    if (typeof document !== "undefined") document.documentElement.style.removeProperty("--bs-corner-chrome");
  };
}

/**
 * A page that fills the window with something to read (the Observer's paper) has no corner to
 * spare: whatever floats there stands over the text, wherever the reader scrolls. Such a page
 * offers a place in its own bar instead (components/CornerDock), and the button is drawn there
 * and takes no corner. One dock at a time, the last offered; returns the withdrawal.
 */
let dock: HTMLElement | null = null;
const dockWatchers = new Set<() => void>();
const setDock = (next: HTMLElement | null) => {
  if (dock === next) return;
  dock = next;
  for (const told of [...dockWatchers]) told();
};
export function offerCornerDock(place: HTMLElement): () => void {
  setDock(place);
  return () => {
    if (dock === place) setDock(null); // a newer offer owns the dock
  };
}
/** The place offered, if a page offers one. */
export const cornerDock = (): HTMLElement | null => dock;
/** Told whenever the dock is offered or withdrawn (a `useSyncExternalStore` subscription); returns the release. */
export function watchCornerDock(told: () => void): () => void {
  dockWatchers.add(told);
  return () => void dockWatchers.delete(told);
}

/** The stack's total as registered — the same string the page is padded by. */
export function bottomChromeTotal(): string {
  return parts.size === 0 ? "" : `calc(0px + ${[...parts.values()].join(" + ")})`;
}

/** Test seam: forget every part. */
export function __resetBottomChrome() {
  for (const key of [...parts.keys()]) {
    parts.delete(key);
    if (typeof document !== "undefined") document.documentElement.style.removeProperty(`--bs-chrome-${key}`);
  }
  corner = null;
  dock = null;
  dockWatchers.clear();
  if (typeof document !== "undefined") document.documentElement.style.removeProperty("--bs-corner-chrome");
  publish();
}
