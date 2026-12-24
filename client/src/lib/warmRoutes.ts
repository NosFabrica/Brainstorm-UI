/**
 * The common pages' code, fetched ahead of a visit (lib/lazyWithReload
 * preload): once the app is idle, one page after another so it never
 * competes with what the reader is looking at. Moving to one later shows the
 * page instead of the loading screen. Not on Data Saver or a slow connection
 * (lib/connection): the reader's data is theirs.
 */
import type { Observable } from "rxjs";
import { isPhoneWidth } from "@/hooks/use-mobile";
import { connectionSpeed, type ConnectionSpeed } from "@/lib/connection";

export interface Warmable {
  preload: () => Promise<unknown>;
}

/** Which page a path opens, the first that matches: the app's one list of it for fetching code ahead (App.tsx). */
export type PageMap = readonly (readonly [RegExp, Warmable])[];
export const pageFor = (pages: PageMap, path: string): Warmable | undefined =>
  pages.find(([opens]) => opens.test(path))?.[1];

/**
 * Warmed on a wide window alone: on a phone it is code to run on the reader's battery and data
 * for a page few open there. A finger on the way to it still fetches it (lib/linkIntent).
 */
export const onWideScreens = (page: Warmable): Warmable => ({
  preload: async () => (isPhoneWidth() ? undefined : page.preload()),
});

/**
 * The Assistant's chat, for a reader who has used it (AssistantProvider says so):
 * the heaviest of the warm-up, so the last of it.
 */
let assistant: Warmable | null = null;
export const setWarmAssistant = (chat: Warmable | null): void => void (assistant = chat);
export const WarmAssistant: Warmable = { preload: async () => assistant?.preload() };

/** After the browser's next idle moment, or a few seconds where it can't say. */
function afterIdle(run: () => void): void {
  const ric = (window as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number })
    .requestIdleCallback;
  if (ric) ric(run, { timeout: 5000 });
  else window.setTimeout(run, 3000);
}

export function warmRoutes(
  pages: readonly Warmable[],
  {
    whenIdle = afterIdle,
    speed = connectionSpeed,
  }: { whenIdle?: (run: () => void) => void; speed?: () => ConnectionSpeed } = {},
): void {
  const [next, ...rest] = pages;
  // Asked again before each: a phone that has moved onto a poor connection stops there.
  if (!next || speed() !== "normal") return;
  whenIdle(() => void next.preload().then(() => warmRoutes(rest, { whenIdle, speed })));
}

/** What a reader starts using the app with: a tap, a key, a scroll. */
const INTERACTIONS = ["pointerdown", "keydown", "scroll"] as const;

/**
 * The app's warm-up, by who is visiting. `anonymous` for a visitor;
 * `onInteraction` once they start using the page, rather than for every
 * one-off visitor who reads the landing and leaves; `signedIn` once an account
 * is active, in the order its tabs are used. Each set at most once, and none
 * on a slow connection (warmRoutes). Returns a stop.
 */
export function warmAppRoutes(
  pages: { anonymous: readonly Warmable[]; signedIn: readonly Warmable[]; onInteraction: readonly Warmable[] },
  {
    active$,
    target = window,
    whenIdle = afterIdle,
    speed = connectionSpeed,
  }: {
    active$: Observable<unknown>;
    target?: EventTarget;
    whenIdle?: (run: () => void) => void;
    speed?: () => ConnectionSpeed;
  },
): () => void {
  const warm = (set: readonly Warmable[]) => warmRoutes(set, { whenIdle, speed });

  let signedIn = false;
  // Told who is here as it subscribes, so a signed-in reader never warms a visitor's pages.
  const sub = active$.subscribe((account) => {
    if (!account || signedIn) return;
    signedIn = true;
    warm(pages.signedIn);
  });
  if (!signedIn) warm(pages.anonymous);

  const onInteraction = () => {
    stopListening();
    if (!signedIn) warm(pages.onInteraction);
  };
  const stopListening = () => {
    for (const type of INTERACTIONS) target.removeEventListener(type, onInteraction);
  };
  for (const type of INTERACTIONS) target.addEventListener(type, onInteraction, { passive: true, once: true });

  return () => {
    sub.unsubscribe();
    stopListening();
  };
}
