/** What asking the server for a score run came to. Only `queued` means a run is on its way. */
export type ScoringStart =
  | { status: "queued" }
  /** The server hasn't the follow list yet; the Scheduler starts the run once it has. */
  | { status: "followsNotReady" }
  /** A run was started recently (403). */
  | { status: "tooRecent" }
  /** The per-IP limiter (429): a few minutes' wait. */
  | { status: "rateLimited" }
  /** The tier's manual-run quota (429): resets in days, at `resetsAt` when the server said. */
  | { status: "quotaReached"; message: string; resetsAt: Date | null }
  | { status: "failed"; message: string };

/** Whether a 429's server message is the manual-run quota rather than the limiter. */
export const isManualQuota = (message: string) => /quota/i.test(message);

/** A manual-quota 429's start, its reset read off the server's "Resets at <ISO>". */
export function quotaReached(message: string): ScoringStart {
  const at = /Resets at (\S+?)\.?$/.exec(message)?.[1];
  const resetsAt = at ? new Date(at) : null;
  return { status: "quotaReached", message, resetsAt: resetsAt && !isNaN(resetsAt.getTime()) ? resetsAt : null };
}

export interface ScoringNotice {
  title: string;
  description: string;
  variant?: "destructive";
}

export function scoringNotice(start: ScoringStart): ScoringNotice {
  switch (start.status) {
    case "queued":
      return { title: "Your trust scores are calculating", description: "This takes about 5 minutes." };
    case "followsNotReady":
      return { title: "Your follows are still loading", description: "Your scores will start automatically." };
    case "tooRecent":
      return {
        title: "Your scores were calculated recently",
        description: "A calculation started a short while ago. Try again in a little while.",
      };
    case "rateLimited":
      return {
        title: "Too many requests",
        description: "Please wait a few minutes before recalculating.",
      };
    case "quotaReached":
      return {
        title: "Recalculation limit reached",
        description: start.resetsAt
          ? `You can recalculate again on ${start.resetsAt.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}.`
          : start.message,
      };
    case "failed":
      return { variant: "destructive", title: "Couldn't start your scores", description: start.message };
  }
}

/** The toast for a start: a queued run under the caller's title, anything else in `scoringNotice`'s words. */
export function scoringToast(start: ScoringStart, queuedTitle: string): ScoringNotice {
  const notice = scoringNotice(start);
  return start.status === "queued" ? { title: queuedTitle, description: notice.description } : notice;
}

/** For react-query mutations: anything but a queued run is the mutation's error, carrying its notice. */
export class ScoringNotStartedError extends Error {
  constructor(readonly start: Exclude<ScoringStart, { status: "queued" }>) {
    super(scoringNotice(start).description);
  }
}

/** A mutation error's notice when the run simply didn't start; null for any other error. */
export function notStartedNotice(error: unknown): ScoringNotice | null {
  return error instanceof ScoringNotStartedError ? scoringNotice(error.start) : null;
}

/** A start mutation's error toast: a run that only didn't start in its notice's words, anything else under `failedTitle`. */
export function scoringErrorToast(error: unknown, failedTitle: string): ScoringNotice {
  return (
    notStartedNotice(error) ?? {
      variant: "destructive",
      title: failedTitle,
      description:
        (error instanceof Error && error.message) ||
        "We couldn't start the calculation. Wait a moment, then try again.",
    }
  );
}

/** Whether a mutation error is a real failure, not a run that only didn't start. */
export function isScoringFailure(error: unknown): boolean {
  return !(error instanceof ScoringNotStartedError) || error.start.status === "failed";
}
