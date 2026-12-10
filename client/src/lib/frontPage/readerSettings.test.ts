import { describe, expect, it } from "vitest";
import { readTask, setParam, type TaskTags } from "@/lib/scheduledTasks";
import { observerUnderstands } from "./observerSchedule";
import {
  LIST_MOST,
  NAME_MAX,
  observerList,
  observerMasthead,
  observerMotto,
  oneLine,
  privateSections,
  withObserverList,
  withObserverMasthead,
  withObserverMotto,
  withPrivateSections,
} from "./readerSettings";

const base: TaskTags = { public: [], private: [["task", "observer"], ["paused"]] };

describe("a reader's own teams, topics and paper name, as plain tags on the schedule", () => {
  it("one line: no markup, no line breaks, cut to length", () => {
    expect(oneLine("  The   Daily\n<b>Me</b> ", 60)).toBe("The Daily Me");
    expect(oneLine("a > b < c", 60)).toBe("a b c");
    expect(oneLine("x".repeat(70), 60)).toHaveLength(60);
    // A cut that lands on a space leaves none at the end.
    expect(oneLine("abc def", 4)).toBe("abc");
    expect(oneLine("   ", 60)).toBe("");
  });

  it("a list is written to the private side as one tag, and reads back", () => {
    const teams = withObserverList(base, "teams", ["Chicago Bulls", "Chicago Cubs"]);
    expect(teams.public).toEqual([]);
    expect(teams.private).toEqual([["task", "observer"], ["paused"], ["teams", "Chicago Bulls", "Chicago Cubs"]]);
    expect(observerList(teams, "teams")).toEqual(["Chicago Bulls", "Chicago Cubs"]);
    expect(observerList(teams, "topics")).toEqual([]);
    expect(observerList(base, "teams")).toEqual([]);
  });

  it("a list is cleaned as it is written: trimmed, each once, five at most, each cut short", () => {
    const messy = [" Jazz ", "", "jazz", "Space", "<i>Bitcoin</i>", "Food", "Books", "Art", "y".repeat(50)];
    const topics = withObserverList(base, "topics", messy);
    expect(observerList(topics, "topics")).toEqual(["Jazz", "Space", "Bitcoin", "Food", "Books"]);
    expect(observerList(topics, "topics")).toHaveLength(LIST_MOST);
    const long = withObserverList(base, "topics", ["y".repeat(50)]);
    expect(observerList(long, "topics")[0]).toHaveLength(40);
  });

  it("what another app wrote is read with the same care, and none is no list", () => {
    const written: TaskTags = {
      public: [],
      private: [
        ["task", "observer"],
        ["topics", " Music ", "", "music", "A", "B", "C", "D", "E"],
      ],
    };
    expect(observerList(written, "topics")).toEqual(["Music", "A", "B", "C", "D"]);
    expect(observerList({ public: [], private: [["topics"]] }, "topics")).toEqual([]);
  });

  it("an empty list removes the tag, and saying what it says is no edit", () => {
    const teams = withObserverList(base, "teams", ["Chicago Bulls"]);
    expect(withObserverList(teams, "teams", [])).toEqual(base);
    expect(withObserverList(teams, "teams", [" Chicago Bulls "])).toBe(teams);
    expect(withObserverList(base, "teams", [])).toBe(base);
  });

  it("an edit replaces the tag where it is and leaves every other tag alone", () => {
    const both = withObserverList(withObserverList(base, "teams", ["A"]), "topics", ["X"]);
    const next = withObserverList(both, "teams", ["B", "C"]);
    expect(next.private).toEqual([["task", "observer"], ["paused"], ["teams", "B", "C"], ["topics", "X"]]);
    // One written twice, or on the public side, is one again after an edit, on the side the first was.
    const twice: TaskTags = {
      public: [["teams", "Old"]],
      private: [
        ["task", "observer"],
        ["teams", "Older"],
      ],
    };
    expect(withObserverList(twice, "teams", ["New"])).toEqual({
      public: [],
      private: [
        ["task", "observer"],
        ["teams", "New"],
      ],
    });
  });

  it("the paper's name is one short line, and none removes it", () => {
    const named = withObserverMasthead(base, "  The Daily\nMe ");
    expect(named.private).toContainEqual(["masthead", "The Daily Me"]);
    expect(named.public).toEqual([]);
    expect(observerMasthead(named)).toBe("The Daily Me");
    expect(observerMasthead(base)).toBeNull();
    expect(observerMasthead(withObserverMasthead(base, "n".repeat(80)))).toHaveLength(NAME_MAX);
    expect(withObserverMasthead(named, "  ")).toEqual(base);
    expect(withObserverMasthead(named, null)).toEqual(base);
    expect(withObserverMasthead(named, "The Daily Me")).toBe(named);
    expect(observerMasthead({ public: [], private: [["masthead", "  "]] })).toBeNull();
  });

  it("they are tags, not params: a schedule holding them is still one every printer runs", () => {
    let tags = withObserverList(base, "teams", ["Chicago Bulls"]);
    tags = withObserverList(tags, "topics", ["Jazz"]);
    tags = withObserverMasthead(tags, "The Daily Me");
    const task = readTask(tags);
    expect(task.params).toEqual([]);
    expect(observerUnderstands(task)).toBe(true);
    // And an edit to a param keeps them.
    const edited = setParam(tags, "publish", ["no"]);
    expect(observerList(edited, "teams")).toEqual(["Chicago Bulls"]);
    expect(observerMasthead(edited)).toBe("The Daily Me");
  });
});

