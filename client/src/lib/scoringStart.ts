/** What asking the server for a score run came to. Only `queued` means a run is on its way. */
export type ScoringStart =
  | { status: "queued" }
  /** The server hasn't the follow list yet; the Scheduler starts the run once it has. */
  | { status: "followsNotReady" }
  /** A run was started recently (403). */
  | { status: "tooRecent" }
  | { status: "rateLimited" }
  | { status: "failed"; message: string };

export interface ScoringNotice {
  title: string;
  description: string;
  variant?: "destructive";
}

export function scoringNotice(start: ScoringStart): ScoringNotice {
  switch (start.status) {
    case "queued":
      return { title: "Your trust scores are calculating", description: "Calculating — about 5 minutes." };
    case "followsNotReady":
      return { title: "Your follows are on their way", description: "Your scores will start automatically." };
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
    case "failed":
      return { variant: "destructive", title: "Couldn't start your scores", description: start.message };
  }
}

/** For react-query mutations: anything but a queued run is the mutation's error, carrying its notice. */
export class ScoringNotStartedError extends Error {
  constructor(readonly start: Exclude<ScoringStart, { status: "queued" }>) {
    super(scoringNotice(start).description);
  }
}
