import { Alert, AlertDescription } from "@/components/ui/alert";
import { isScoringFailure } from "@/lib/scoringStart";

/** A start mutation's error under its button: a real failure in red, a run that only didn't start as a notice. */
export function ScoringStartAlert({ error, testId, className }: { error: Error; testId: string; className?: string }) {
  const failed = isScoringFailure(error);
  return (
    <Alert
      variant={failed ? "destructive" : "default"}
      className={className}
      data-testid={`${testId}-${failed ? "error" : "notice"}`}
    >
      <AlertDescription>{error.message || "Something went wrong. Please try again."}</AlertDescription>
    </Alert>
  );
}
