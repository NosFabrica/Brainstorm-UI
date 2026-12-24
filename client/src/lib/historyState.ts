/**
 * The app's one owner of browser history (docs/agents/back-navigation.md).
 *
 * `installHistory()` wraps `pushState`/`replaceState` once, so every entry the app makes —
 * by wouter's `navigate` or by hand — carries stamps that survive a remount, a reload, and
 * the Back and Forward buttons, none of which a component ref or a module variable does:
 *
 *  - which entry it is, so its scroll position can be put back (lib/scrollMemory);
 *  - how many in-app entries sit behind it, and the address it was opened from;
 *  - whether it stands for something open OVER the page (hooks/useBackToClose).
 *
 * The page's own small state, a sort or a filter (hooks/useEntryState), is kept here by entry
 * rather than on it: Safari refuses history writes past a limit, links' included, and every
 * write wakes each link on the page.
 *
 * `window.history.length` can answer none of it: it counts the whole tab, including whatever
 * the reader visited before arriving here.
 */
import {
  cancelRestore,
  isRestoringScroll,
  keepScrollPositions,
  loadScrollPositions,
  rememberScroll,
  restoreScroll,
} from "@/lib/scrollMemory";

const ENTRY = "bsEntry";
const DEPTH = "bsDepth";
const FROM = "bsFrom";
const HOPPED = "bsHopped";
const OVERLAY = "bsOverlay";

type State = Record<string, unknown>;
type Write = History["pushState"];
type Overlay = { close: () => void };

let installed = false;
/** `pushState`/`replaceState` as they were (wouter's, which tell it the address changed). */
let push: Write;
let replace: Write;
/** The entry on screen, as last written. */
let live: { state: State; url: string } = { state: {}, url: "" };
/** What is open over the page, lowest first. History should hold one entry for each. */
let overlays: Overlay[] = [];
/** Everything open over the page, whether or not Back has already asked it to close. */
const mounted = new Set<Overlay>();
/** Each entry's page state, newest last. An overlay's entry shares its page's. */
const views = new Map<string, State>();
const VIEWS_KEY = "bs:views";
const VIEWS_KEPT = 100;
let settleTimer: ReturnType<typeof setTimeout> | undefined;
/** We asked the browser to step back over closed overlays and it has not answered yet. */
let travelling: ReturnType<typeof setTimeout> | undefined;
/** `stepBack` is on its way: what closes in the meantime needs no step of its own. */
let leaving: ReturnType<typeof setTimeout> | undefined;
/** Navigations asked for in the meantime. */
let waiting: (() => void)[] = [];
/** How long the browser gets to answer before we stop waiting for it. */
const TRAVEL_MS = 500;

const readState = (): State => (window.history.state as State | null) ?? {};
const count = (state: State, key: string) => (typeof state[key] === "number" ? (state[key] as number) : 0);
const address = () => window.location.pathname + window.location.search + window.location.hash;
const newEntry = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

/** Write the current entry in place, or a new one, and take note of it. */
function write(how: Write, state: State, url: string | URL | null = null): void {
  how.call(window.history, state, "", url);
  live = { state, url: address() };
}

function onPush(this: History, data: unknown, _unused: string, url?: string | URL | null): void {
  if (travelling) {
    waiting.push(() => window.history.pushState(data, "", url));
    return;
  }
  const here = readState();
  if (!overlays.length) rememberScroll(String(here[ENTRY]));
  const samePage = !url || new URL(url, window.location.href).pathname === window.location.pathname;
  const overlay = count(here, OVERLAY) > 0;
  const entry = newEntry();
  // Another tab of the same page keeps its sort and filters.
  const view = views.get(String(here[ENTRY]));
  if (samePage && view) keepView(entry, view);
  // Still on the way back to where the reader was, and now leaving: it is not the next page's.
  cancelRestore();
  write(
    // Leaving from something open over the page: the new page takes that entry's place, so
    // Back returns to the page itself and not to an entry for a dialog long closed.
    overlay ? replace : push,
    {
      ...(data as State | null),
      [ENTRY]: entry,
      [DEPTH]: count(here, DEPTH) + (overlay ? 0 : 1),
      [FROM]: address(),
    },
    url,
  );
  settleSoon();
}

