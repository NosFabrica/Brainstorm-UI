/**
 * Settings › Profile: the way to /setup while anything is left there. The menu counts only the
 * steps they need, so the optional ones are counted here, quietly, and nowhere else.
 */
import { ChevronRight, ListChecks } from "lucide-react";
import { Link } from "wouter";
import { Card } from "@/components/ui/card";
import { Chip } from "@/components/ui/chip";
import { useFinishSetup } from "@/hooks/useFinishSetup";

export function SetupLeftCard() {
  const { remaining, optionalRemaining } = useFinishSetup();
  const left = remaining || optionalRemaining;
  if (!left) return null;
  return (
    <Card asChild interactive>
      <Link
        href="/setup"
        className="flex items-center gap-3 px-5 py-4 text-sm font-semibold text-slate-900 dark:text-slate-100"
        data-testid="settings-account-setup"
      >
        <ListChecks className="h-4 w-4 shrink-0 text-brand-deep" aria-hidden />
        <span className="min-w-0 flex-1">Account setup</span>
        <Chip tone={remaining ? "amber" : "slate"} size="sm" className="tabular-nums">
          {left} {remaining ? "" : "optional "}
          {left === 1 ? "step" : "steps"}
          {remaining ? " left" : ""}
        </Chip>
        <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" aria-hidden />
      </Link>
    </Card>
  );
}
