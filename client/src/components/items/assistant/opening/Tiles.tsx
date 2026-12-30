/** What the opening screen offers, as one even row of tiles under its heading. */
import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";

/** Fewer than this keep a tile's size, and leave the rest of the row empty. */
const FEWEST_ACROSS = 4;

export function Tiles({
  title,
  more,
  across,
  children,
}: {
  title: string;
  more?: ReactNode;
  /** How many tiles there are: one row holds them all, on the narrowest phone too. */
  across: number;
  children: ReactNode;
}) {
  return (
    <section>
      <div className="flex min-h-6 items-center justify-between gap-3 pb-2">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">{title}</h3>
        {more}
      </div>
      <div
        className="grid gap-2"
        style={{ gridTemplateColumns: `repeat(${Math.max(across, FEWEST_ACROSS)}, minmax(0, 1fr))` }}
        role="group"
        aria-label={title}
      >
        {children}
      </div>
    </section>
  );
}

/** `label`: one word, for the room there is. `name`: the same in full, holding that word, where it says too little. */
export function Tile({
  label,
  name,
  hint,
  icon: Icon,
  onClick,
  disabled,
  expanded,
  make,
  testId,
}: {
  label: string;
  name?: string;
  hint?: string;
  icon: LucideIcon;
  onClick: () => void;
  disabled?: boolean;
  /** What it opens is open, under the row. */
  expanded?: boolean;
  make?: string;
  testId: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={name}
      aria-expanded={expanded}
      title={hint}
      data-make={make}
      data-testid={testId}
      className="flex min-w-0 flex-col items-center gap-1.5 rounded-2xl border border-border bg-card pb-2 pt-3 text-slate-700 transition-colors hover:border-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary/40 disabled:opacity-60 aria-expanded:border-brand-primary aria-expanded:text-brand-primary dark:text-slate-200 dark:hover:border-slate-500 dark:aria-expanded:border-brand-link dark:aria-expanded:text-brand-link"
    >
      <Icon className="h-5 w-5" strokeWidth={1.75} aria-hidden />
      <span className="max-w-full truncate text-xs font-medium text-slate-900 dark:text-slate-100">{label}</span>
    </button>
  );
}