describe("what of their paper a reader keeps out of the copy they publish", () => {
  it("with nothing said: their weather, which says where they are; their teams and topics show", () => {
    expect(privateSections(base)).toEqual(["weather"]);
  });

  it("a choice is one tag on the private side, and reads back in the order sections are listed", () => {
    const out = withPrivateSections(base, ["topics", "weather", "teams"]);
    expect(out.private.at(-1)).toEqual(["private", "weather", "teams", "topics"]);
    expect(out.public).toEqual([]);
    expect(privateSections(out)).toEqual(["weather", "teams", "topics"]);
  });

  it("nothing private is a choice too, kept apart from nothing said", () => {
    const open = withPrivateSections(base, []);
    expect(open.private.at(-1)).toEqual(["private"]);
    expect(privateSections(open)).toEqual([]);
  });

  it("the choice nothing said already makes removes the tag, and saying what it says is no edit", () => {
    const set = withPrivateSections(base, ["teams"]);
    expect(withPrivateSections(set, ["teams"])).toBe(set);
    expect(withPrivateSections(set, ["weather"])).toEqual(base);
    expect(withPrivateSections(base, ["weather"])).toBe(base);
  });

  it("what another app wrote is read with care: unknown words dropped, each section once", () => {
    const odd: TaskTags = { public: [], private: [["private", "Teams", "everything", "teams"]] };
    expect(privateSections(odd)).toEqual(["teams"]);
  });

  it("it is a tag, not a param: a schedule holding it is still one every printer runs", () => {
    const out = withPrivateSections(base, ["teams"]);
    expect(observerUnderstands(readTask(out))).toBe(true);
  });
});

describe("a reader's own line under the paper's name", () => {
  it("is one tag on the private side, one line cut to length, and none removes it", () => {
    const out = withObserverMotto(base, "  News from the\n<i>people</i> I trust ");
    expect(out.private.at(-1)).toEqual(["motto", "News from the people I trust"]);
    expect(observerMotto(out)).toBe("News from the people I trust");
    expect(observerMotto(withObserverMotto(out, "x".repeat(200)))).toHaveLength(120);
    expect(withObserverMotto(out, "News from the people I trust")).toBe(out);
    expect(withObserverMotto(out, "  ")).toEqual(base);
    expect(observerMotto(base)).toBeNull();
  });

  it("it is a tag, not a param: a schedule holding it is still one every printer runs", () => {
    expect(observerUnderstands(readTask(withObserverMotto(base, "Mine")))).toBe(true);
  });
});
