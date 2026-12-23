/**
 * Things to choose from in the chat, each a press away and numbered: one picked is what the person
 * says next. Its number typed in the message box shows which it is, and Enter picks it. Answered,
 * they stay as they were, with the one picked marked.
 */
import { Check } from "lucide-react";
import { isTouchScreen } from "@/lib/touchScreen";
import { cn } from "@/lib/utils";

export function ChoiceList({
  label,
  options,
  live,
  numbered = true,
  picked = -1,
  onPick,
}: {
  /** What is being chosen, for who can't see it. */
  label: string;
  options: { label: string; about?: string }[];
  /** Whether it is still to be chosen from: not once something was said after it. */
  live: boolean;
  /** Whether a number typed is one of these. */
  numbered?: boolean;
  /** The one a number typed means, or the one that was picked; -1 for none. */
  picked?: number;
  onPick: (at: number) => void;
}) {
  return (
    <div className="space-y-1.5 pl-8">
      <div className="space-y-1.5" role="group" aria-label={label} data-testid="assistant-choices">
        {options.map((option, i) => (
          <button
            key={i}
            type="button"
            disabled={!live}
            aria-pressed={i === picked}
            onClick={() => onPick(i)}
            className={cn(
              "flex min-h-11 w-full items-start gap-2.5 rounded-xl border border-border bg-card px-3 py-2.5 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary/40 enabled:hover:border-brand-primary/50 enabled:hover:bg-muted",
              i === picked && "border-brand-primary bg-brand-primary/5 dark:border-brand-link",
              !live && i !== picked && "opacity-60",
            )}
            data-testid="assistant-choice"
          >
            {numbered && (
              <span
                className={cn(
                  "flex h-5 w-5 shrink-0 items-center justify-center rounded-md text-xs font-semibold tabular-nums",
                  i === picked
                    ? "bg-brand-primary text-white"
                    : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300",
                )}
              >
                {!live && i === picked ? <Check className="h-3.5 w-3.5" aria-hidden /> : i + 1}
              </span>
            )}
            <span className="min-w-0 break-words">
              <span className="font-medium text-slate-900 dark:text-slate-100">{option.label}</span>
              {option.about && <span className="block text-slate-600 dark:text-slate-300">{option.about}</span>}
            </span>
          </button>
        ))}
      </div>
      {live && numbered && !isTouchScreen() && (
        <p className="text-xs text-slate-500 dark:text-slate-400">
          {picked < 0 ? "Press one, type its number, or say it your own way." : `Enter picks ${picked + 1}.`}
        </p>
      )}
    </div>
  );
}
