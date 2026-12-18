/**
 * When the things carrying a tag were tagged, as a row of windows that
 * narrows them (lib/taggedWhen): every tag's page has it, since every tagging
 * is dated. Draws nothing when no window would narrow anything.
 */
import { Clock } from "lucide-react";
import type { TaggedWindow } from "@/lib/taggedWhen";
import { TagFilterChip } from "@/components/tags/TagFilterChip";

export function TagWhen({
  windows,
  total,
  chosen,
  onChoose,
}: {
  windows: { key: TaggedWindow; label: string; count: number }[];
  /** How many things the row narrows from. */
  total: number;
  chosen: TaggedWindow | null;
  onChoose: (window: TaggedWindow | null) => void;
}) {
  // A window pressed stays offered, so it can be let go, even where it no longer narrows.
  if (!windows.length && !chosen) return null;
  return (
    <div className="mb-6" data-testid="tag-when">
      <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-400 dark:text-slate-500">
        <Clock className="h-3.5 w-3.5" />
        Tagged
      </div>
      <div className="flex flex-wrap gap-1.5">
        <TagFilterChip active={!chosen} onClick={() => onChoose(null)} count={total} testId="tag-when-any">
          Any time
        </TagFilterChip>
        {windows.map((w) => (
          <TagFilterChip
            key={w.key}
            active={chosen === w.key}
            onClick={() => onChoose(chosen === w.key ? null : w.key)}
            count={w.count}
            testId="tag-when-window"
          >
            {w.label}
          </TagFilterChip>
        ))}
      </div>
    </div>
  );
}
