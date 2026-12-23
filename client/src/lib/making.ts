/**
 * The event a drafted calendar event (NIP-52) or poll (NIP-88) becomes when the reader publishes it,
 * and what stands in the way of that. Days and times are kept as they were said, on the clock of the
 * place they are for: which instant that is, and every tag, is worked out here and never by a model.
 *
 * Pure: whoever calls says when it is now, and which relays a poll's votes should go to.
 */
import { zonedInstant, zoneOffset } from "@/lib/scheduledTasks";
import { MAX_POLL_RELAYS, POLL_KIND } from "@/lib/polls";

/** A moment as people say it: a day (`2026-12-25`) and a time (`19:00`), on the clock of a zone (`Europe/Lisbon`). */
export interface ClockTime {
  date: string;
  time: string;
  zone: string;
}

/** A calendar event; its title is the draft's text. */
export interface EventPlan {
  what: "event";
  date: string;
  /** None: it is all day. Empty: it is still to be said. */
  time?: string;
  /** Its last day, itself included, where it goes on past the first. */
  endDate?: string;
  endTime?: string;
  zone: string;
  place?: string;
  about?: string;
}

/** A poll; its question is the draft's text. */
export interface PollPlan {
  what: "poll";
  options: string[];
  /** Whether a voter may pick more than one. */
  many?: boolean;
  /** None: it stays open. */
  closes?: ClockTime;
}

export type Making = EventPlan | PollPlan;
/** An event or a poll as it is drafted. */
export interface MadeWords {
  text: string;
  makes: Making;
}

export const ANSWERS_MOST = 10;
/** Days an event is tagged as on (`D`), at most. */
const DAYS_TAGGED = 60;
const DAY = 86_400;

/** The numbers of a day that there is: null for `2026-02-30`, and for words. */
function dayOf(date: string | undefined): [number, number, number] | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date ?? "");
  if (!m) return null;
  const [y, mo, d] = m.slice(1).map(Number);
  const day = new Date(Date.UTC(y, mo - 1, d));
  return day.getUTCMonth() === mo - 1 && day.getUTCDate() === d ? [y, mo, d] : null;
}
export const isDay = (date: string) => !!dayOf(date);
export const isTime = (time: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(time);
export function isZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone });
    return !!zone;
  } catch {
    return false;
  }
}

const daysOn = (date: string, days: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY * 1000).toISOString().slice(0, 10);

/** The second a day and a time name; null where they name none. */
function instantOf({ date, time, zone }: ClockTime): number | null {
  const day = dayOf(date);
  if (!day || !isTime(time) || !isZone(zone)) return null;
  const [hh, mm] = time.split(":").map(Number);
  return Math.floor(zonedInstant(...day, hh, mm, zone) / 1000);
}

/** When an event with a time starts and ends. Ending earlier in the day than it starts, it ends the next day. */
function spanOf(e: EventPlan): { start: number; end?: number } | null {
  if (!e.time) return null;
  const start = instantOf({ date: e.date, time: e.time, zone: e.zone });
  if (start === null) return null;
  if (!e.endTime) return { start };
  const endOn = (date: string) => instantOf({ date, time: e.endTime!, zone: e.zone }) ?? undefined;
  const end = endOn(e.endDate || e.date);
  return { start, end: !e.endDate && end !== undefined && end <= start ? endOn(daysOn(e.date, 1)) : end };
}

const answersOf = (poll: PollPlan) => poll.options.map((o) => o.trim()).filter(Boolean);

/** The day it is at `now`, on the clock of `zone`. */
export const dayAt = (now: number, zone: string) =>
  new Date(now * 1000 + zoneOffset(now * 1000, zone)).toISOString().slice(0, 10);

/** Why it can't be published yet, in words for the reader; null where it can. `now` is in seconds. */
export function problemWith({ text, makes }: MadeWords, now: number): string | null {
  if (makes.what === "poll") {
    const answers = answersOf(makes);
    if (!text.trim()) return "Give it a question.";
    if (answers.length < 2) return "Give it at least two answers.";
    if (answers.length > ANSWERS_MOST) return "Ten answers is the most.";
    if (new Set(answers.map((a) => a.toLocaleLowerCase())).size < answers.length)
      return "Two of its answers are the same.";
    if (!makes.closes) return null;
    const closes = instantOf(makes.closes);
    if (closes === null) return "Say when it closes, or let it stay open.";
    return closes <= now ? "It would close before it opens. Pick a later time." : null;
  }
  if (!text.trim()) return "Give it a title.";
  if (!isDay(makes.date) || !isZone(makes.zone)) return "Say which day it is.";
  if (makes.endDate && (!isDay(makes.endDate) || makes.endDate < makes.date)) return "It ends before it starts.";
  if (makes.time === undefined)
    return (makes.endDate ?? makes.date) < dayAt(now, makes.zone) ? "That day is already past." : null;
  const span = spanOf(makes);
  if (!span) return "Say what time it starts.";
  if (span.end !== undefined && span.end <= span.start) return "It ends before it starts.";
  return (span.end ?? span.start) <= now ? "That time is already past." : null;
}

