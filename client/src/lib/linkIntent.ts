/**
 * What a reader is about to open, fetched as they reach for it: a mouse
 * resting on a link, a finger that presses it and doesn't scroll, the keyboard
 * landing on it. One listener at the app's root covers every internal link,
 * and the navigation buttons that say where they go (`data-to`).
 *
 * A link brings its page's code and its data (`warmData`); a navigation button
 * its page's code, at once, as a hand there means it. One target at a time,
 * nothing on Data Saver or a slow connection (lib/connection), and never for a
 * link that merely came into view: the data costs the server.
 */
import { connectionSpeed, type ConnectionSpeed } from "@/lib/connection";
import { pageFor, type PageMap } from "@/lib/warmRoutes";

const HOVER_MS = 150;
/** A finger resting this long isn't starting a scroll; most taps last longer. */
const PRESS_MS = 60;
/** The same place reached for again within this has been fetched. */
const AGAIN_MS = 60_000;

/** Where an element leads inside the app, or null: another site, another tab, a download, or here. */
function pathOf(el: Element): string | null {
  const to = el.getAttribute("data-to");
  let url: URL;
  if (to) url = new URL(to, window.location.origin);
  else {
    const link = el as HTMLAnchorElement;
    if (!link.href || (link.target && link.target !== "_self") || link.hasAttribute("download")) return null;
    try {
      url = new URL(link.href);
    } catch {
      return null;
    }
  }
  return url.origin === window.location.origin && url.pathname !== window.location.pathname ? url.pathname : null;
}

export function watchLinkIntent({
  pages,
  warmData,
  target = document,
  speed = connectionSpeed,
}: {
  pages: PageMap;
  warmData: (path: string) => void;
  target?: Document | HTMLElement;
  speed?: () => ConnectionSpeed;
}): () => void {
  let waiting: { el: Element; timer: number } | null = null;
  const fetched = new Map<string, number>();

  const cancel = () => {
    if (waiting) window.clearTimeout(waiting.timer);
    waiting = null;
  };
  const warm = (el: Element) => {
    cancel();
    const path = pathOf(el);
    if (!path || speed() !== "normal") return;
    const now = Date.now();
    if (now - (fetched.get(path) ?? -Infinity) < AGAIN_MS) return;
    if (fetched.size > 200) fetched.clear();
    fetched.set(path, now);
    void pageFor(pages, path)?.preload();
    if (!el.hasAttribute("data-to")) warmData(path);
  };
  const reach = (e: Event, wait: number) => {
    const el = (e.target as Element | null)?.closest?.("a[href], [data-to]");
    if (!el || waiting?.el === el) return;
    cancel();
    if (wait <= 0 || el.hasAttribute("data-to")) warm(el);
    else waiting = { el, timer: window.setTimeout(() => warm(el), wait) };
  };

  const onOver = (e: Event) => {
    // A finger "hovers" as it taps: the press below is its own.
    if ((e as PointerEvent).pointerType !== "touch") reach(e, HOVER_MS);
  };
  const onLeave = (e: Event) => {
    if (!waiting?.el.contains((e as MouseEvent).relatedTarget as Node | null)) cancel();
  };
  const onDown = (e: Event) => {
    if ((e as PointerEvent).pointerType === "touch") reach(e, PRESS_MS);
    else {
      cancel();
      reach(e, 0);
    }
  };
  const onFocus = (e: Event) => {
    // The keyboard's focus only: a press focuses too, and a menu that opens focuses its first row.
    try {
      if (!(e.target as Element).matches(":focus-visible")) return;
    } catch {
      return;
    }
    reach(e, HOVER_MS);
  };

  const listeners: [string, (e: Event) => void][] = [
    ["pointerover", onOver],
    ["pointerout", onLeave],
    ["pointerdown", onDown],
    ["pointerup", cancel],
    ["pointercancel", cancel],
    ["scroll", cancel],
    ["focusin", onFocus],
    ["focusout", cancel],
  ];
  for (const [type, run] of listeners) target.addEventListener(type, run, { capture: true, passive: true });
  return () => {
    cancel();
    for (const [type, run] of listeners) target.removeEventListener(type, run, true);
  };
}