function onReplace(this: History, data: unknown, _unused: string, url?: string | URL | null): void {
  if (travelling) {
    waiting.push(() => window.history.replaceState(data, "", url));
    return;
  }
  const here = readState();
  const to = url ? new URL(url, window.location.href) : new URL(window.location.href);
  const samePage = to.pathname === window.location.pathname;
  const kept = [ENTRY, DEPTH, FROM, OVERLAY];
  if (!samePage) {
    views.delete(String(here[ENTRY]));
    cancelRestore();
  }
  if (samePage && to.search === window.location.search) kept.push(HOPPED);
  const stamps = Object.fromEntries(kept.filter((k) => k in here).map((k) => [k, here[k]]));
  write(replace, { ...stamps, ...(data as State | null) }, url);
  settleSoon();
}

function onPop(event: PopStateEvent): void {
  clearTimeout(leaving);
  leaving = undefined;
  const state = readState();
  if (!state[ENTRY]) {
    // An entry the browser made itself: a plain `#section` link.
    write(replace, { ...state, [ENTRY]: newEntry(), [DEPTH]: count(live.state, DEPTH) + 1, [FROM]: live.url });
    return;
  }
  const before = live;
  const height = count(state, OVERLAY);
  const samePage = state[ENTRY] === before.state[ENTRY];
  if (samePage && height < count(before.state, OVERLAY)) {
    // Down from an overlay to the page under it, which may have moved on meanwhile (signed
    // in, filtered): what was written on the overlay's entry belongs to the page.
    const carried: State = { ...before.state, [DEPTH]: state[DEPTH], [OVERLAY]: height };
    write(replace, carried, before.url);
  } else {
    live = { state, url: address() };
  }
  if (!samePage) restoreScroll(String(state[ENTRY]));
  // Something over the page opened or closed, and the page is where it was: not its concern.
  // Told, it would read the address again and drop what is typed but not yet searched for.
  else if (address() === before.url) event.stopImmediatePropagation();

  if (travelling) {
    clearTimeout(travelling);
    arrived();
    return;
  }
  // The reader pressed Back: whatever stood on the entries they left closes, topmost first.
  const closing = overlays.splice(height);
  for (const o of closing.reverse()) o.close();
  if (closing.length)
    setTimeout(() => {
      // One that refused — a save in progress — is still open, and takes its entry again.
      overlays.push(...closing.reverse().filter((o) => mounted.has(o)));
      settleSoon();
    }, 50);
  settleSoon();
}

function arrived(): void {
  travelling = undefined;
  const asked = waiting;
  waiting = [];
  for (const go of asked) go();
  settleSoon();
}

/**
 * Make history hold one entry per open overlay: add what is missing, step back over what has
 * closed. A tick later rather than at once, so that "close and navigate" and "close this, open
 * that" are each seen whole.
 */
function settleSoon(): void {
  clearTimeout(settleTimer);
  settleTimer = setTimeout(() => {
    if (travelling || leaving || !installed) return;
    let height = count(readState(), OVERLAY);
    while (height < overlays.length) {
      const here = readState();
      if (!height) rememberScroll(String(here[ENTRY]));
      write(push, { ...here, [OVERLAY]: ++height, [DEPTH]: count(here, DEPTH) + 1 });
    }
    if (height > overlays.length) {
      travelling = setTimeout(arrived, TRAVEL_MS);
      window.history.go(overlays.length - height);
    }
  }, 0);
}

const onScroll = () => {
  // A drawer may pin the page to hold it still, which reads as scrolled to the top.
  if (!overlays.length && !isRestoringScroll()) rememberScroll(String(live.state[ENTRY]));
};

function keepView(entry: string, view: State): void {
  views.delete(entry);
  views.set(entry, view);
  while (views.size > VIEWS_KEPT) views.delete(views.keys().next().value as string);
}

/** Views and positions outlive the page: a reload, or Back from another site, finds them again. */
function keepForLater(): void {
  keepScrollPositions();
  try {
    sessionStorage.setItem(VIEWS_KEY, JSON.stringify([...views]));
  } catch {
    /* without storage, only the pages of this load are remembered */
  }
}

