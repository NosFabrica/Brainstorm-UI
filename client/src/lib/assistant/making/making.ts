/**
 * The making capability: drafting a calendar event (`draft_event`) or a poll (`draft_poll`) for the
 * person to read over, change and publish under their own name. Nothing here publishes: a draft is
 * handed back in the turn's `made`, held and published as a post is (components/items/assistant/making).
 *
 * The model says days and times as the person did; which instant they are, and every tag, is
 * lib/making's to work out. What it is told back names the weekday, so a wrong one is noticed.
 */
import { DRAFTED } from "@/lib/assistant/claims";
import { whichDay } from "@/lib/assistant/making/whichDay";
import type { CapabilityModule, MadeDraft, ToolSpec } from "@/lib/assistant/types";
import {
  ANSWERS_MOST,
  closesOf,
  dayAt,
  isDay,
  isTime,
  isZone,
  problemWith,
  whenOf,
  type EventPlan,
  type MadeWords,
  type Making,
  type PollPlan,
} from "@/lib/making";

export const DRAFT_EVENT = "draft_event";
export const DRAFT_POLL = "draft_poll";

/** What the chat may make besides posts, and what it takes to. */
export interface MakingBench {
  /** Which are switched on. */
  allows: Record<Making["what"], boolean>;
  /** The zone of the person's own clock. */
  zone: string;
  /** The time, in seconds. */
  now: () => number;
  /** A draft from earlier in the conversation, as it stands now. */
  held: (key: string) => { text: string; makes?: Making } | undefined;
}

/** How long a poll is open, where nobody says. */
const OPEN_FOR = 7 * 86_400;

const replaces = {
  type: "string",
  description: "The id of one drafted earlier that this changes. Give only what changes; the rest stays.",
};

const eventTool: ToolSpec = {
  name: DRAFT_EVENT,
  description:
    "Draft a calendar event for the person to publish under their own name. Reports drafted, with the draft's id and when it is, or what is missing. Drafting publishes nothing: they read it over, can change it, and publish it.",
  inputSchema: {
    type: "object",
    properties: {
      title: { type: "string" },
      date: { type: "string", description: "The day it is, or starts: YYYY-MM-DD." },
      time: { type: "string", description: "When it starts, 24-hour HH:MM. Leave out only for all day." },
      end_date: { type: "string", description: "Its last day, when it goes on past the first: YYYY-MM-DD." },
      end_time: { type: "string", description: "When it ends, HH:MM." },
      zone: {
        type: "string",
        description:
          "The IANA time zone of the place, like Europe/Lisbon, worked out from its town. Needed with a place and a time. Leave out online: it is then on the person's own.",
      },
      place: { type: "string", description: "Where, as people would read it, or a link to join." },
      about: { type: "string", description: "What it is and what to know, in a few sentences." },
      replaces,
    },
    additionalProperties: false,
  },
};

const pollTool: ToolSpec = {
  name: DRAFT_POLL,
  description:
    "Draft a poll for the person to publish under their own name. Reports drafted, with the draft's id and when it closes, or what is missing. Drafting publishes nothing: they read it over, can change it, and publish it.",
  inputSchema: {
    type: "object",
    properties: {
      question: { type: "string" },
      answers: {
        type: "array",
        items: { type: "string" },
        description: `Two to ${ANSWERS_MOST} short answers, in order.`,
      },
      many: { type: "boolean", description: "True when people may pick more than one." },
      closes: {
        type: "string",
        description: "When voting ends, on the person's clock: YYYY-MM-DDTHH:MM, or never. Left out, in a week.",
      },
      replaces,
    },
    additionalProperties: false,
  },
};

const problem = (message: string) => ({ status: "problems", message: `Nothing was drafted: ${message}` });

/** What a field says: undefined where it isn't given, so what was there stays. */
const given = (value: unknown): string | undefined => (typeof value === "string" ? value.trim() : undefined);
/** A plan less what is empty in it. */
function trimmed<T extends object>(plan: T): T {
  return Object.fromEntries(Object.entries(plan).filter(([, v]) => v !== undefined && v !== "" && v !== false)) as T;
}

