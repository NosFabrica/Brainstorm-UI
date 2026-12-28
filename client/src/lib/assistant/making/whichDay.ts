/**
 * "Next Friday", said on a Wednesday: to some the one in two days, to others the one after. Told to
 * ask, a model takes one or the other without a word, so whether it has to be asked is worked out
 * here, and the question is put to the person as it is.
 *
 * Only the words are read, and only English ones: said any other way, the day is the model's to
 * work out, and the draft names it.
 */
import type { AgentMessage } from "@/lib/assistant/types";

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const NEXT = /\bnext\s+(sun|mon|tue|wed|thu|fri|sat)(?:s|r|rs|nes|ur)?(?:day)?\b/gi;
const MONTH =
  "(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
/** Which day, said so that there is only one it could be. */
const SETTLES = new RegExp(
  `\\b(?:\\d{1,2}(?:st|nd|rd|th)|${MONTH}\\.?\\s+\\d{1,2}|\\d{1,2}\\s+${MONTH}|\\d{4}-\\d{2}-\\d{2}|\\d{1,2}/\\d{1,2}|(?:this|coming)\\s+(?:sun|mon|tue|wed|thu|fri|sat)[a-z]*|today|tomorrow|week after)\\b`,
  "i",
);

const asksWhich = (weekday: string) => `Which ${weekday} do you mean?`;
/** What the person said, less what went to the model beside it. */
const theirs = (text: string) => text.split("\n\n[")[0];

const plus = (day: string, days: number) =>
  new Date(Date.parse(`${day}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
const named = (day: string) =>
  new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  });

/**
 * What to ask before `day` is taken for the one they mean, written as choices (../choices); null
 * where there is nothing to ask. `today` and `day` are YYYY-MM-DD; `said` is what this turn answers.
 */
export function whichDay(day: string, today: string, said: string, history: AgentMessage[]): string | null {
  const from = new Date(`${today}T12:00:00Z`).getUTCDay();
  // The last they said of it, and whether they have said since which it is, or been asked.
  const spoken = [...history, { role: "user" as const, text: said }];
  const at = spoken.findLastIndex((m) => m.role === "user" && theirs(m.text).search(NEXT) >= 0);
  if (at < 0) return null;
  const words = theirs((spoken[at] as { text: string }).text);
  const short = [...words.matchAll(NEXT)].at(-1)![1].toLowerCase();
  const to = DAYS.findIndex((name) => name.toLowerCase().startsWith(short));
  if (spoken.slice(at).some((m) => m.role === "user" && SETTLES.test(theirs(m.text)))) return null;
  if (spoken.some((m) => m.role === "assistant" && m.text?.includes(asksWhich(DAYS[to])))) return null;

  const ahead = (to - from + 7) % 7;
  // Over a weekend the next one is the next one. Before it, there is one this week and one after.
  const thisWeek = ahead > 0 && (from === 0 || to === 0 || to > from);
  if (!thisWeek) return null;
  const [near, far] = [plus(today, ahead), plus(today, ahead + 7)];
  if (day !== near && day !== far) return null;
  return `${asksWhich(DAYS[to])}\n1. ${named(near)}: this week\n2. ${named(far)}: the week after`;
}
