import { Link } from "wouter";
import { AlertTriangle } from "lucide-react";
import { RowTrouble } from "@/components/frontPage/yourPaper/SettingsList";
import { useAiUsage } from "@/hooks/useAiUsage";
import { aiUsageState, formatAiReset, type AiUsage } from "@/lib/aiUsage";

/** Where the reader sees what their plan's AI has used. */
const AI_USAGE = "/settings?tab=billing";

/** What a plan with little or no Brainstorm AI left means for the next paper; null while there is enough. */
function limitSays(usage: AiUsage): { row: string; full: string } | null {
  switch (aiUsageState(usage)) {
    case "none":
      return {
        row: "Not in your plan",
        full: "Your plan doesn't include Brainstorm AI, so it can't write your paper.",
      };
    case "over": {
      const reset = formatAiReset(usage.resetsAt);
      const day = usage.resetsAt && reset ? new Date(usage.resetsAt) : null;
      return {
        row: day
          ? `Used up until ${day.toLocaleDateString(undefined, { month: "long", day: "numeric" })}`
          : "Used up for now",
        full: `You've used the Brainstorm AI in your plan. It can write your next paper ${reset ? `after ${reset}` : "once more is free"}.`,
      };
    }
    case "near":
      return {
        row: "Almost used up",
        full: "You've used most of the Brainstorm AI in your plan, so your next paper may not print.",
      };
    case "under":
    case "uncapped":
      return null;
  }
}

/**
 * Said where Brainstorm AI writes the reader's paper, once their plan has little or none of it
 * left: the service can't tell them (it has nowhere to write why a morning was skipped), so a
 * paper that didn't come would only read as missed. From the same usage the meter in
 * Settings › Billing shows.
 */
export function PlanLimit({ row = false }: { row?: boolean }) {
  const { usage } = useAiUsage();
  const says = usage && limitSays(usage);
  if (!says) return null;
  if (row) return <RowTrouble testId="front-page-row-limit">{says.row}</RowTrouble>;
  return (
    <p className="flex items-start gap-1.5 text-sm text-foreground" data-testid="front-page-schedule-limit">
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
      <span>
        {says.full}{" "}
        <Link href={AI_USAGE} className="font-medium text-brand-primary underline dark:text-brand-link">
          See your usage
        </Link>
      </span>
    </p>
  );
}
