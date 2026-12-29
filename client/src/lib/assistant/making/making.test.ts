/** Drafting an event or a poll (`draft_event`, `draft_poll`): what is held of it, and what the model is told. */
import { describe, expect, it } from "vitest";
import { choicesIn } from "@/lib/assistant/choices";
import { assistantTurn, type AgentMessage, type ModelReply, type ModelRequest, type TurnDeps } from "@/lib/assistant";
import type { MakingBench } from "@/lib/assistant/making/making";
import type { MadeWords } from "@/lib/making";

const LISBON = "Europe/Lisbon";
const calls = (name: string, input: unknown): ModelReply => ({ text: null, toolCalls: [{ id: "c1", name, input }] });
const says = (text: string | null): ModelReply => ({ text, toolCalls: [] });
const bench = (over: Partial<MakingBench> = {}): MakingBench => ({
  allows: { event: true, poll: true },
  zone: LISBON,
  // Wednesday, noon.
  now: () => Date.parse("2026-12-23T12:00:00Z") / 1000,
  held: () => undefined,
  ...over,
});
const meetup = { title: "Tram night", date: "2026-12-25", time: "19:00", place: "Café Tejo", zone: LISBON };
const lines = { question: "Best line?", answers: ["The 28", "The 15"] };

async function turn(
  replies: ModelReply[],
  making: MakingBench | undefined = bench(),
  history: AgentMessage[] = [],
  said = "go",
) {
  const asked: ModelRequest[] = [];
  let n = 0;
  const deps: TurnDeps<{ tags: string[][] }> = {
    model: async (request) => {
      asked.push(structuredClone(request));
      return replies[asked.length - 1] ?? says("Done.");
    },
    lists: [],
    posting: true,
    making,
    tail: () => `t${++n}`,
  };
  const done = await assistantTurn(history, said, deps);
  const told = done.messages.flatMap((m) => (m.role === "tool" ? [m.output as Record<string, unknown>] : []));
  return { ...done, told, asked };
}
const tools = (asked: ModelRequest[]) => asked[0].tools.map((t) => t.name);

describe("a next Friday that could be either of two", () => {
  const plan = "plan a tram night in Lisbon next Friday at 7";
  const friday = calls("draft_event", meetup);
  const on = (day: string, said: string, history: AgentMessage[] = [], today = "2026-12-23") =>
    turn(
      [calls("draft_event", { ...meetup, date: day }), says("Drafted.")],
      bench({ now: () => Date.parse(`${today}T12:00:00Z`) / 1000 }),
      history,
      said,
    );

  it("is asked about, as choices, before anything is drafted, with no more said to the model", async () => {
    // Told to ask, a live model took one or the other without a word.
    const { made, reply, asked, messages } = await turn([friday], bench(), [], plan);
    expect(made).toEqual([]);
    expect(asked).toHaveLength(1);
    const choices = choicesIn(reply);
    expect(choices?.asks).toBe("Which Friday do you mean?");
    expect(choices?.options).toEqual([
      { label: "Friday, December 25", about: "this week", says: "Friday, December 25" },
      { label: "Friday, January 1", about: "the week after", says: "Friday, January 1" },
    ]);
    // Their answer is what the day is, either way.
    for (const day of ["2026-12-25", "2027-01-01"])
      expect((await on(day, "Friday, January 1", messages)).made).toHaveLength(1);
  });

  it("is asked about whichever of the two was taken, and where it was said before the draft", async () => {
    expect((await on("2027-01-01", plan)).made).toEqual([]);
    const history: AgentMessage[] = [
      { role: "user", text: plan },
      { role: "assistant", text: "Where in Lisbon?", toolCalls: [] },
    ];
    expect((await on("2026-12-25", "Alfama", history)).reply).toContain("Which Friday");
    // A day said since settles it.
    expect((await on("2026-12-25", "Alfama, on the 25th", history)).made).toHaveLength(1);
    // An hour and a place aren't one.
    expect((await on("2026-12-25", "at 7 market square", history)).made).toEqual([]);
  });

  it("isn't where there is only one it could be", async () => {
    for (const [day, said, today] of [
      ["2026-12-25", "a tram night on Friday", "2026-12-23"],
      ["2026-12-25", "a tram night next Friday, the 25th", "2026-12-23"],
      ["2027-01-01", "a tram night Friday next week", "2026-12-23"],
      // From a Saturday, the next one is the next one; so it is on the day itself.
      ["2027-01-01", plan, "2026-12-26"],
      ["2027-01-01", plan, "2026-12-25"],
      // Another day is what it is for.
      ["2026-12-30", plan, "2026-12-23"],
    ])
      expect((await on(day, said, [], today)).made, `${said} on ${today}`).toHaveLength(1);
    // Someone else's words, sent along beside theirs.
    const beside = `make an event of this\n\n[They said this with a post attached: {"text":"party next Friday"}]`;
    expect((await on("2026-12-25", beside)).made).toHaveLength(1);
  });

  it("is asked for a poll's last day too, and not when something else is changed", async () => {
    const poll = await turn(
      [calls("draft_poll", { ...lines, closes: "2026-12-25T18:00" })],
      bench(),
      [],
      "a poll until next Friday",
    );
    expect(poll.made).toEqual([]);
    expect(poll.reply).toContain("Which Friday");
    const held = {
      text: "Tram night",
      makes: { what: "event" as const, date: "2026-12-25", time: "19:00", zone: LISBON },
    };
    const later = await turn(
      [calls("draft_event", { replaces: "event-old", time: "20:00" })],
      bench({ held: () => held }),
      [{ role: "user", text: plan }],
      "make it an hour later",
    );
    expect(later.made).toHaveLength(1);
  });
});

