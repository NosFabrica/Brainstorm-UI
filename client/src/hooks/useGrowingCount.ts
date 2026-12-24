import { startTransition, useCallback, useEffect, useState } from "react";
import { whenIdle } from "@/lib/idle";

/** About two screens of cards: what a page draws before it lets the reader have it. */
const STEP = 12;

/**
 * How many of `total` rows to draw: the first screens at once, the rest a step
 * at a time while the browser is idle, and sooner as the reader nears the end
 * of what is drawn (put `endRef` on an element after the last row). A hundred
 * cards drawn in one go held the page still for most of a second, for rows
 * nobody had scrolled to. `key` names the list: another starts over.
 */
export function useGrowingCount(key: string, total: number, step = STEP) {
  const [drawn, setDrawn] = useState({ key, count: step });
  const count = drawn.key === key ? drawn.count : step;
  const more = count < total;
  const grow = useCallback(
    () => startTransition(() => setDrawn({ key, count: Math.min(count + step, Math.max(total, step)) })),
    [key, count, step, total],
  );

  useEffect(() => (more ? whenIdle(grow) : undefined), [more, grow]);

  const [end, endRef] = useState<Element | null>(null);
  useEffect(() => {
    if (!more || !end || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && grow(), {
      rootMargin: "0px 0px 1200px 0px",
    });
    io.observe(end);
    return () => io.disconnect();
  }, [more, end, grow]);

  return { count: Math.min(count, total), more, endRef };
}
