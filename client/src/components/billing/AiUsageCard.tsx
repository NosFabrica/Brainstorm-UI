import { Loader2 } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Chip } from "@/components/ui/chip";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { AiUsageActivity, AiUsageParts, AiUsageSplitBar } from "@/components/billing/AiUsageSplit";
import { useAiActivity, useAiUsage } from "@/hooks/useAiUsage";
import {
  aiUsagePercent,
  aiUsageState,
  formatAiReset,
  formatAiWindow,
  formatTokens,
  papersLeft,
  type AiUsageState,
} from "@/lib/aiUsage";
import { tone, type Tone } from "@/lib/tones";

const CHIP: Partial<Record<AiUsageState, { tone: Tone; label: string }>> = {
  near: { tone: "warning", label: "Almost used" },
  over: { tone: "danger", label: "Limit reached" },
  none: { tone: "neutral", label: "Not included" },
};

const BAR: Record<"under" | "near" | "over", Tone> = { under: "brand", near: "warning", over: "danger" };

/**
 * The AI usage meter, under the plan in Settings › Billing: the tokens the AI
 * features (the Observer's writing, the chat, help with a post) have used for this reader in their
 * Policy's rolling window, against the Policy's limit.
 *
 * Everything shown is the server's (`GET /user/aiUsage`): used, limit, window
 * and, at the limit, when enough has aged out to allow more. Where the server
 * also says what they went on (brainstorm_server#228), the meter is split by it
 * and recent activity is a press away; until then it is the total alone. The card is not
 * shown at all on a server without the AI gateway, nor without a Session (the
 * billing card above already offers to reconnect).
 */
export function AiUsageCard() {
  const { usage, available, isLoading, isError, isFetching, refetch } = useAiUsage();
  if (!available || (usage === null && !isLoading && !isError)) return null;

  return (
    <Card className="overflow-hidden" data-testid="settings-ai-usage-card">
      <div className="flex items-center gap-2.5 border-b border-slate-100 px-5 pb-4 pt-5 dark:border-slate-800/60 sm:px-6 sm:pt-6">
        <h2
          className="text-base font-bold tracking-tight text-slate-900 dark:text-slate-100"
          style={{ fontFamily: "var(--font-display)" }}
        >
          AI usage
        </h2>
        {usage && CHIP[aiUsageState(usage)] && (
          <Chip tone={CHIP[aiUsageState(usage)]!.tone} size="sm" data-testid="ai-usage-status">
            {CHIP[aiUsageState(usage)]!.label}
          </Chip>
        )}
      </div>

      {usage === null ? (
        <div className="px-5 py-5 text-sm text-slate-500 dark:text-slate-400 sm:px-6" data-testid="ai-usage-unknown">
          {isLoading ? (
            <span className="inline-flex items-center gap-2">
              <Loader2 className="h-4 w-4 animate-spin" /> Checking your AI usage…
            </span>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span>Couldn't check your AI usage right now.</span>
              {/* Asked again, it says so: the failed read's status stays until the new one answers. */}
              <Button
                variant="outline"
                size="sm"
                onClick={() => refetch()}
                disabled={isFetching}
                data-testid="ai-usage-retry"
              >
                {isFetching ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" /> Checking…
                  </>
                ) : (
                  "Try again"
                )}
              </Button>
            </div>
          )}
        </div>
      ) : (
        <AiUsageBody usage={usage} />
      )}
    </Card>
  );
}

function AiUsageBody({ usage }: { usage: NonNullable<ReturnType<typeof useAiUsage>["usage"]> }) {
  const state = aiUsageState(usage);
  const percent = aiUsagePercent(usage);
  const windowLabel = formatAiWindow(usage.windowSeconds);
  const reset = formatAiReset(usage.resetsAt);
  const plan = usage.policy ?? "your plan";
  const { split } = usage;
  const activity = useAiActivity(!!split?.length);

  if (state === "none") {
    return (
      <p className="px-5 py-5 text-sm text-slate-500 dark:text-slate-400 sm:px-6" data-testid="ai-usage-none">
        AI features aren't part of {plan}.
      </p>
    );
  }

  const more = papersLeft(usage, activity.lines);
  const room =
    more === null
      ? ""
      : more === 0
        ? "There may not be enough left for another paper. "
        : `Enough left for about ${formatTokens(more)} more paper${more === 1 ? "" : "s"}. `;

  return (
    <>
      <div className="space-y-3 px-5 py-5 text-sm sm:px-6">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <span className="tabular-nums text-slate-900 dark:text-slate-100" data-testid="ai-usage-used">
            <span className="font-semibold">{formatTokens(usage.usedTokens)}</span>
            {usage.limitTokens === null ? " tokens" : ` of ${formatTokens(usage.limitTokens)} tokens`}
          </span>
          <span className="text-slate-500 dark:text-slate-400" data-testid="ai-usage-window">
            last {windowLabel}
          </span>
        </div>
        {split ? (
          <>
            <AiUsageSplitBar split={split} limit={usage.limitTokens} />
            <AiUsageParts split={split} />
          </>
        ) : (
          percent !== null &&
          state !== "uncapped" && (
            <Progress
              value={percent}
              className="h-2 bg-slate-100 dark:bg-slate-800"
              indicatorClassName={tone(BAR[state]).dot}
              aria-label="AI tokens used"
              data-testid="ai-usage-meter"
            />
          )
        )}
        <p className="text-[13px] leading-relaxed text-slate-500 dark:text-slate-400" data-testid="ai-usage-note">
          {state === "uncapped"
            ? `No limit on ${plan}.`
            : state === "over"
              ? reset
                ? `You've used ${plan}'s AI allowance. You'll get more from ${reset}.`
                : `You've used ${plan}'s AI allowance.`
              : split && !split.length
                ? "Printing a paper or chatting with Brainstorm uses tokens. You'll see where they go here."
                : `${room}Tokens you use count for ${windowLabel}, then you get them back.`}
        </p>
      </div>
      {!!split?.length && <AiUsageActivity {...activity} />}
    </>
  );
}
