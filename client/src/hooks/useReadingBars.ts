import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { stepTabBarAside } from "@/lib/bottomChrome";
import type { PaperRoom } from "@/lib/frontPage/reading";
import { useIsMobile } from "@/hooks/use-mobile";
import { usePrefersReducedMotion } from "@/hooks/usePrefersReducedMotion";

// Tailwind's `short`: a phone on its side.
const short = typeof window !== "undefined" ? window.matchMedia("(max-height: 560px)") : null;
const watchShort = (told: () => void) => {
  short?.addEventListener("change", told);
  return () => short?.removeEventListener("change", told);
};

/** The bar as it usually is, with its rule, until it is measured. */
const BAR = 57;

/**
 * The bars over something long that is read. A phone, upright or on its side, gives it the whole
 * screen: the page's one bar and the tab bar slide away as the reader reads on, and are back as
 * soon as they turn back. A wider screen keeps the bar. So does a reader who asked for less motion.
 */
export function useReadingBars({
  reading,
  held,
}: {
  /** Something is there to read. */ reading: boolean;
  /** Something of the bars' is open. */ held: boolean;
}) {
  const root = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const line = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ bar: BAR, foot: 0 });
  const [down, setDown] = useState(false);
  const phone = useIsMobile();
  const isShort = useSyncExternalStore(
    watchShort,
    () => short?.matches ?? false,
    () => false,
  );
  const still = usePrefersReducedMotion();
  const away = reading && down && !held && !still;

  useLayoutEffect(() => {
    const measure = () => {
      const next = {
        bar: bar.current?.offsetHeight || BAR,
        // What the tab bar and the player take under the page: the body's own padding (lib/bottomChrome).
        foot: Math.round(parseFloat(getComputedStyle(document.body).paddingBottom) || 0),
      };
      setSize((was) => (was.bar === next.bar && was.foot === next.foot ? was : next));
    };
    measure();
    const seen = new ResizeObserver(measure);
    // The page is as tall as the window less what stands under it, so it tells when that changes.
    for (const el of [root.current, bar.current]) if (el) seen.observe(el);
    return () => seen.disconnect();
  }, []);

  const whole = phone || isShort;
  const up = away && whole ? size.bar : 0;
  const bars = size.bar - up;

  // The phone's tab bar is the app's, not this page's: it is asked.
  const [tabs, setTabs] = useState(0);
  const tabsAside = away && whole;
  useLayoutEffect(() => {
    if (!tabsAside) return;
    const strip = document.querySelector<HTMLElement>("[data-testid=mobile-tab-bar]");
    setTabs(strip?.offsetHeight ?? 0);
    return stepTabBarAside();
  }, [tabsAside]);

  const room = useMemo<PaperRoom>(
    () => ({
      top: size.bar,
      bottom: size.foot,
      bars,
      foot: Math.max(0, size.foot - (tabsAside ? tabs : 0)),
    }),
    [size, bars, tabsAside, tabs],
  );
  const show = useCallback(() => setDown(false), []);
  // Drawn straight to the line: the page is not rendered again for each step down the paper.
  const onRead = useCallback((part: number) => {
    if (line.current) line.current.style.transform = `scaleX(${part})`;
  }, []);
  useEffect(() => {
    if (!reading) setDown(false);
  }, [reading]);
  return { root, bar, line, away, up, bars, room, show, onTurn: setDown, onRead };
}
