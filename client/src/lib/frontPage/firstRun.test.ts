import { describe, expect, it } from "vitest";
import { readTask, type TaskTags } from "@/lib/scheduledTasks";
import {
  emptyObserverSchedule,
  namesHouse,
  observerPlace,
  observerPublishing,
  observerUnderstands,
} from "./observerSchedule";
import { observerList, observerMasthead, observerMotto } from "./readerSettings";
import { FIRST_ANSWERS, firstRunSummary, withFirstRunAnswers, type FirstRunAnswers } from "./firstRun";

const ASSISTANT = "b".repeat(64);
const READER = "a".repeat(64);
const NOW = Date.UTC(2026, 11, 9, 12);
const at: { assistant: string | null; zone: string; now: number; noticeSeen: boolean } = {
  assistant: ASSISTANT,
  zone: "America/Chicago",
  now: NOW,
  noticeSeen: false,
};
const answers = (over: Partial<FirstRunAnswers> = {}): FirstRunAnswers => ({ ...FIRST_ANSWERS, ...over });
const found = (
  over: Partial<FirstRunAnswers> = {},
  opts: Partial<typeof at> = {},
  from: TaskTags = emptyObserverSchedule(),
) => withFirstRunAnswers(from, answers(over), { ...at, ...opts });

describe("the first-run answers, written to the schedule in one edit", () => {
  it("with nothing answered and printing only when asked, nothing is written", () => {
    const blank = emptyObserverSchedule();
    expect(withFirstRunAnswers(blank, answers({ printer: "ask" }), at)).toBe(blank);
  });

  it("where, teams, topics and the name each go where the panel reads them", () => {
    const tags = found({
      printer: "ask",
      place: { name: "Lisbon, Portugal", latitude: 38.72509, longitude: -9.1498, fahrenheit: false },
      teams: ["Chicago Bulls", "Chicago Cubs"],
      topics: ["Jazz", "Space"],
      name: " The Daily Me ",
      motto: " News from the people I trust ",
    });
    const task = readTask(tags, READER);
    expect(observerPlace(task)).toEqual({
      name: "Lisbon, Portugal",
      latitude: 38.73,
      longitude: -9.15,
      fahrenheit: false,
    });
    expect(observerList(tags, "teams")).toEqual(["Chicago Bulls", "Chicago Cubs"]);
    expect(observerList(tags, "topics")).toEqual(["Jazz", "Space"]);
    expect(observerMasthead(tags)).toBe("The Daily Me");
    expect(observerMotto(tags)).toBe("News from the people I trust");
    // All on the private side, and still a schedule every printer runs.
    expect(tags.public).toEqual([]);
    expect(observerUnderstands(task)).toBe(true);
    // Printing only when asked: no morning is scheduled.
    expect(task.enabled).toBe(false);
    expect(task.cron).toBeNull();
    expect(task.runners).toEqual([]);
  });

  it("my devices: every morning at the chosen time on the reader's clock, naming no one", () => {
    const task = readTask(found({ printer: "devices", time: "07:30" }), READER);
    expect(task.enabled).toBe(true);
    expect(task.cron).toBe("30 7 * * *");
    expect(task.tz).toBe("America/Chicago");
    expect(task.setAt).toBe(Math.floor(NOW / 1000));
    expect(task.runners).toEqual([]);
  });

  it("my Assistant: the same morning, with the Assistant named to print it", () => {
    const tags = found({ printer: "assistant", time: "06:00" });
    const task = readTask(tags, READER);
    expect(task.enabled).toBe(true);
    expect(task.cron).toBe("0 6 * * *");
    expect(task.runner).toBe(ASSISTANT);
    expect(tags.public).toEqual([["p", ASSISTANT]]);
  });

  it("Brainstorm AI as the Assistant's writer is named in the schedule; a model of the reader's own names nothing", () => {
    const house = readTask(found({ printer: "assistant", writer: "house" }), READER);
    expect(namesHouse(house)).toBe(true);
    expect(observerUnderstands(house)).toBe(true);
    expect(namesHouse(readTask(found({ printer: "assistant", writer: "own" }), READER))).toBe(false);
    // Only the Assistant's print is written by Brainstorm's service.
    expect(namesHouse(readTask(found({ printer: "devices", writer: "house" }), READER))).toBe(false);
    expect(namesHouse(readTask(found({ printer: "assistant", writer: "house" }, { assistant: null }), READER))).toBe(
      false,
    );
  });

  it("the Assistant with none to name is the reader's devices", () => {
    const task = readTask(found({ printer: "assistant" }, { assistant: null }), READER);
    expect(task.enabled).toBe(true);
    expect(task.runners).toEqual([]);
  });

  it("publishing: off is written; on is left to the first publish to confirm, unless the reader already said yes", () => {
    expect(observerPublishing(readTask(found({ printer: "ask", publish: false })))).toEqual({
      publish: false,
      noticeSeen: false,
    });
    const on = found({ printer: "devices", publish: true });
    expect(on.private.some((t) => t[0] === "param" && t[1] === "publish")).toBe(false);
    const agreed = found({ printer: "assistant", publish: true }, { noticeSeen: true });
    expect(agreed.private).toContainEqual(["param", "publish", "yes"]);
  });

  it("a morning already scheduled elsewhere is left as it is: only the reader's own answers are added", () => {
    const held: TaskTags = {
      public: [["p", "c".repeat(64)]],
      private: [
        ["task", "observer"],
        ["cron", "0 5 * * 1-5", "Europe/Lisbon", "1"],
      ],
    };
    const tags = found({ printer: "assistant", time: "09:00", topics: ["Jazz"] }, {}, held);
    const task = readTask(tags, READER);
    expect(task.cron).toBe("0 5 * * 1-5");
    expect(task.tz).toBe("Europe/Lisbon");
    expect(task.runners).toEqual(["c".repeat(64)]);
    expect(observerList(tags, "topics")).toEqual(["Jazz"]);
  });

  it("a time that isn't one is refused, not written", () => {
    expect(() => found({ printer: "devices", time: "25:99" })).toThrow(RangeError);
  });

  it("says in a line what was set", () => {
    expect(firstRunSummary(answers({ printer: "ask" }), "en-US")).toBe("It prints when you press Print.");
    expect(firstRunSummary(answers({ printer: "devices", time: "07:30" }), "en-US")).toBe(
      "Every morning at 7:30 AM, printed by your devices.",
    );
    expect(firstRunSummary(answers({ printer: "assistant", time: "06:00" }), "en-US")).toBe(
      "Every morning at 6:00 AM, printed by your Assistant.",
    );
    expect(firstRunSummary(answers({ printer: "assistant", writer: "house", time: "06:00" }), "en-US")).toBe(
      "Every morning at 6:00 AM, written by Brainstorm AI and printed by your Assistant.",
    );
  });
});
