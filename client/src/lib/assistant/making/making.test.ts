/** Drafting an event or a poll (`draft_event`, `draft_poll`): what is held of it, and what the model is told. */
import { describe, expect, it } from "vitest";
import { assistantTurn, type AgentMessage, type ModelReply, type ModelRequest, type TurnDeps } from "@/lib/assistant";
import type { MakingBench } from "@/lib/assistant/making/making";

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

async function turn(replies: ModelReply[], making: MakingBench | undefined = bench(), history: AgentMessage[] = []) {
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
  const done = await assistantTurn(history, "go", deps);
  const told = done.messages.flatMap((m) => (m.role === "tool" ? [m.output as Record<string, unknown>] : []));
  return { ...done, told, asked };
}
const tools = (asked: ModelRequest[]) => asked[0].tools.map((t) => t.name);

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