/** A phone may end a hidden page without another word. */
const onHidden = () => {
  if (document.visibilityState === "hidden") keepForLater();
};

function loadViews(): void {
  try {
    for (const [entry, view] of JSON.parse(sessionStorage.getItem(VIEWS_KEY) ?? "[]") as [string, State][])
      views.set(entry, view);
  } catch {
    /* as above */
  }
}

/** Take over history. Once, before the first render (main.tsx). Returns the way out, for tests. */
export function installHistory(): () => void {
  if (installed) return () => {};
  installed = true;
  push = window.history.pushState;
  replace = window.history.replaceState;
  const here = readState();
  write(replace, { ...here, [ENTRY]: here[ENTRY] ?? newEntry(), [DEPTH]: count(here, DEPTH) });
  window.history.pushState = onPush;
  window.history.replaceState = onReplace;
  // Capture: ahead of every other listener, so they all read the entry as it is settled here.
  window.addEventListener("popstate", onPop, true);
  window.addEventListener("scroll", onScroll, { passive: true });
  window.addEventListener("pagehide", keepForLater);
  // A reload, or Back from another site: where they were. A new entry has no position.
  loadScrollPositions();
  loadViews();
  document.addEventListener("visibilitychange", onHidden);
  if (here[ENTRY]) restoreScroll(String(here[ENTRY]));
  // Reloaded with a dialog open: it is closed now, so its entry goes.
  settleSoon();
  return () => {
    clearTimeout(settleTimer);
    clearTimeout(travelling);
    clearTimeout(leaving);
    travelling = undefined;
    leaving = undefined;
    overlays = [];
    waiting = [];
    installed = false;
    window.history.pushState = push;
    window.history.replaceState = replace;
    window.removeEventListener("popstate", onPop, true);
    window.removeEventListener("scroll", onScroll);
    window.removeEventListener("pagehide", keepForLater);
    document.removeEventListener("visibilitychange", onHidden);
    views.clear();
  };
}

/** In-app entries behind the page on screen. 0 means Back leaves the app. */
export function historyDepth(): number {
  const state = readState();
  return count(state, DEPTH) - count(state, OVERLAY);
}

/** The address the page on screen was opened from; null when it was opened from outside. */
export function cameFrom(): string | null {
  const from = readState()[FROM];
  return typeof from === "string" ? from : null;
}

/** Back to the page before this one, over anything open on top. */
export function stepBack(): void {
  if (travelling) {
    waiting.push(stepBack);
    return;
  }
  clearTimeout(leaving);
  leaving = setTimeout(() => {
    leaving = undefined;
    settleSoon();
  }, TRAVEL_MS);
  window.history.go(-1 - count(readState(), OVERLAY));
}

/**
 * Mark the current entry as one we automatically navigated away from, so returning to it does
 * not fire the same hop again and bounce the user straight forward. See `Landing`'s
 * direct-identifier searches.
 */
export function markHopped(): void {
  window.history.replaceState({ ...readState(), [HOPPED]: true }, "", window.location.href);
}

/** True when the user reached this entry by going back to a hop's origin. */
export function hasHopped(): boolean {
  return readState()[HOPPED] === true;
}

/** A piece of the page's state kept on its entry (hooks/useEntryState). */
export function readView(name: string): unknown {
  return views.get(String(readState()[ENTRY]))?.[name];
}

export function writeView(name: string, value: unknown): void {
  if (!installed) return;
  const entry = String(readState()[ENTRY]);
  keepView(entry, { ...views.get(entry), [name]: value });
}

/** Something opened over the page: Back closes it. Returns what to call once it has closed. */
export function openOverlay(close: () => void): () => void {
  const overlay = { close };
  mounted.add(overlay);
  if (installed) {
    overlays.push(overlay);
    settleSoon();
  }
  return () => {
    mounted.delete(overlay);
    const at = overlays.indexOf(overlay);
    if (at < 0) return;
    overlays.splice(at, 1);
    settleSoon();
  };
}
