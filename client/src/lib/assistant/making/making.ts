/**
 * The making capability: drafting a calendar event (`draft_event`) or a poll (`draft_poll`) for the
 * person to read over, change and publish under their own name. Nothing here publishes: a draft is
 * handed back in the turn's `made`, held and published as a post is (components/items/assistant/making).
 * One they are making on the Create page is drafted into while it is empty, and only suggested to after.
 *
 * The model says days and times as the person did; which instant they are, and every tag, is
 * lib/making's to work out. What it is told back names the weekday, so a wrong one is noticed.
 */
import { DRAFTED } from "@/lib/assistant/claims";
import type { PostWritten } from "@/lib/assistant/posts/onPage";
import { whichDay } from "@/lib/assistant/making/whichDay";
import type { CapabilityModule, MadeDraft, ToolSpec } from "@/lib/assistant/types";
import {
  ANSWERS_MOST,
  closesOf,
  dayAt,
  hasMaking,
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
  /** The one they are making on the Create page, where that is on screen. */
  onPage?: MadeOnPage;
}

export interface MadeOnPage {
  id: string;
  /** As it stands now: its writer may be at it. Null once it is published or discarded. */
  now: () => MadeWords | null;
  /** Puts it so. False where the browser wouldn't keep it. */
  write: (words: MadeWords) => boolean;
  /** Shows it so beside what is there, to use or not. False as above. */
  suggest: (words: MadeWords) => boolean;
}

const isBlank = ({ text, makes }: MadeWords) => !text.trim() && !hasMaking(makes);
const isSame = (a: MadeWords | null, b: MadeWords | null) => JSON.stringify(a) === JSON.stringify(b);
/** As the model is told it, by the names its tools have for each part. */
function toldOf({ text, makes }: MadeWords) {
  if (makes.what === "poll") {
    const { options, many, closes } = makes;
    return { question: text, answers: options, many, closes: closes ? `${closes.date}T${closes.time}` : "never" };
  }
  const { date, time, endDate: end_date, endTime: end_time, zone, place, about } = makes;
  return trimmed({ title: text, date, time: time ?? "all day", end_date, end_time, zone, place, about });
}

/** How long a poll is open, where nobody says. */
const OPEN_FOR = 7 * 86_400;