export const making: CapabilityModule = {
  id: "making",
  open: (deps, turn) => {
    const bench = deps.making;
    if (!bench) return null;
    const { allows, zone, now } = bench;
    const drafted: MadeDraft[] = [];
    /** Which of two days they mean, where that is to be asked before anything is drafted. */
    let asks: string | null = null;
    const askWhich = (day: string | undefined) => {
      asks ??= day && isDay(day) ? whichDay(day, dayAt(now(), zone), turn.said, turn.history) : null;
      return asks && problem("they were asked which day they mean. Draft it with the one they say.");
    };

    /** The draft being changed, where it is one of this kind. */
    const beforeOf = <W extends Making["what"]>(key: string | undefined, what: W) => {
      if (!key) return undefined;
      const was = drafted.find((d) => d.key === key) ?? bench.held(key);
      return was?.makes?.what === what
        ? { key, text: was.text, makes: was.makes as Extract<Making, { what: W }> }
        : undefined;
    };

    const put = (key: string, words: MadeWords, said: Record<string, unknown>) => {
      const why = problemWith(words, now());
      if (why) return problem(`${why} Ask them, if they haven't said. Today is ${today()}.`);
      const at = drafted.findIndex((d) => d.key === key);
      if (at >= 0) drafted.splice(at, 1);
      drafted.push({ key, ...words, ...(turn.mine.posts.length > 0 && { voiced: true }) });
      return { status: "drafted", id: key, ...said, published: false };
    };

    const event = (input: Record<string, unknown>) => {
      const before = beforeOf(given(input.replaces), "event");
      const was: Partial<EventPlan> = before?.makes ?? {};
      const makes = trimmed<EventPlan>({
        what: "event",
        date: given(input.date) ?? was.date ?? "",
        time: given(input.time) ?? was.time,
        endDate: given(input.end_date) ?? was.endDate,
        endTime: given(input.end_time) ?? was.endTime,
        zone: given(input.zone) || was.zone || zone,
        place: given(input.place) ?? was.place,
        about: given(input.about) ?? was.about,
      });
      if (!makes.date) return problem("say which day it is. Ask them, if they haven't said.");
      for (const day of [makes.date, makes.endDate])
        if (day && !isDay(day)) return problem(`${day} isn't a day. Give it as YYYY-MM-DD.`);
      const which = askWhich(given(input.date));
      if (which) return which;
      for (const time of [makes.time, makes.endTime])
        if (time && !isTime(time)) return problem(`${time} isn't a 24-hour time. Give it as HH:MM, like 19:00.`);
      // Held somewhere, whose clock it is on is asked for, not taken to be the person's: a model that
      // was only told their zone still drafted 7pm in Lisbon on it.
      const moved = given(input.place) && given(input.place) !== was.place;
      if (moved && makes.time && !given(input.zone) && !/^https?:/i.test(makes.place ?? ""))
        return problem(
          `give zone too: the time zone of that place, like Europe/Lisbon, as people there read ${makes.time}. The person's own is ${zone}: give that only if the place is on it.`,
        );
      if (!isZone(makes.zone)) return problem(`${makes.zone} isn't a time zone. Give one like Europe/Lisbon.`);
      const { when, yours } = whenOf(makes, zone, "en-US");
      const key = before?.key ?? `event-${turn.tail()}`;
      const title = given(input.title) ?? before?.text ?? "";
      const told = put(
        key,
        { text: title, makes },
        { when, zone: makes.zone, ...(yours && { for_them: yours }), ...(makes.place && { place: makes.place }) },
      );
      if (told.status !== "drafted") return told;
      const looked = turn.desk.look({
        id: key,
        texts: [title, makes.about ?? ""],
        // Its day, hour and place are fields of their own, settled above: what it says may name them.
        said: [
          when,
          yours ?? "",
          makes.time ?? "",
          makes.endTime ?? "",
          makes.place ?? "",
          before?.text ?? "",
          was.about ?? "",
        ],
        put: ([text, about]) => {
          const at = drafted.findIndex((d) => d.key === key);
          if (at < 0) return false;
          drafted[at] = { ...drafted[at], text, makes: trimmed<EventPlan>({ ...makes, about }) };
          return true;
        },
      });
      return { ...told, ...looked };
    };

    /** A time to close at: as given, as it was, or a week from now. Undefined to stay open; null where it isn't one. */
    const closing = (said: string | undefined, before: PollPlan | undefined): PollPlan["closes"] | null => {
      if (/^never$/i.test(said ?? "")) return undefined;
      if (said) {
        const [date, time = ""] = said.split(/[T ]/);
        return isDay(date) && isTime(time.slice(0, 5)) ? { date, time: time.slice(0, 5), zone } : null;
      }
      if (before) return before.closes;
      const at = now() + OPEN_FOR;
      const clock = new Date(at * 1000).toLocaleTimeString("en-GB", {
        hour: "2-digit",
        minute: "2-digit",
        timeZone: zone,
      });
      return { date: dayAt(at, zone), time: clock, zone };
    };

    const poll = (input: Record<string, unknown>) => {
      const before = beforeOf(given(input.replaces), "poll");
      const closes = closing(given(input.closes), before?.makes);
      if (closes === null) return problem("give closes as YYYY-MM-DDTHH:MM, or never.");
      const which = askWhich(given(input.closes) ? closes?.date : undefined);
      if (which) return which;
      const answers = Array.isArray(input.answers) ? input.answers.map((a) => given(a) ?? "").filter(Boolean) : null;
      const makes = trimmed<PollPlan>({
        what: "poll",
        options: answers ?? before?.makes.options ?? [],
        many: typeof input.many === "boolean" ? input.many : before?.makes.many,
        closes,
      });
      return put(
        before?.key ?? `poll-${turn.tail()}`,
        { text: given(input.question) ?? before?.text ?? "", makes },
        { closes: closesOf(makes, zone, "en-US") },
      );
    };

    const today = () => {
      const day = new Date(now() * 1000).toLocaleDateString("en-US", { weekday: "long", timeZone: zone });
      return `${day}, ${dayAt(now(), zone)}`;
    };

    return {
      id: "making",
      claims: [DRAFTED],
      tools: [...(allows.event ? [eventTool] : []), ...(allows.poll ? [pollTool] : [])],
      rules: [],
      context: allows.event || allows.poll ? [`Today is ${today()}. Their clock is on ${zone} time.`] : [],
      // One after another: a draft put right in the same reply is the one drafted before it.
      queue: () => "draft",
      run: (call) => {
        const input = (call.input ?? {}) as Record<string, unknown>;
        return call.name === DRAFT_EVENT ? event(input) : poll(input);
      },
      asks: () => asks,
      ending: () =>
        !drafted.length
          ? null
          : drafted.length > 1
            ? `I've drafted ${drafted.length} things. They're yours to read over and publish.`
            : `I've drafted your ${drafted[0].makes.what}. It's yours to read over and publish.`,
      parts: () => ({ made: drafted }),
    };
  },
};