/** What is signed. `id` stays the draft's, so an event sent twice is one event. Throws where it isn't ready. */
export function madeTemplate(
  post: MadeWords,
  { id, now, relays }: { id: string; now: number; relays: string[] },
): { kind: number; content: string; tags: string[][] } {
  const why = problemWith(post, now);
  if (why) throw new Error(why);
  const { makes } = post;
  const text = post.text.trim();
  if (makes.what === "poll")
    return {
      kind: POLL_KIND,
      content: text,
      tags: [
        ...answersOf(makes).map((label, i) => ["option", String(i), label]),
        ...relays.slice(0, MAX_POLL_RELAYS).map((url) => ["relay", url]),
        ["polltype", makes.many ? "multiplechoice" : "singlechoice"],
        ...(makes.closes ? [["endsAt", String(instantOf(makes.closes))]] : []),
      ],
    };
  const span = spanOf(makes);
  const place = makes.place?.trim();
  const rest = place ? [["location", place]] : [];
  const about = makes.about?.trim() ?? "";
  const head = [
    ["d", id],
    ["title", text],
  ];
  if (!span)
    return {
      kind: 31922,
      content: about,
      tags: [
        ...head,
        ["start", makes.date],
        ...(makes.endDate && makes.endDate > makes.date ? [["end", daysOn(makes.endDate, 1)]] : []),
        ...rest,
      ],
    };
  const { start, end } = span;
  const first = Math.floor(start / DAY);
  // Its end is when it is over, not part of it: one that ends at midnight isn't on the next day.
  const last = Math.min(Math.floor(((end ?? start + 1) - 1) / DAY), first + DAYS_TAGGED - 1);
  return {
    kind: 31923,
    content: about,
    tags: [
      ...head,
      ["start", String(start)],
      ...(end !== undefined ? [["end", String(end)]] : []),
      ["start_tzid", makes.zone],
      ...Array.from({ length: last - first + 1 }, (_, i) => ["D", String(first + i)]),
      ...rest,
    ],
  };
}

const plain = (said: string) => said.replace(/[\u202f\u00a0]/g, " ");
const dayWords = (at: number, zone: string, locale?: string) =>
  plain(
    new Date(at * 1000).toLocaleDateString(locale, {
      weekday: "short",
      month: "short",
      day: "numeric",
      year: "numeric",
      timeZone: zone,
    }),
  );
const timeWords = (at: number, zone: string, locale?: string) =>
  plain(new Date(at * 1000).toLocaleTimeString(locale, { hour: "numeric", minute: "2-digit", timeZone: zone }));
const bothWords = (at: number, zone: string, locale?: string) =>
  `${dayWords(at, zone, locale)}, ${timeWords(at, zone, locale)}`;

/** Whether a draft is an event or a poll, and not a post. */
export const isMade = <T extends { makes?: Making }>(draft: T): draft is T & { makes: Making } => !!draft.makes;

/** A zone by its town: "Lisbon". */
export const zoneName = (zone: string) => zone.split("/").at(-1)!.replace(/_/g, " ");

/** When an event is, in words, and what that is for a reader whose clock (`mine`) says otherwise. */
export function whenOf(e: EventPlan, mine: string, locale?: string): { when: string; yours?: string } {
  const span = spanOf(e);
  if (!span) {
    if (!isDay(e.date) || e.time !== undefined) return { when: "" };
    const day = (date: string) => dayWords(Date.parse(`${date}T12:00:00Z`) / 1000, "UTC", locale);
    const last = e.endDate && isDay(e.endDate) && e.endDate > e.date ? ` to ${day(e.endDate)}` : "";
    return { when: `${day(e.date)}${last}, all day` };
  }
  const { start, end } = span;
  const till =
    end === undefined
      ? ""
      : ` to ${end - start < DAY ? timeWords(end, e.zone, locale) : bothWords(end, e.zone, locale)}`;
  const when = `${bothWords(start, e.zone, locale)}${till}`;
  // By what the clocks say then, not the zones' names: Lisbon and London are one time.
  if (zoneOffset(start * 1000, mine) === zoneOffset(start * 1000, e.zone)) return { when };
  return {
    when: `${when}, ${zoneName(e.zone)} time`,
    yours: `${bothWords(start, mine, locale)} your time`,
  };
}

/** When a poll closes, in words. */
export function closesOf({ closes }: PollPlan, mine: string, locale?: string): string {
  if (!closes) return "Stays open";
  const at = instantOf(closes);
  return at === null ? "" : `Closes ${bothWords(at, mine, locale)}`;
}

/** The zone of the reader's own clock. */
export const myZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
