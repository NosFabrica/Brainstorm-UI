import { startTransition, useCallback, useEffect, useState } from "react";
import { readEntry, writeEntry } from "@/lib/historyState";
import { whenIdle } from "@/lib/idle";

/** About two screens of cards: what a page draws before it lets the reader have it. */
const STEP = 12;

/**
 * How many of `total` rows to draw: the first screens at once, the rest a step
 * at a time while the browser is idle, and sooner as the reader nears the end
 * of what is drawn (put `endRef` on an element after the last row). A hundred
 * cards drawn in one go held the page still for most of a second, for rows
 * nobody had scrolled to. `key` names the list: another starts over. Back to
 * the page draws as many as it had, so it is as tall as the reader left it.
 */
export function useGrowingCount(key: string, total: number, step = STEP) {
  const had = () => {
    const kept = readEntry(`drawn:${key}`);
    return typeof kept === "number" ? Math.max(kept, step) : step;
  };
  const [drawn, setDrawn] = useState(() => ({ key, count: had() }));
  const count = drawn.key === key ? drawn.count : had();
  const more = count < total;
  const grow = useCallback(
    () => startTransition(() => setDrawn({ key, count: Math.min(count + step, Math.max(total, step)) })),
    [key, count, step, total],
  );

  useEffect(() => {
    if (count > step) writeEntry(`drawn:${key}`, count);
  }, [key, count, step]);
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
