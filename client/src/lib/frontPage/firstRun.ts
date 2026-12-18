/**
 * The first-run questions (pages/FrontPagePage's `FirstRun`): what a new reader answers
 * before their first paper, and the one edit that writes all of it to their schedule, so
 * founding a paper is one signature, not one a question.
 */
import {
  WEEKDAYS,
  formatTimeOfDay,
  readTask,
  setEnabled,
  setRunner,
  setSimpleSchedule,
  type LocalSimple,
  type TaskTags,
} from "@/lib/scheduledTasks";
import { HOUSE_NAME } from "@/lib/houseModel";
import { withHouseKey, withObserverPlace, withObserverPublishing } from "@/lib/frontPage/observerSchedule";
import type { ObserverPlace } from "@/lib/frontPage/place";
import {
  TEAMS_TAG,
  TOPICS_TAG,
  withObserverList,
  withObserverMasthead,
  withObserverMotto,
} from "@/lib/frontPage/readerSettings";

/** What turning the morning paper on from nothing schedules: every morning at six, on the reader's clock. */
export const FIRST_MORNING: LocalSimple = { time: "06:00", days: [...WEEKDAYS] };

/**
 * Who prints: the reader's Brainstorm Assistant every morning, whichever of their own
 * devices has printing on every morning, or nobody until they press Print.
 */
export type FirstRunPrinter = "assistant" | "devices" | "ask";

/** Who writes what the Assistant prints: Brainstorm AI, or a model the reader gives it a key for. */
export type FirstRunWriter = "house" | "own";

export interface FirstRunAnswers {
  place: ObserverPlace | null;
  teams: string[];
  topics: string[];
  printer: FirstRunPrinter;
  /** Read only when the Assistant prints. */
  writer: FirstRunWriter;
  /** `HH:MM`, on the reader's own clock. Unused when they print only when they ask. */
  time: string;
  publish: boolean;
  /** The paper's own name; blank keeps the standing one. */
  name: string;
  /** The reader's own line under it; blank leaves the paper to write its own. */
  motto: string;
}

/** Nothing answered: no morning scheduled, publishing as the app has it by default. */
export const FIRST_ANSWERS: FirstRunAnswers = {
  place: null,
  teams: [],
  topics: [],
  printer: "ask",
  writer: "own",
  time: FIRST_MORNING.time,
  publish: true,
  name: "",
  motto: "",
};

/**
 * `tags` with the answers in them. An answer left empty writes nothing, so a reader who
 * skipped every question and prints only when asked gets the same tags back, and no event.
 *
 * A morning is scheduled only where there is none: a `cron` already there was set on
 * another device since the page looked, and it, its switch and its printer stay as they are.
 * `noticeSeen`: the reader has already said yes to a public Observer, so publishing needs no
 * second asking. Throws a RangeError for a time that isn't one.
 */
export function withFirstRunAnswers(
  tags: TaskTags,
  answers: FirstRunAnswers,
  at: { assistant: string | null; zone: string; now: number; noticeSeen: boolean },
): TaskTags {
  let out = tags;
  if (answers.place) out = withObserverPlace(out, answers.place);
  if (answers.teams.length) out = withObserverList(out, TEAMS_TAG, answers.teams);
  if (answers.topics.length) out = withObserverList(out, TOPICS_TAG, answers.topics);
  if (answers.name.trim()) out = withObserverMasthead(out, answers.name);
  if (answers.motto.trim()) out = withObserverMotto(out, answers.motto);
  if (!answers.publish) out = withObserverPublishing(out, { publish: false, noticeSeen: false });
  else if (at.noticeSeen) out = withObserverPublishing(out, { publish: true, noticeSeen: true });
  if (answers.printer !== "ask" && readTask(out).cron === null) {
    out = setEnabled(out, true, at.now);
    out = setSimpleSchedule(out, { time: answers.time, days: FIRST_MORNING.days }, at.zone, at.now);
    if (answers.printer === "assistant" && at.assistant) {
      out = setRunner(out, at.assistant, at.now);
      // By name, never by leaving the key out: the service can't tell that from a key it waits for (ADR 0014).
      if (answers.writer === "house") out = withHouseKey(out);
    }
  }
  return out;
}

/** One line saying when the paper prints, who prints it, and who writes it where Brainstorm AI does. */
export function firstRunSummary(
  answers: Pick<FirstRunAnswers, "printer" | "writer" | "time">,
  locale?: string,
): string {
  if (answers.printer === "ask") return "It prints when you press Print.";
  const who = answers.printer === "assistant" ? "your Assistant" : "your devices";
  const writes = answers.printer === "assistant" && answers.writer === "house" ? `written by ${HOUSE_NAME} and ` : "";
  return `Every morning at ${formatTimeOfDay(answers.time, locale)}, ${writes}printed by ${who}.`;
}
