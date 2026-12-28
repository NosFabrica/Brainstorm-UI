import { describe, expect, it } from "vitest";
import { readTask, setParam, type TaskTags } from "@/lib/scheduledTasks";
import { observerUnderstands } from "./observerSchedule";
import {
  LIST_MOST,
  LOOKS,
  NAME_MAX,
  keepsPlainVoice,
  observerList,
  observerLook,
  observerMasthead,
  observerMotto,
  OUTLET_NAME_MAX,
  observerOutlets,
  observerVoice,
  siteOf,
  oneLine,
  privateSections,
  withObserverList,
  withObserverLook,
  withObserverMasthead,
  withObserverMotto,
  withObserverOutlets,
  withPlainVoice,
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

  it("the look of the paper is one private tag, and Brainstorm's, the standing one, is none", () => {
    expect(observerLook(base)).toBe("brainstorm");
    const metro = withObserverLook(base, "metro");
    expect(metro).toEqual({ public: [], private: [["task", "observer"], ["paused"], ["look", "metro"]] });
    expect(observerLook(metro)).toBe("metro");
    expect(withObserverLook(metro, "velvet").private).toContainEqual(["look", "velvet"]);
    expect(withObserverLook(metro, "brainstorm")).toEqual(base);
    // Newsprint was the standing look before: it is written down now, so it stays the reader's choice.
    expect(withObserverLook(base, "newsprint").private).toContainEqual(["look", "newsprint"]);
    expect(observerLook(withObserverLook(base, "newsprint"))).toBe("newsprint");
    // It says nothing about how the task runs, so every printer still runs it.
    expect(observerUnderstands(readTask(metro))).toBe(true);
  });

  it("a look this app doesn't know prints in Brainstorm's, and is kept until the reader picks another", () => {
    const later: TaskTags = { public: [], private: [...base.private, ["look", "hologram"]] };
    expect(observerLook(later)).toBe("brainstorm");
    expect(withObserverLook(later, "brainstorm")).toBe(later);
    expect(withObserverLook(later, "funnies").private).toEqual([...base.private, ["look", "funnies"]]);
  });

  it("a look brings its voice, unless the reader keeps the plain one, which outlasts a change of look", () => {
    expect(observerVoice(base)).toBe("plain");
    const airmail = withObserverLook(base, "airmail");
    expect(observerVoice(airmail)).toBe("letter");
    expect(keepsPlainVoice(airmail)).toBe(false);
    expect(LOOKS.map((look) => observerVoice(withObserverLook(base, look)))).toEqual([
      "plain",
      "plain",
      "letter",
      "notice",
      "notice",
      "programme",
      "sunday",
    ]);
    const kept = withPlainVoice(airmail, true);
    expect(kept.private).toContainEqual(["voice", "plain"]);
    expect(observerVoice(withObserverLook(kept, "funnies"))).toBe("plain");
    expect(withPlainVoice(kept, false)).toEqual(airmail);
    expect(withPlainVoice(airmail, false)).toBe(airmail);
    // A voice this app doesn't know is the look's own, and it says nothing about how the task runs.
    expect(observerVoice({ public: [], private: [...airmail.private, ["voice", "sonnet"]] })).toBe("letter");
    expect(observerUnderstands(readTask(kept))).toBe(true);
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
  it("with nothing said: their weather, which says where they are, and their outlets, which say what they read; their teams and topics show", () => {
    expect(privateSections(base)).toEqual(["weather", "outlets"]);
  });

  it("a choice is one tag on the private side, and reads back in the order sections are listed", () => {
    const out = withPrivateSections(base, ["outlets", "topics", "weather", "teams"]);
    expect(out.private.at(-1)).toEqual(["private", "weather", "teams", "topics", "outlets"]);
    expect(out.public).toEqual([]);
    expect(privateSections(out)).toEqual(["weather", "teams", "topics", "outlets"]);
  });

  it("nothing private is a choice too, kept apart from nothing said", () => {
    const open = withPrivateSections(base, []);
    expect(open.private.at(-1)).toEqual(["private"]);
    expect(privateSections(open)).toEqual([]);
  });

  it("the choice nothing said already makes removes the tag, and saying what it says is no edit", () => {
    const set = withPrivateSections(base, ["teams"]);
    expect(withPrivateSections(set, ["teams"])).toBe(set);
    expect(withPrivateSections(set, ["weather", "outlets"])).toEqual(base);
    expect(withPrivateSections(base, ["outlets", "weather"])).toBe(base);
  });

  it("showing their outlets is a choice, and is written down", () => {
    const shown = withPrivateSections(base, ["weather"]);
    expect(shown.private.at(-1)).toEqual(["private", "weather"]);
    expect(privateSections(shown)).toEqual(["weather"]);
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

describe("the outlets a reader follows, each saved as its site and its name", () => {
  const guardian = { site: "theguardian.com", name: "The Guardian" };
  const npr = { site: "npr.org", name: "NPR" };

  it("each is one tag on the private side, and they read back in order", () => {
    const tags = withObserverOutlets(base, [guardian, npr]);
    expect(tags.public).toEqual([]);
    expect(tags.private).toEqual([
      ["task", "observer"],
      ["paused"],
      ["outlet", "theguardian.com", "The Guardian"],
      ["outlet", "npr.org", "NPR"],
    ]);
    expect(observerOutlets(tags)).toEqual([guardian, npr]);
    expect(observerOutlets(base)).toEqual([]);
  });

  it("a site is kept as a bare host, whatever was written: no scheme, no www, no path, lower case", () => {
    expect(siteOf("https://www.TheGuardian.com/world/2026/dec/01/story?x=1")).toBe("theguardian.com");
    expect(siteOf("  npr.org/ ")).toBe("npr.org");
    expect(siteOf("news.sky.com")).toBe("news.sky.com");
    // Not a site: a name, a word, an address with nothing after the dot, or one holding what no host can.
    expect(siteOf("The Guardian")).toBeNull();
    expect(siteOf("guardian")).toBeNull();
    expect(siteOf("guardian.")).toBeNull();
    expect(siteOf("observer:abc.com sort:rank")).toBeNull();
    expect(siteOf("")).toBeNull();
  });

  it("outlets are cleaned as they are written: a real site each, each site once, five at most, a name for each", () => {
    const messy = [
      { site: "https://www.TheGuardian.com/uk", name: "  The <b>Guardian</b> " },
      { site: "theguardian.com", name: "Guardian again" },
      { site: "not a site", name: "Nowhere" },
      { site: "npr.org", name: "" },
      { site: "a.example", name: "n".repeat(90) },
      { site: "b.example", name: "B" },
      { site: "c.example", name: "C" },
      { site: "d.example", name: "D" },
    ];
    const kept = observerOutlets(withObserverOutlets(base, messy));
    expect(kept.map((o) => o.site)).toEqual(["theguardian.com", "npr.org", "a.example", "b.example", "c.example"]);
    expect(kept[0].name).toBe("The Guardian");
    // With no name, the site is what it is called.
    expect(kept[1].name).toBe("npr.org");
    expect(kept[2].name).toHaveLength(OUTLET_NAME_MAX);
    expect(kept).toHaveLength(LIST_MOST);
  });

  it("an edit replaces what was there and leaves every other tag alone; none removes them all", () => {
    const start: TaskTags = {
      public: [
        ["cron", "0 7 * * *"],
        ["outlet", "old.example", "Old"],
      ],
      private: [
        ["task", "observer"],
        ["outlet", "older.example", "Older"],
        ["teams", "Chicago Bulls"],
      ],
    };
    const edited = withObserverOutlets(start, [guardian]);
    expect(edited.public).toEqual([["cron", "0 7 * * *"]]);
    expect(edited.private).toEqual([
      ["task", "observer"],
      ["teams", "Chicago Bulls"],
      ["outlet", "theguardian.com", "The Guardian"],
    ]);
    const none = withObserverOutlets(edited, []);
    expect(none.private).toEqual([
      ["task", "observer"],
      ["teams", "Chicago Bulls"],
    ]);
  });

  it("saying what the schedule already says is no edit: the same tags come back", () => {
    const tags = withObserverOutlets(base, [guardian, npr]);
    expect(withObserverOutlets(tags, [guardian, npr])).toBe(tags);
    expect(withObserverOutlets(base, [])).toBe(base);
    expect(withObserverOutlets(tags, [npr, guardian])).not.toBe(tags);
  });

  it("they are tags, not params: a schedule holding them is still one every printer runs", () => {
    const tags = withObserverOutlets(base, [guardian]);
    expect(observerUnderstands(readTask(tags))).toBe(true);
  });

  it("what another app wrote is read with the same care", () => {
    const tags: TaskTags = {
      public: [["outlet", "NPR.org"]],
      private: [
        ...base.private,
        ["outlet"],
        ["outlet", "nonsense", "X"],
        ["outlet", "www.lemonde.fr", "Le Monde", "more"],
      ],
    };
    expect(observerOutlets(tags)).toEqual([
      { site: "lemonde.fr", name: "Le Monde" },
      { site: "npr.org", name: "npr.org" },
    ]);
  });
});
