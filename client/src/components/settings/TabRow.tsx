/**
 * A row of tabs that is one line at every width. Where it is wider than the screen it scrolls,
 * fades at the side there is more of, and keeps the open tab in sight: a link that opens the last
 * tab shows it. `main` is a page's own tabs, `sub` the views inside one of them.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { InternalChip } from "@/components/InternalChip";
import { cn } from "@/lib/utils";

export interface TabRowItem<K extends string> {
  key: K;
  label: string;
  /** Only admins have it for now, and the tab says so. */
  internal?: boolean;
}

type More = "none" | "before" | "after" | "both";

/** The fade is cut out of the row itself, so it suits whatever is behind it. */
const FADES: Record<More, string> = {
  none: "",
  before: "[mask-image:linear-gradient(to_right,transparent,black_2.5rem)]",
  after: "[mask-image:linear-gradient(to_left,transparent,black_2.5rem)]",
  both: "[mask-image:linear-gradient(to_right,transparent,black_2.5rem,black_calc(100%-2.5rem),transparent)]",
};
/** Room kept beside the open tab, so it isn't under a fade and its neighbour shows. */
const BESIDE = 48;

export function TabRow<K extends string>({
  tabs,
  active,
  onPick,
  label,
  variant = "main",
  testId,
  tabTestId,
}: {
  tabs: readonly TabRowItem<K>[];
  active: K;
  onPick: (key: K) => void;
  /** What the row is of, for a screen reader. */
  label: string;
  variant?: "main" | "sub";
  testId?: string;
  /** Each tab's test id is this and its key. */
  tabTestId?: string;
}) {
  const row = useRef<HTMLElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const open = useRef<HTMLButtonElement>(null);
  const [more, setMore] = useState<More>("none");

  const measure = useCallback(() => {
    const el = row.current;
    if (!el) return;
    const before = el.scrollLeft > 1;
    const after = el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
    setMore(before && after ? "both" : before ? "before" : after ? "after" : "none");
  }, []);

  const bringIntoSight = useCallback(() => {
    const el = row.current;
    const tab = open.current;
    if (!el || !tab) return;
    // The track is what a tab is measured from (it is `relative`), and it sits past the row's margin.
    const left = tab.offsetLeft + (track.current?.offsetLeft ?? 0);
    const from = left - BESIDE;
    const to = left + tab.offsetWidth + BESIDE;
    if (to > el.scrollLeft + el.clientWidth) el.scrollLeft = to - el.clientWidth;
    if (from < el.scrollLeft) el.scrollLeft = Math.max(0, from);
    measure();
  }, [measure]);

  useLayoutEffect(bringIntoSight, [active, tabs.length, bringIntoSight]);

  // The screen turning, and the tabs growing when the fonts arrive.
  useEffect(() => {
    const el = row.current;
    if (!el || !track.current || typeof ResizeObserver === "undefined") return;
    const watch = new ResizeObserver(() => {
      el.scrollLeft = 0;
      bringIntoSight();
    });
    watch.observe(el);
    watch.observe(track.current);
    return () => watch.disconnect();
  }, [bringIntoSight]);

  const main = variant === "main";
  return (
    <nav
      ref={row}
      aria-label={label}
      onScroll={measure}
      // To the edges of a phone's screen, past the page's own margin, which is kept inside.
      className={cn(
        "scrollbar-hide relative -mx-4 overflow-x-auto overscroll-x-contain px-4 sm:mx-0 sm:px-0",
        FADES[more],
      )}
      data-more={more}
      data-testid={testId}
    >
      <div
        ref={track}
        className={cn(
          "relative inline-flex rounded-full p-1",
          main ? "border border-border bg-white/70 shadow-sm backdrop-blur-sm dark:bg-slate-900/70" : "bg-muted",
        )}
      >
        {tabs.map((tab) => {
          const on = tab.key === active;
          return (
            <button
              key={tab.key}
              ref={on ? open : undefined}
              type="button"
              onClick={() => onPick(tab.key)}
              aria-current={on ? "page" : undefined}
              className={cn(
                "inline-flex shrink-0 items-center whitespace-nowrap rounded-full transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-accent",
                main
                  ? "min-h-10 px-3.5 text-sm font-semibold sm:px-5"
                  : "min-h-10 px-3.5 text-[13px] font-medium md:min-h-8",
                on
                  ? main
                    ? "bg-brand-primary text-white shadow-sm"
                    : "bg-card text-foreground shadow-sm"
                  : "text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-slate-100",
              )}
              data-testid={tabTestId && `${tabTestId}${tab.key}`}
            >
              {tab.label}
              {tab.internal && <InternalChip />}
            </button>
          );
        })}
      </div>
    </nav>
  );
}
