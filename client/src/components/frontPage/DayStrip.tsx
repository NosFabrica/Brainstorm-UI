import { useEffect, useRef } from "react";
import { Printer } from "lucide-react";
import { ToggleChip } from "@/components/ui/toggle-chip";

/** What `current` is when today is on the page. A day is `YYYY-MM-DD`, so the two never meet. */
export const TODAY = "today";

/** An earlier edition, as the strip names it. */
export interface StripDay {
  /** `YYYY-MM-DD`: what the address names. */
  day: string;
  /** "Yesterday", a weekday within the week, then a short date. */
  label: string;
  /** "Wednesday, November 11, 2026". */
  fullDate: string;
  /** What led that paper, else its edition number: said to a pointer and a screen reader. */
  lead: string | null;
}

/**
 * The reader's papers as days across the top of the page: today first, then the earlier ones,
 * newest first, scrolling sideways when there are many. It took the place of a "Past editions"
 * dialog, so another day is one press away and the day on the page is always marked.
 *
 * With no paper today the first item is the way to print it, and the latest paper's day is
 * the marked one: `onToday` then opens the print controls instead of a paper.
 */
export function DayStrip({
  printedToday,
  todayDate,
  current,
  days,
  onToday,
  onDay,
}: {
  printedToday: boolean;
  /** Today's full date, for the first item's tooltip. */
  todayDate: string;
  /** The day on the page: `TODAY`, an earlier day, or a day there is no edition for. */
  current: string;
  days: StripDay[];
  onToday: () => void;
  onDay: (day: string) => void;
}) {
  // A long strip scrolls: the day a link opened may start off screen.
  const pressed = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    pressed.current?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [current]);
  const chip = "h-8 px-3 text-sm";
  return (
    <nav
      aria-label="Editions"
      // The padding keeps the focus ring inside the scroller, which would clip it. `relative` keeps
      // the days' full names, read out and never shown, from widening the page.
      className="scrollbar-hide relative flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto px-0.5 py-1"
      data-testid="front-page-days"
    >
      <ToggleChip
        ref={current === TODAY ? pressed : undefined}
        pressed={current === TODAY}
        // The pressed day is already the page.
        onClick={current === TODAY ? undefined : onToday}
        title={todayDate}
        className={printedToday ? chip : `${chip} inline-flex items-center gap-1.5`}
        data-testid="front-page-days-today"
        data-printed={printedToday}
      >
        {printedToday ? (
          "Today"
        ) : (
          <>
            <Printer className="h-3.5 w-3.5" aria-hidden="true" />
            {/* A phone's bar has room for "Print" beside the day and the page's buttons; the rest
                of the name is still read out, and is back in sight from `sm`. */}
            <span>
              Print <span className="sr-only sm:not-sr-only">today's</span>
            </span>
          </>
        )}
      </ToggleChip>
      {days.map((d) => (
        <ToggleChip
          key={d.day}
          ref={current === d.day ? pressed : undefined}
          pressed={current === d.day}
          onClick={current === d.day ? undefined : () => onDay(d.day)}
          title={d.lead ? `${d.fullDate} · ${d.lead}` : d.fullDate}
          className={chip}
          data-testid={`front-page-past-edition-${d.day}`}
        >
          <span aria-hidden="true" data-testid="front-page-past-edition-day">
            {d.label}
          </span>
          <span className="sr-only">{d.lead ? `${d.fullDate}: ${d.lead}` : d.fullDate}</span>
        </ToggleChip>
      ))}
    </nav>
  );
}
