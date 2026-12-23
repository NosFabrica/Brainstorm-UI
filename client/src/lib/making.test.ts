/** What an event or a poll becomes when it is published, and what stands in the way of it. */
import { describe, expect, it } from "vitest";
import { madeTemplate, problemWith, whenOf, type MadeWords } from "@/lib/making";
import { parseCalendarEvent } from "@/lib/calendarEvent";
import { parsePoll } from "@/lib/polls";

const LISBON = "Europe/Lisbon";
const sec = (iso: string) => Date.parse(iso) / 1000;
/** Wednesday, noon in Lisbon. */
const NOW = sec("2026-12-23T12:00:00Z");
const at = { id: "event-1", now: NOW, relays: [] };
const event = (makes: object, text = "Tram night"): MadeWords => ({
  text,
  makes: { what: "event", date: "2026-12-25", zone: LISBON, ...makes },
});
const poll = (makes: object = {}, text = "Best line?"): MadeWords => ({
  text,
  makes: { what: "poll", options: ["The 28", "The 15"], ...makes },
});
const tags = (post: MadeWords, name: string) =>
  madeTemplate(post, at)
    .tags.filter((t) => t[0] === name)
    .map((t) => t.slice(1));

describe("an event", () => {
  it("is at its time where it happens, whatever zone it is written from (NIP-52)", () => {
    const out = madeTemplate(event({ time: "19:00", endTime: "22:00", place: "Café Tejo", about: "Bring a hat." }), at);
    expect(out).toMatchObject({ kind: 31923, content: "Bring a hat." });
    expect(out.tags).toEqual([
      ["d", "event-1"],
      ["title", "Tram night"],
      ["start", String(sec("2026-12-25T19:00:00Z"))],
      ["end", String(sec("2026-12-25T22:00:00Z"))],
      ["start_tzid", LISBON],
      ["D", String(Math.floor(sec("2026-12-25T00:00:00Z") / 86400))],
      ["location", "Café Tejo"],
    ]);
    expect(tags(event({ time: "19:00", zone: "America/Denver" }), "start")).toEqual([
      [String(sec("2026-12-26T02:00:00Z"))],
    ]);
  });

  it("that ends earlier in the day than it starts ends the next day, and is on both", () => {
    const late = event({ time: "22:00", endTime: "01:30" });
    expect(tags(late, "end")).toEqual([[String(sec("2026-12-26T01:30:00Z"))]]);
    expect(tags(late, "D")).toHaveLength(2);
  });

  it("with no time is all day, its last day counted", () => {
    const out = madeTemplate(event({ endDate: "2026-12-27" }), at);
    expect(out.kind).toBe(31922);
    expect(out.tags).toContainEqual(["start", "2026-12-25"]);
    // NIP-52's end is the day after the last.
    expect(out.tags).toContainEqual(["end", "2026-12-28"]);
    expect(parseCalendarEvent({ ...out, id: "1", pubkey: "2" } as never)).toMatchObject({
      title: "Tram night",
      isDateOnly: true,
    });
    expect(tags(event({}), "end")).toEqual([]);
  });

  it("says when it is, and in whose time where that isn't the reader's", () => {
    const e = event({ time: "19:00", endTime: "22:00" }).makes as never;
    expect(whenOf(e, LISBON, "en-US")).toEqual({ when: "Fri, Dec 25, 2026, 7:00 PM to 10:00 PM" });
    expect(whenOf(e, "America/Denver", "en-US")).toEqual({
      when: "Fri, Dec 25, 2026, 7:00 PM to 10:00 PM, Lisbon time",
      yours: "Fri, Dec 25, 2026, 12:00 PM your time",
    });
    expect(whenOf(event({ endDate: "2026-12-27" }).makes as never, "America/Denver", "en-US")).toEqual({
      when: "Fri, Dec 25, 2026 to Sun, Dec 27, 2026, all day",
    });
  });

  it("isn't ready without a title or a day, once it is past, or when it ends before it starts", () => {
    const why = (makes: object, text?: string) => problemWith(event(makes, text), NOW);
    expect(why({ time: "19:00" })).toBeNull();
    expect(why({ time: "19:00" }, "  ")).toBe("Give it a title.");
    for (const date of ["", "2026-02-30", "Friday"]) expect(why({ date })).toBe("Say which day it is.");
    expect(why({ date: "2026-12-23", time: "11:00" })).toBe("That time is already past.");
    // All day today is still on.
    expect(why({ date: "2026-12-23" })).toBeNull();
    expect(why({ date: "2026-12-22" })).toBe("That day is already past.");
    expect(why({ endDate: "2026-12-24" })).toBe("It ends before it starts.");
    // A time being typed isn't all day.
    expect(why({ time: "" })).toBe("Say what time it starts.");
    expect(whenOf(event({ time: "" }).makes as never, LISBON, "en-US")).toEqual({ when: "" });
    expect(() => madeTemplate(event({ date: "" }), at)).toThrow("Say which day it is.");
  });
});

describe("a poll", () => {
  it("asks its question with its answers in order, where its votes are to go, and until when (NIP-88)", () => {
    const closes = { date: "2026-12-30", time: "12:00", zone: LISBON };
    const out = madeTemplate(poll({ closes, options: ["The 28", " ", "The 15 "] }), {
      ...at,
      relays: ["wss://a.test/"],
    });
    expect(out.kind).toBe(1068);
    expect(parsePoll({ ...out, id: "1", pubkey: "2" } as never)).toMatchObject({
      question: "Best line?",
      options: [
        { id: "0", label: "The 28" },
        { id: "1", label: "The 15" },
      ],
      multiple: false,
      endsAt: sec("2026-12-30T12:00:00Z"),
      relays: ["wss://a.test/"],
    });
    expect(tags(poll(), "endsAt")).toEqual([]);
    expect(tags(poll({ many: true }), "polltype")).toEqual([["multiplechoice"]]);
  });

  it("isn't ready without a question and two answers that differ, or once it would be closed", () => {
    const why = (makes?: object, text?: string) => problemWith(poll(makes, text), NOW);
    expect(why()).toBeNull();
    expect(why({}, "")).toBe("Give it a question.");
    expect(why({ options: ["Yes", " "] })).toBe("Give it at least two answers.");
    expect(why({ options: ["Yes", "yes "] })).toBe("Two of its answers are the same.");
    expect(why({ options: Array.from({ length: 11 }, (_, i) => `${i}`) })).toBe("Ten answers is the most.");
    expect(why({ closes: { date: "2026-12-23", time: "11:00", zone: LISBON } })).toBe(
      "It would close before it opens. Pick a later time.",
    );
  });
});