describe("an event", () => {
  it("is drafted on the person's own clock, and the model is told the day it fell on", async () => {
    const { made, told, reply } = await turn([calls("draft_event", meetup), says(null)]);
    expect(made).toEqual([
      {
        key: "event-t1",
        text: "Tram night",
        makes: { what: "event", date: "2026-12-25", time: "19:00", zone: LISBON, place: "Café Tejo" },
      },
    ]);
    expect(told[0]).toMatchObject({ status: "drafted", id: "event-t1", published: false });
    expect(told[0].when).toContain("Fri, Dec 25, 2026");
    expect(told[0]).toMatchObject({ zone: LISBON });
    expect(reply).toBe("I've drafted your event. It's yours to read over and publish.");
  });

  it("isn't drafted at a place until it is said whose clock the time is on", async () => {
    // Told only their zone, a live model drafted 7pm in Lisbon on the person's own clock.
    const { zone: _zone, ...nowhere } = meetup;
    const { made, told } = await turn([calls("draft_event", nowhere)]);
    expect(made).toEqual([]);
    expect(told[0]).toMatchObject({ status: "problems", message: expect.stringMatching(/zone.*Europe\/Lisbon/) });
    // Online, or with no place, it is on theirs.
    for (const place of ["https://meet.tram.test/night", undefined]) {
      const online = await turn([calls("draft_event", { ...nowhere, place })]);
      expect(online.made[0].makes).toMatchObject({ zone: LISBON });
    }
    const allDay = await turn([calls("draft_event", { ...nowhere, time: undefined })]);
    expect(allDay.made).toHaveLength(1);
  });

  it("is on the clock of where it happens, where that is said", async () => {
    const { made, told } = await turn([calls("draft_event", { ...meetup, zone: "Asia/Tokyo" })]);
    expect(made[0].makes).toMatchObject({ zone: "Asia/Tokyo" });
    expect(told[0].when).toContain("Tokyo time");
    const odd = await turn([calls("draft_event", { ...meetup, zone: "Lisbon time" })]);
    expect(odd.made).toEqual([]);
    expect(odd.told[0]).toMatchObject({ status: "problems", message: expect.stringContaining("Europe/Lisbon") });
  });

  it("isn't drafted without a day, nor for one that is past: what to ask is said", async () => {
    for (const [input, why] of [
      [{ title: "Tram night" }, "which day"],
      [{ ...meetup, date: "2026-12-01" }, "already past"],
      [{ ...meetup, time: "7pm" }, "24-hour"],
    ] as const) {
      const { made, told } = await turn([calls("draft_event", input)]);
      expect(made).toEqual([]);
      expect(told[0]).toMatchObject({ status: "problems", message: expect.stringContaining(why) });
    }
  });

  it("is changed by what is given, and keeps the rest as the person left it", async () => {
    const held = {
      text: "Tram night!",
      makes: { what: "event" as const, date: "2026-12-26", time: "19:00", zone: LISBON, place: "Café Tejo" },
    };
    const change = (input: object) =>
      turn(
        [calls("draft_event", { replaces: "event-old", ...input })],
        bench({ held: (key) => (key === "event-old" ? held : undefined) }),
      );
    expect((await change({ time: "20:00" })).made).toEqual([
      { key: "event-old", text: "Tram night!", makes: { ...held.makes, time: "20:00" } },
    ]);
    // Emptied is let go of.
    expect((await change({ place: "", time: "" })).made[0].makes).toEqual({
      what: "event",
      date: "2026-12-26",
      zone: LISBON,
    });
  });
});

