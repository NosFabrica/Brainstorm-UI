import { useId } from "react";
import { Check, Loader2, Lock, Newspaper } from "lucide-react";
import { BrainLogo } from "@/components/BrainLogo";
import { Button } from "@/components/ui/button";
import { formatClock, formatNext, nextRunAt, type ScheduledTask } from "@/lib/scheduledTasks";

/** When the reader's Assistant prints next, where that can be told; no time while their schedule is locked. */
export function assistantPrintsNext(schedule: ScheduledTask | null, now: number): string | null {
  if (!schedule) return "Your Assistant prints on your schedule.";
  if (!schedule.enabled || schedule.cron === null) return null;
  const next = nextRunAt(schedule, now);
  return next === null ? null : `Your Assistant prints the next one ${formatNext(next, now)}.`;
}

/** Where today's paper stands, in one line: printed, printing, or not yet, and what was missed. */
export function PaperStatus({
  printed,
  busy,
  missed,
  next,
  onOpen,
}: {
  /** Today's paper: when it was printed, where that is known; null while there is none. */
  printed: { at?: number } | null;
  busy: boolean;
  /** The morning paper that never came (`missedSays`). */
  missed: string | null;
  /** Who prints the next one, and when, while it isn't the reader. */
  next: string | null;
  /** Reads today's paper, where it isn't already the one in view. */
  onOpen?: () => void;
}) {
  const at = printed?.at !== undefined ? formatClock(printed.at * 1000) : null;
  const says = printed
    ? missed
      ? `Printed today${at ? ` at ${at}` : ""}. ${missed}`
      : `Today's paper is ready.${at ? ` Printed at ${at}.` : ""}`
    : ["No paper yet today.", missed, next].filter(Boolean).join(" ");
  return (
    <div className="flex items-start gap-2 text-sm text-foreground" role="status" data-testid="front-page-status">
      {busy ? (
        <Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin text-muted-foreground" aria-hidden="true" />
      ) : printed ? (
        <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
      ) : (
        <Newspaper className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      )}
      <span className="min-w-0 flex-1">{busy ? "Your paper is being printed." : says}</span>
      {printed && !busy && onOpen && (
        <Button
          variant="ghost"
          size="sm"
          className="-my-1 h-7 shrink-0 px-2"
          onClick={onOpen}
          aria-label="Open today's paper"
          data-testid="front-page-printed-today-open"
        >
          Open
        </Button>
      )}
    </div>
  );
}

/** Print, on this device. It waits while the paper's settings are being read. */
export function PrintButton({
  busy,
  opening,
  canPrint,
  again,
  printRef,
  onPrint,
}: {
  busy: boolean;
  /** The paper's settings are being read. */
  opening: boolean;
  canPrint: boolean;
  /** Today's paper exists: this prints it again. */
  again: boolean;
  printRef: React.Ref<HTMLButtonElement>;
  onPrint: () => void;
}) {
  const waits = busy || opening;
  return (
    <Button
      ref={printRef}
      size="lg"
      className="w-full"
      onClick={onPrint}
      disabled={waits || !canPrint}
      data-testid="front-page-print"
    >
      {waits ? (
        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
      ) : (
        // Brainstorm's own mark, not a generic "AI" sparkle.
        <span aria-hidden className="mr-2 flex">
          <BrainLogo size={16} mono />
        </span>
      )}
      {opening && !busy ? "Opening your paper's settings" : again ? "Print again" : "Print today's paper"}
    </Button>
  );
}

/**
 * The paper's settings, still closed: the account is locked here and nobody has asked yet, or the
 * signer didn't answer. The way to open them, and a paper without them for a reader who would
 * rather not. A print can't use settings it can't read (services/printJob).
 */
export function LockedSettings({
  failed,
  printRef,
  onOpen,
  onPrint,
}: {
  /** The signer didn't answer, rather than wasn't asked. */
  failed: boolean;
  printRef: React.Ref<HTMLButtonElement>;
  onOpen: () => void;
  /** Prints without them; none while a print couldn't start. */
  onPrint?: () => void;
}) {
  const id = useId();
  return (
    <div className="space-y-3 rounded-xl border border-border p-4 text-center" data-testid="front-page-settings-closed">
      <Lock className="mx-auto h-5 w-5 text-muted-foreground" aria-hidden="true" />
      <p className="text-sm text-foreground">
        {failed
          ? "Your paper's settings didn't open."
          : "Your account is locked on this device, and your paper's settings with it."}
      </p>
      <Button ref={printRef} size="lg" className="w-full" onClick={onOpen}>
        {failed ? "Try again" : "Open settings"}
      </Button>
      {onPrint && (
        <div className="space-y-1">
          <Button
            size="sm"
            variant="ghost"
            className="w-full"
            onClick={onPrint}
            aria-describedby={id}
            data-testid="front-page-print-without"
          >
            Print without them
          </Button>
          <p id={id} className="text-xs text-muted-foreground">
            That paper won't have the name, look, topics or teams you chose.
          </p>
        </div>
      )}
    </div>
  );
}