const replaces = {
  type: "string",
  description:
    "The id of the one this changes: drafted earlier, or on their screen. Give only what changes; the rest stays.",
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
    const { allows, zone, now, onPage: page } = bench;
    const drafted: MadeDraft[] = [];
    /** What was done to the one on the page, and how it was left. */
    let written: PostWritten | null = null;
    let wrote: MadeWords | null = null;
    /** Which of two days they mean, where that is to be asked before anything is drafted. */
    let asks: string | null = null;
    const askWhich = (day: string | undefined) => {
      asks ??= day && isDay(day) ? whichDay(day, dayAt(now(), zone), turn.said, turn.history) : null;
      return asks && problem("they were asked which day they mean. Draft it with the one they say.");
    };

    /** The draft being changed, where it is one of this kind. */
    const beforeOf = <W extends Making["what"]>(key: string | undefined, what: W) => {
      if (!key) return undefined;
      if (page && key === page.id) {
        const now = page.now();
        return now?.makes.what === what
          ? { key, text: now.text, makes: now.makes as Extract<Making, { what: W }> }
          : undefined;
      }
      const was = drafted.find((d) => d.key === key) ?? bench.held(key);
      return was?.makes?.what === what
        ? { key, text: was.text, makes: was.makes as Extract<Making, { what: W }> }
        : undefined;
    };

    /** Whether this is for the one on the page: that one by its id, or any of its kind while it is empty. */
    const isForPage = (key: string | undefined, what: Making["what"]) => {
      const now = page?.now();
      return !!now && now.makes.what === what && (key ? key === page!.id : isBlank(now));
    };
    const isGone = (key: string | undefined) => !!page && key === page.id && !page.now();
    const GONE = "the one that was on their screen is gone: published or discarded since. Say so.";

    /** Into it while it is empty, or as this turn left it; beside what its maker has in it otherwise. */
    const place = (words: MadeWords): "drafted" | "suggested" | null => {
      const stands = page!.now();
      if (!stands) return null;
      const did = isBlank(stands) || (wrote && isSame(stands, wrote)) ? "drafted" : "suggested";
      if (!(did === "drafted" ? page!.write(words) : page!.suggest(words))) return null;
      if (did === "drafted") wrote = words;
      written = { id: page!.id, did, ...(did === "drafted" && turn.mine.posts.length > 0 && { voiced: true }) };
      return did;
    };
    const onto = (words: MadeWords, said: Record<string, unknown>) => {
      const did = place(words);
      if (!did) return problem("this browser is out of room to keep it. Say so.");
      const needs = problemWith(words, now());
      return {
        status: did === "drafted" ? "written" : "suggested",
        id: page!.id,
        ...said,
        ...(needs && { still_needs: needs }),
        published: false,
        message:
          did === "drafted"
            ? "It is on their screen, for them to change and publish."
            : "It is shown beside theirs, for them to use or not. Theirs is as it was.",
      };
    };

    const put = (key: string, words: MadeWords, said: Record<string, unknown>) => {
      if (page && key === page.id) return onto(words, said);
      const why = problemWith(words, now());
      if (why) return problem(`${why} Ask them, if they haven't said. Today is ${today()}.`);
      const at = drafted.findIndex((d) => d.key === key);
      if (at >= 0) drafted.splice(at, 1);
      drafted.push({ key, ...words, ...(turn.mine.posts.length > 0 && { voiced: true }) });
      return { status: "drafted", id: key, ...said, published: false };
    };

    const event = (input: Record<string, unknown>) => {
      const replaced = given(input.replaces);
      if (isGone(replaced)) return problem(GONE);
      const paged = isForPage(replaced, "event");
      const before = beforeOf(paged ? page!.id : replaced, "event");
      // The hour of a new one isn't said yet: left out of a draft, it is all day.
      const was: Partial<EventPlan> = before && !isBlank(before) ? before.makes : {};
      const time = given(input.time) ?? was.time;
      const planOf = (about: string | undefined): EventPlan => ({
        ...trimmed<EventPlan>({
          what: "event",
          date: "",
          time,
          endDate: given(input.end_date) ?? was.endDate,
          endTime: given(input.end_time) ?? was.endTime,
          zone: given(input.zone) || was.zone || zone,
          place: given(input.place) ?? was.place,
          about,
        }),
        date: given(input.date) ?? was.date ?? "",
        // One still to be said is no event for all day.
        ...(time === "" && given(input.time) === undefined && { time }),
      });
      const makes = planOf(given(input.about) ?? was.about);
      if (!makes.date && !paged) return problem("say which day it is. Ask them, if they haven't said.");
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
      if (told.status === "problems") return told;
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
          const mended = { text, makes: planOf(about) };
          // Changed by its maker meanwhile, it stands as they have it.
          if (paged) return (written?.did !== "drafted" || isSame(page!.now(), wrote)) && !!place(mended);
          const at = drafted.findIndex((d) => d.key === key);
          if (at < 0) return false;
          drafted[at] = { ...drafted[at], ...mended };
          return true;
        },
      });
      // A sentence to put right comes before what else there is to say of it.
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
      const replaced = given(input.replaces);
      if (isGone(replaced)) return problem(GONE);
      const before = beforeOf(isForPage(replaced, "poll") ? page!.id : replaced, "poll");
      const closes = closing(given(input.closes), before && !isBlank(before) ? before.makes : undefined);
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

    /** The one on the page, as it stands: worked out again on every call. */
    const onScreen = () => {
      const words = page?.now();
      if (!words) return [];
      const { what } = words.makes;
      return [
        isBlank(words)
          ? `On their screen: a new ${what} of theirs on the Create page, with nothing in it yet. A draft goes into it.`
          : `On their screen: the ${what} they are making on the Create page, id ${page!.id}, as it stands now: ${JSON.stringify(toldOf(words))}.`,
      ];
    };

    return {
      id: "making",
      claims: [DRAFTED],
      tools: [...(allows.event ? [eventTool] : []), ...(allows.poll ? [pollTool] : [])],
      rules: [],
      get context() {
        return allows.event || allows.poll
          ? [`Today is ${today()}. Their clock is on ${zone} time.`, ...onScreen()]
          : [];
      },
      // One after another: a draft put right in the same reply is the one drafted before it.
      queue: () => "draft",
      run: (call) => {
        const input = (call.input ?? {}) as Record<string, unknown>;
        return call.name === DRAFT_EVENT ? event(input) : poll(input);
      },
      asks: () => asks,
      ending: () =>
        !drafted.length
          ? written &&
            (written.did === "drafted"
              ? "It's on your page. Change anything you like, and publish it when it's right."
              : "There's a suggestion on your page. Use it, or keep yours.")
          : drafted.length > 1
            ? `I've drafted ${drafted.length} things. They're yours to read over and publish.`
            : `I've drafted your ${drafted[0].makes.what}. It's yours to read over and publish.`,
      parts: () => ({ made: drafted, ...(written && { onPage: written }) }),
    };
  },
};