describe("a poll", () => {
  it("is drafted open for a week unless they say otherwise", async () => {
    const { made, told, reply } = await turn([calls("draft_poll", lines), says(null)]);
    expect(made).toEqual([
      {
        key: "poll-t1",
        text: "Best line?",
        makes: {
          what: "poll",
          options: ["The 28", "The 15"],
          closes: { date: "2026-12-30", time: "12:00", zone: LISBON },
        },
      },
    ]);
    expect(told[0].closes).toContain("Wed, Dec 30, 2026");
    expect(reply).toBe("I've drafted your poll. It's yours to read over and publish.");
    const open = await turn([calls("draft_poll", { ...lines, many: true, closes: "never" })]);
    expect(open.made[0].makes).toEqual({ what: "poll", options: lines.answers, many: true });
    const said = await turn([calls("draft_poll", { ...lines, closes: "2026-12-24T18:00" })]);
    expect(said.made[0].makes).toMatchObject({ closes: { date: "2026-12-24", time: "18:00", zone: LISBON } });
  });

  it("isn't drafted with fewer than two answers", async () => {
    const { made, told } = await turn([calls("draft_poll", { question: "Trams?", answers: ["Yes"] })]);
    expect(made).toEqual([]);
    expect(told[0].message).toContain("at least two answers");
  });
});

it("offers what is switched on, and says what day of the week it is", async () => {
  const { asked } = await turn([says("Hi.")]);
  expect(tools(asked)).toEqual(expect.arrayContaining(["draft_event", "draft_poll"]));
  expect(asked[0].system).toContain("Today is Wednesday, 2026-12-23");
  // Without it a model guesses whether a place's clocks are theirs.
  expect(asked[0].system).toContain("Their clock is on Europe/Lisbon time");
  const one = await turn([says("Hi.")], bench({ allows: { event: true, poll: false } }));
  expect(tools(one.asked)).toContain("draft_event");
  expect(tools(one.asked)).not.toContain("draft_poll");
  const deps = { model: async () => says("Hi."), lists: [], posting: true, tail: () => "t" };
  expect((await assistantTurn([], "go", deps)).made).toEqual([]);
});

it("a draft let go to keep the conversation short can still be put right", async () => {
  const held = { text: "Best line?", makes: { what: "poll" as const, options: ["The 28", "The 15"] } };
  const first = await turn([calls("draft_poll", lines)]);
  const { made } = await turn(
    [calls("draft_poll", { replaces: "poll-t1", answers: ["The 28", "The 15", "The 12"] })],
    bench({ held: () => held }),
    first.messages,
  );
  expect(made).toEqual([
    { key: "poll-t1", text: "Best line?", makes: { what: "poll", options: ["The 28", "The 15", "The 12"] } },
  ]);
});

