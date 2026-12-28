import { useEffect, useRef } from "react";
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";

/** What `current` is when today is on the page. A day is `YYYY-MM-DD`, so the two never meet. */
export const TODAY = "today";

/** One of the reader's papers, as the list names it. */
export interface StandPaper {
  /** `TODAY`, or the `YYYY-MM-DD` the address names. */
  day: string;
  /** "Today", "Yesterday", a weekday within the week, then a short date. */
  label: string;
  /** "Wednesday, November 11", with its year once that is another. */
  date: string;
  /** Printed within the week: `label` is then said beside the date. */
  near: boolean;
  /** What led that paper, else its edition number. */
  lead: string | null;
}

/** "Thursday" and "December 17", never "Thursday Thursday, December 17"; the date alone for an older paper. */
export function namesOf({ label, date, near }: StandPaper): { name: string; rest: string | null } {
  if (!near) return { name: date, rest: null };
  return date.startsWith(`${label}, `)
    ? { name: label, rest: date.slice(label.length + 2) }
    : { name: label, rest: date };
}

/** The reader's papers, newest first, each by its day and what led it: another is one press away. */
export function Newsstand({
  papers,
  current,
  onPick,
}: {
  papers: readonly StandPaper[];
  current: string;
  onPick: (day: string) => void;
}) {
  const here = useRef<HTMLButtonElement>(null);
  // A long list scrolls: the paper on the page may be further down it.
  useEffect(() => {
    // In a block: Chrome gives a promise back from it, which React would take for the clean-up.
    here.current?.scrollIntoView?.({ block: "nearest" });
  }, []);
  const group = (title: string, of: readonly StandPaper[]) =>
    of.length > 0 && (
      <section aria-label={title}>
        <h3 className="px-3 pb-1 pt-3 text-xs font-medium text-muted-foreground">{title}</h3>
        <ul>
          {of.map((paper) => {
            const on = paper.day === current;
            const { name, rest } = namesOf(paper);
            return (
              <li key={paper.day}>
                <button
                  ref={on ? here : undefined}
                  type="button"
                  aria-current={on ? "page" : undefined}
                  onClick={() => onPick(paper.day)}
                  className={cn(
                    "flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                    on ? "bg-brand-primary/10" : "hover:bg-muted",
                  )}
                  data-testid={`front-page-paper-${paper.day}`}
                >
                  <span className="min-w-0 flex-1">
                    <span className="block text-xs text-muted-foreground">
                      <span className={cn(rest && "font-medium text-foreground")}>{name}</span>
                      {rest && ` · ${rest}`}
                    </span>
                    {paper.lead && (
                      <span className="mt-0.5 block break-words font-display text-[15px] font-semibold leading-snug text-foreground">
                        {paper.lead}
                      </span>
                    )}
                  </span>
                  {on && <Check className="h-4 w-4 shrink-0 text-brand-primary" aria-hidden="true" />}
                </button>
              </li>
            );
          })}
        </ul>
      </section>
    );
  return (
    <div className="p-2 pt-0" data-testid="front-page-newsstand">
      {group(
        "This week",
        papers.filter((p) => p.near),
      )}
      {group(
        "Earlier",
        papers.filter((p) => !p.near),
      )}
    </div>
  );
}
