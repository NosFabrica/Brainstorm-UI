/**
 * One series, drawn: columns over time, rows for who and what, and its table. Bars in the brand's
 * colour, each value written beside its bar or shown on hover. The heading over it, and the switch
 * to the table, are the card's that holds it.
 */
import { useState } from "react";
import { cn } from "@/lib/utils";

/** A value as it is read: whole numbers as they are, the rest to two places, or two digits below 1. */
const shown = (value: number): string =>
  Number.isInteger(value)
    ? String(value)
    : String(Number(Math.abs(value) < 1 ? value.toPrecision(2) : value.toFixed(2)));

export function ChartPlot({
  title,
  points,
  layout,
  table,
  counts,
}: {
  title: string;
  points: { label: string; value: number }[];
  layout: "rows" | "columns";
  /** Shown as its table. */
  table: boolean;
  /** What a value counts, over the table's column: counted things add up, so the table ends in a total. */
  counts?: string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  // Nothing to scale by where all are 0: then 1, so no bar is drawn.
  const max = Math.max(0, ...points.map((p) => p.value)) || 1;
  // Others is the rest folded together: it would set the scale and flatten every bar that is
  // someone. It is drawn against the named bars, at most the row's width, its count beside it.
  const named = Math.max(0, ...points.filter((p) => p.label !== "Others").map((p) => p.value)) || 1;
  const total = points.reduce((n, p) => n + p.value, 0);
  const at = hover !== null ? points[hover] : null;
  // The axis names the first, the middle and the last column: every one would collide.
  const ticks = new Set([0, Math.floor((points.length - 1) / 2), points.length - 1]);
  return table ? (
    <table className="w-full text-xs" data-testid="assistant-chart-table">
      <thead>
        <tr className="text-left text-slate-500 dark:text-slate-400">
          <th className="pb-1 font-medium">{layout === "columns" ? "When" : "Which"}</th>
          <th className="pb-1 text-right font-medium">{counts ?? "Value"}</th>
        </tr>
      </thead>
      <tbody>
        {points.map((p, i) => (
          <tr key={i} className="border-t border-slate-100 dark:border-slate-800">
            <td className="py-1 pr-2 text-slate-700 dark:text-slate-200">{p.label}</td>
            <td className="py-1 text-right tabular-nums text-slate-700 dark:text-slate-200">{shown(p.value)}</td>
          </tr>
        ))}
        {counts && (
          <tr className="border-t border-slate-200 font-medium dark:border-slate-700">
            <td className="py-1 pr-2 text-slate-900 dark:text-slate-100">Total</td>
            <td className="py-1 text-right tabular-nums text-slate-900 dark:text-slate-100">{shown(total)}</td>
          </tr>
        )}
      </tbody>
    </table>
  ) : layout === "columns" ? (
    <div>
      {/* The hovered column's value, read out over the plot rather than over the bar. */}
      <p className="h-4 text-[11px] tabular-nums text-slate-600 dark:text-slate-300" aria-live="polite">
        {at ? `${at.label}: ${shown(at.value)}` : `Most: ${shown(max)}`}
      </p>
      <div
        className="flex h-28 items-end gap-[2px] border-b border-slate-200 dark:border-slate-700"
        onMouseLeave={() => setHover(null)}
        role="img"
        aria-label={`${title}: ${points.map((p) => `${p.label} ${shown(p.value)}`).join(", ")}`}
      >
        {points.map((p, i) => (
          // The hit target is the whole column, not only its bar.
          <div
            key={i}
            className="flex h-full min-w-0 flex-1 items-end"
            onMouseEnter={() => setHover(i)}
            title={`${p.label}: ${shown(p.value)}`}
            data-testid="assistant-chart-column"
          >
            <div
              className={cn(
                "w-full rounded-t-[4px] bg-brand-primary transition-opacity",
                hover !== null && hover !== i && "opacity-50",
              )}
              style={{ height: p.value ? `max(2px, ${(p.value / max) * 100}%)` : 0 }}
            />
          </div>
        ))}
      </div>
      <div className="mt-1 flex gap-[2px] text-[10px] text-slate-400 dark:text-slate-500">
        {points.map((p, i) => (
          <span
            key={i}
            className={cn(
              "min-w-0 flex-1 whitespace-nowrap",
              i === points.length - 1 && points.length > 1 ? "text-right" : "",
              i !== 0 && i === Math.floor((points.length - 1) / 2) && "text-center",
            )}
            style={{ overflow: "visible" }}
          >
            {ticks.has(i) ? p.label : ""}
          </span>
        ))}
      </div>
    </div>
  ) : (
    <ul className="space-y-1.5" aria-label={title}>
      {points.map((p, i) => (
        <li
          key={i}
          className="grid grid-cols-[minmax(0,9rem)_1fr_auto] items-center gap-2 text-xs"
          data-testid="assistant-chart-row"
        >
          <span className="truncate text-slate-700 dark:text-slate-200" title={p.label}>
            {p.label}
          </span>
          <span className="h-2.5">
            <span
              className={cn(
                "block h-full rounded-r-[4px]",
                p.label === "Others" ? "bg-slate-300 dark:bg-slate-600" : "bg-brand-primary",
              )}
              style={{ width: `max(2px, ${Math.min(100, (p.value / named) * 100)}%)` }}
            />
          </span>
          <span className="tabular-nums text-slate-600 dark:text-slate-300">{shown(p.value)}</span>
        </li>
      ))}
    </ul>
  );
}