describe("an event put right after it was drafted again", () => {
  it("keeps the day it was drafted for last", async () => {
    const { made, told } = await turn([
      calls("draft_event", { ...meetup, date: "2027-01-08", about: "Room for 25 people." }),
      calls("draft_event", { replaces: "event-t1", date: "2027-01-09" }),
      calls("mend_draft", { id: "event-t1", changes: [{ n: 1, say: "Room for plenty." }] }),
      says("Drafted."),
    ]);
    expect(told[0]).toHaveProperty("look_again");
    expect(told[2]).toMatchObject({ status: "none" });
    expect(made).toHaveLength(1);
    expect(made[0].makes).toMatchObject({ date: "2027-01-09" });
  });
});

describe("one being made on the Create page", () => {
  const blank: MadeWords = { text: "", makes: { what: "event", date: "", time: "", zone: LISBON } };
  const night: MadeWords = {
    text: "Tram night",
    makes: { what: "event", date: "2026-12-25", time: "19:00", zone: LISBON, place: "Café Tejo" },
  };
  /** The page as it stands, and what it was given to show beside that. */
  const pageOf = (words: MadeWords) => {
    const page = { now: words as MadeWords | null, suggested: undefined as MadeWords | undefined };
    const onPage: MakingBench["onPage"] = {
      id: "m1",
      now: () => page.now,
      write: (next) => ((page.now = next), true),
      suggest: (next) => ((page.suggested = next), true),
    };
    return { page, making: bench({ onPage }) };
  };

  it("is drafted into while nothing is said in it", async () => {
    const { page, making } = pageOf(blank);
    const { asked, told, made, onPage } = await turn([calls("draft_event", meetup)], making);
    expect(asked[0].system).toContain("a new event of theirs on the Create page, with nothing in it yet");
    expect(told[0]).toMatchObject({ status: "written", id: "m1", published: false });
    expect(page.now).toEqual(night);
    expect([made, onPage]).toEqual([[], { id: "m1", did: "drafted" }]);
  });

  it("is only suggested to once it says something, and what isn't settled yet is no reason not to", async () => {
    const begun: MadeWords = { text: "Tram night", makes: { what: "event", date: "", time: "", zone: LISBON } };
    const { page, making } = pageOf(begun);
    const change = { replaces: "m1", about: "Bring a coat." };
    const { asked, told, onPage } = await turn([calls("draft_event", change)], making);
    expect(asked[0].system).toContain(
      'the event they are making on the Create page, id m1, as it stands now: {"title":"Tram night"',
    );
    expect(told[0]).toMatchObject({ status: "suggested", id: "m1", still_needs: "Pick a day." });
    expect(page.now).toEqual(begun);
    expect(page.suggested).toEqual({ ...begun, makes: { ...begun.makes, about: "Bring a coat." } });
    expect(onPage).toEqual({ id: "m1", did: "suggested" });
  });

  it("is left alone by a draft of another, and by one of the other kind", async () => {
    const { page, making } = pageOf(night);
    const { made } = await turn(
      [calls("draft_event", { ...meetup, title: "Tram day" }), calls("draft_poll", lines)],
      making,
    );
    expect(made.map((m) => m.text)).toEqual(["Tram day", "Best line?"]);
    expect([page.now, page.suggested]).toEqual([night, undefined]);
  });

  it("is a poll's page the same, closing in a week where nobody says, and put right in the same turn", async () => {
    const { page, making } = pageOf({ text: "", makes: { what: "poll", options: ["", ""] } });
    const { asked } = await turn(
      [calls("draft_poll", lines), calls("draft_poll", { replaces: "m1", many: true })],
      making,
    );
    expect(asked[0].system).toContain("a new poll of theirs");
    expect(page.now).toMatchObject({
      text: "Best line?",
      makes: { options: lines.answers, many: true, closes: { date: "2026-12-30" } },
    });
    expect(page.suggested).toBeUndefined();
  });

  it("isn't brought back once it is gone", async () => {
    const { page, making } = pageOf(night);
    const gone = { ...making.onPage!, now: () => (page.now ? ((page.now = null), night) : null) };
    const { told, made } = await turn(
      [calls("draft_event", { replaces: "m1", about: "Coats." })],
      bench({ onPage: gone }),
    );
    expect(told[0]).toMatchObject({ status: "problems", message: expect.stringContaining("gone") });
    expect([made, page.suggested]).toEqual([[], undefined]);
  });
});
