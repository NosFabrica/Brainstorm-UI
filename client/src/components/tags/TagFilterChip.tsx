import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * One choice in a tag page's filter row (TagAreas' places, TagWhen's dates):
 * pressed or not, with how many things it keeps.
 */
export function TagFilterChip({
  active,
  onClick,
  count,
  testId,
  children,
}: {
  active: boolean;
  onClick: () => void;
  count: number;
  testId: string;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        "inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors",
        active
          ? "border-brand-primary bg-brand-primary/10 text-brand-primary"
          : "border-slate-200 text-slate-600 hover:border-brand-primary hover:text-brand-primary dark:border-slate-700 dark:text-slate-300",
      )}
      data-testid={testId}
    >
      {children}
      <span className="tabular-nums opacity-60">{count}</span>
    </button>
  );
}
