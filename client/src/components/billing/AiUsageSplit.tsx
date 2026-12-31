import { useId, useState } from "react";
import { ChevronDown, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  aiActivityDays,
  aiUsageShares,
  formatTokens,
  type AiActivity,
  type AiUse,
  type AiUsePart,
} from "@/lib/aiUsage";
import { cn } from "@/lib/utils";

/**
 * Each use's name and colour. The colours are the two accents, a step of each that readers with any
 * colour vision can tell apart on both grounds, and neutrals for the small ones. The bar warns of
 * nothing: the chip beside the title does.
 */
const USES: Record<AiUse, { name: string; one: string; fill: string }> = {
  paper: { name: "Observer papers", one: "Observer paper", fill: "bg-[#7237FF] dark:bg-[#8B5CFF]" },
  chat: { name: "Chats", one: "Chat", fill: "bg-[#0FA9BA]" },
  words: { name: "Writing help", one: "Writing help", fill: "bg-slate-600 dark:bg-slate-300" },
  other: { name: "Other", one: "Other", fill: "bg-slate-400 dark:bg-slate-500" },
};

const Swatch = ({ use }: { use: AiUse }) => (
  <span aria-hidden className={cn("h-2.5 w-2.5 shrink-0 rounded-[3px]", USES[use].fill)} />
);

/** What was used, of the limit, in one bar: a part for each use, then what is left. */
export function AiUsageSplitBar({ split, limit }: { split: readonly AiUsePart[]; limit: number | null }) {
  const used = split.reduce((sum, { tokens }) => sum + tokens, 0);
  // A call admitted under the limit may settle past it: the bar is then full.
  const whole = Math.max(limit ?? 0, used, 1);
  const parts =
    split.map(({ use, tokens }) => `${USES[use].name} ${formatTokens(tokens)}`).join(", ") || "Nothing used";
  return (
    <div
      role="img"
      aria-label={`${parts}${limit === null ? "" : `, of ${formatTokens(limit)}`} tokens`}
      className="flex h-2.5 w-full gap-[2px] overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800"
      data-testid="ai-usage-meter"
    >
      {split.map(({ use, tokens }) => (
        <span
          key={use}
          className={cn("h-full min-w-[3px]", USES[use].fill)}
          style={{ width: `${(tokens / whole) * 100}%` }}
        />
      ))}
    </div>
  );
}

export function AiUsageParts({ split }: { split: readonly AiUsePart[] }) {
  if (!split.length) return null;
  const shares = aiUsageShares(split);
  return (
    <ul className="space-y-0.5">
      {split.map(({ use, tokens }, i) => (
        <li key={use} className="flex min-h-8 items-center gap-2.5 narrow:gap-1.5" data-testid="ai-usage-part">
          <Swatch use={use} />
          <span className="min-w-0 flex-1 truncate text-slate-700 dark:text-slate-200">{USES[use].name}</span>
          <span className="tabular-nums text-slate-900 dark:text-slate-100">{formatTokens(tokens)}</span>
          <span className="w-9 text-right tabular-nums text-slate-500 dark:text-slate-400">{shares[i]}</span>
        </li>
      ))}
    </ul>
  );
}

const clock = (at: number) => new Date(at).toLocaleTimeString(undefined, { timeStyle: "short" });

/** Each paper, chat and bit of writing help, a press away. */
export function AiUsageActivity({
  lines,
  hasOlder,
  isFetchingOlder,
  fetchOlder,
}: {
  lines: readonly AiActivity[];
  hasOlder: boolean;
  isFetchingOlder: boolean;
  fetchOlder: () => void;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  if (!lines.length) return null;
  return (
    <div className="border-t border-slate-100 dark:border-slate-800/60">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
        className="flex min-h-11 w-full items-center justify-between px-5 text-[13px] font-medium text-brand-link outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-accent/50 sm:px-6"
        data-testid="ai-usage-activity-toggle"
      >
        {open ? "Hide recent activity" : "See recent activity"}
        <ChevronDown aria-hidden className={cn("h-4 w-4 transition-transform", open && "rotate-180")} />
      </button>
      <div id={id} hidden={!open}>
        {open && (
          <div className="space-y-4 px-5 pb-5 pt-2 text-sm sm:px-6" data-testid="ai-usage-activity">
            {aiActivityDays(lines).map(({ day, lines: of }) => (
              <section key={of[0].at}>
                <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400">{day}</h3>
                <ul className="divide-y divide-slate-100 dark:divide-slate-800/60">
                  {of.map((line, i) => (
                    <li key={`${line.at}-${i}`} className="flex items-center gap-3 py-2.5" data-testid="ai-usage-line">
                      <Swatch use={line.use} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-slate-900 dark:text-slate-100">{USES[line.use].one}</span>
                        <span className="block truncate text-xs text-slate-500 dark:text-slate-400">
                          {clock(line.at)}
                          {line.use === "paper" && (line.scheduled ? " · On your schedule" : " · Printed by you")}
                        </span>
                      </span>
                      <span className="shrink-0 tabular-nums text-slate-700 dark:text-slate-200">
                        {formatTokens(line.tokens)}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
            {hasOlder && (
              <Button variant="outline" size="sm" onClick={fetchOlder} disabled={isFetchingOlder}>
                {isFetchingOlder && <Loader2 className="h-4 w-4 animate-spin" />} Show older
              </Button>
            )}
            <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              Only Brainstorm AI is counted here. What you do on your own AI key isn't.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
