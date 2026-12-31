/**
 * What the person is looking at, said at the top of the chat, for as long as it goes with what they
 * say: the page they are on, or a post they picked from it. The ✕ leaves it out. What can be done
 * with it is offered as cards on the opening screen (`ScreenCards`), and as small buttons here once
 * a conversation is going.
 */
import { Eye, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { screenLabel, screenStarts, type OnScreen } from "@/lib/assistant/screen/screen";
import type { ScreenAction } from "./actions";

export function ScreenBar({
  on,
  actions,
  busy,
  onDo,
  onDrop,
}: {
  on: OnScreen;
  /** None where they are offered as cards, or there is no room for them. */
  actions: ScreenAction[];
  busy: boolean;
  onDo: (action: ScreenAction) => void;
  onDrop: () => void;
}) {
  const what = screenLabel(on);
  const starts = screenStarts(on);
  return (
    <div
      className="border-b border-border bg-brand-primary/[0.04] px-4 py-1 dark:bg-brand-primary/10"
      data-testid="assistant-screen"
    >
      <div className="flex items-center gap-2 text-sm">
        <Eye className="h-4 w-4 shrink-0 text-brand-primary dark:text-brand-link" aria-hidden />
        <p className="min-w-0 flex-1 truncate">
          <span className="sr-only">You&apos;re looking at </span>
          <span className="font-medium text-slate-900 dark:text-slate-100">{what}</span>{" "}
          {starts && <span className="text-slate-500 dark:text-slate-400">{starts}</span>}
        </p>
        <button
          type="button"
          onClick={onDrop}
          aria-label={`Leave ${what} out`}
          title="Leave this out"
          className="-mr-2 flex min-h-9 min-w-9 shrink-0 items-center justify-center text-slate-500 hover:text-slate-900 dark:hover:text-slate-100"
        >
          <X className="h-4 w-4" aria-hidden />
        </button>
      </div>
      {actions.length > 0 && (
        <div
          className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-2 [scrollbar-width:none] sm:flex-wrap"
          role="group"
          aria-label={`With ${what}`}
        >
          {actions.map((action) => (
            <Button
              key={action.label}
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onDo(action)}
              disabled={busy && "says" in action.does}
              className="shrink-0 gap-1 rounded-full"
              data-testid="assistant-screen-action"
            >
              <action.icon aria-hidden />
              {action.label}
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}

/** The same, each as a card: what the opening screen offers first. */
export function ScreenCards({
  on,
  actions,
  busy,
  onDo,
}: {
  on: OnScreen;
  actions: ScreenAction[];
  busy: boolean;
  onDo: (action: ScreenAction) => void;
}) {
  if (!actions.length) return null;
  return (
    <div className="grid grid-cols-2 gap-2" role="group" aria-label={`With ${screenLabel(on)}`}>
      {actions.map((action, n) => (
        <button
          key={action.label}
          type="button"
          onClick={() => onDo(action)}
          disabled={busy && "says" in action.does}
          aria-label={action.label}
          className={`flex min-h-[4.5rem] items-start gap-2.5 rounded-2xl border border-border bg-card p-3 text-left hover:border-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary/40 disabled:opacity-60 dark:hover:border-slate-500 ${n === actions.length - 1 && n % 2 === 0 ? "col-span-2" : ""}`}
        >
          <span
            aria-hidden
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-slate-900/[0.06] text-slate-700 dark:bg-white/10 dark:text-slate-200"
          >
            <action.icon className="h-4 w-4" />
          </span>
          <span className="min-w-0">
            <span
              className="block text-sm font-semibold text-slate-900 dark:text-slate-100"
              data-testid="assistant-screen-action"
            >
              {action.label}
            </span>
            <span className="block text-xs text-slate-500 dark:text-slate-400">{action.hint}</span>
          </span>
        </button>
      ))}
    </div>
  );
}
