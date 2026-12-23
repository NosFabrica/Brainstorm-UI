/** Planning, drafting and suggesting changes to an article: what the chat may do to one, and what only its writer may. */
import { openDesk } from "@/lib/assistant/writing/writing";
import { beforeEach, describe, expect, it } from "vitest";
import { newArticle, type ArticleDraft } from "@/lib/articles/article";
import type { AgentMessage, ToolCall } from "@/lib/assistant/types";
import { articles, type ArticleBench } from "./articles";

let kept: ArticleDraft[];
let room: boolean;
let tails: number;
const mine = (over: Partial<ArticleDraft> = {}): ArticleDraft => ({
  ...newArticle("a1"),
  title: "Night trams",
  body: "One.\n\n## Two\n\nThree.",
  ...over,
});
const bench = (here: string | null = null): ArticleBench => ({
  here,
  begun: () => kept,
  keep: (draft) => {
    if (room) kept = [draft, ...kept.filter((d) => d.id !== draft.id)];
    return room;
  },
  tidy: async (text) => text.trim(),
  newId: () => `new${++tails}`,
});
const open = (here: string | null = null, said = "", history: AgentMessage[] = []) => {
  const turn = {
    history,
    said,
    tail: () => `t${++tails}`,
    doing: () => {},
    ended: false,
    mine: { posts: [], articles: [] },
    toAsk: () => null,
    desk: openDesk(
      () => [],
      () => [],
      () => ({ posts: [], articles: [] }),
    ),
  };
  const cap = articles.open({ articles: bench(here) } as never, turn)!;
  const call = (name: string, input: unknown = {}) => cap.run({ id: "c", name, input } as ToolCall, 0) as Promise<any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  return { cap, call, names: () => cap.tools.map((t) => t.name) };
};

beforeEach(() => {
  kept = [];
  room = true;
  tails = 0;
});

it("isn't offered where articles aren't, and offers changes only once there is one to change", () => {
  expect(articles.open({} as never, {} as never)).toBeNull();
  expect(open().names()).toEqual(["plan_article", "draft_article"]);
  kept = [mine()];
  expect(open().names()).toEqual(["plan_article", "draft_article", "read_article", "change_article"]);
});

describe("planning one", () => {
  it("shows the angles, or an outline, to choose from and keeps nothing", async () => {
    const { cap, call } = open();
    const angles = [
      { name: "The mystery", about: "Who chose one o'clock" },
      { name: "The walk home", about: "A city at 1 am" },
    ];
    expect(await call("plan_article", { angles })).toMatchObject({ status: "shown" });
    await call("plan_article", { title: "Night trams", outline: ["The tram I miss", "Who picked one"] });
    expect(cap.parts!().plans).toEqual([
      { angles },
      { title: "Night trams", outline: ["The tram I miss", "Who picked one"] },
    ]);
    expect(kept).toEqual([]);
    expect(await call("plan_article", { angles: [] })).toMatchObject({ status: "problems" });
  });
});

describe("the outline of a subject they said nothing about", () => {
  const NOTES =
    "write it from this: the last tram left at eleven, the depot chose the hour, nobody wrote down why. ".repeat(3);
  const asked = (...texts: string[]): AgentMessage[] => texts.map((text) => ({ role: "user", text }));
  const outline = async (said: string, ...before: string[]) =>
    (await open(null, said, asked(...before)).call("plan_article", { title: "Trams", outline: ["One", "Two"] }))
      .message;

  it("is what there is to write from, and only then", async () => {
    expect(await outline("the first one", "an article on night trams")).toContain("generally known");
    expect(await outline("the first one", NOTES)).not.toContain("generally known");
    expect(await outline(NOTES)).not.toContain("generally known");
    // What they said earlier, of something else, isn't about this.
    expect(await outline("the first one", NOTES, "thanks", "now an article on night trams")).toContain(
      "generally known",
    );
  });

  it("isn't said of angles, which they have yet to choose between", async () => {
    const angles = [1, 2].map((n) => ({ name: `Angle ${n}`, about: "x" }));
    const { message } = await open(null, "an article on night trams").call("plan_article", { angles });
    expect(message).not.toContain("generally known");
  });
});

describe("drafting one", () => {
  const input = { title: "Trams", subtitle: "At night", story: "# Trams\n\nOne.", topics: ["#Lisbon"] };
  it("keeps it as a draft of the writer's, without its title over again", async () => {
    const { cap, call } = open();
    expect(await call("draft_article", input)).toMatchObject({ status: "drafted", id: "new1", published: false });
    expect(kept[0]).toMatchObject({
      id: "new1",
      title: "Trams",
      subtitle: "At night",
      body: "One.",
      topics: ["lisbon"],
    });
    expect(cap.parts!().articles).toEqual([{ id: "new1", title: "Trams", did: "drafted" }]);
  });
  it("goes into the empty one on screen, and never over one with words", async () => {
    await open("a1").call("draft_article", input);
    expect(kept.map((d) => d.id)).toEqual(["a1"]);
    kept = [mine()];
    await open("a1").call("draft_article", input);
    expect(kept.find((d) => d.id === "a1")!.title).toBe("Night trams");
    expect(kept).toHaveLength(2);
  });
  it("says what stopped it", async () => {
    expect(await open().call("draft_article", { title: "T", story: " " })).toMatchObject({ status: "problems" });
    room = false;
    expect(await open().call("draft_article", input)).toMatchObject({ status: "problems" });
  });
});

describe("reading and changing one", () => {
  beforeEach(() => {
    kept = [mine()];
  });
  it("reads it by numbered blocks", async () => {
    expect(await open("a1").call("read_article")).toMatchObject({
      status: "read",
      id: "a1",
      title: "Night trams",
      blocks: { 1: "One.", 2: "## Two", 3: "Three." },
    });
  });
  it("suggests a change beside the words, and changes none of them", async () => {
    const { cap, call } = open("a1");
    await call("read_article");
    expect(await call("change_article", { from: 3, to: 3, text: "3." })).toMatchObject({ status: "suggested" });
    expect(kept[0].body).toBe("One.\n\n## Two\n\nThree.");
    expect(kept[0].changes).toMatchObject([{ part: "story", was: ["Three."], after: "## Two", text: "3." }]);
    expect(cap.parts!().articles).toEqual([{ id: "a1", title: "Night trams", did: "suggested" }]);
  });
  it("adds after a block, or at the end", async () => {
    const { call } = open("a1");
    await call("read_article");
    await call("change_article", { after: 1, text: "And a half." });
    await call("change_article", { after: 3, text: "Four." });
    expect(kept[0].changes).toMatchObject([
      { was: [], after: "One.", text: "And a half." },
      { was: [], after: "Three.", text: "Four." },
    ]);
  });
  it("puts a second thought in the first one's place", async () => {
    const { call } = open("a1");
    await call("read_article");
    await call("change_article", { from: 1, to: 1, text: "A." });
    await call("change_article", { from: 1, to: 2, text: "B." });
    expect(kept[0].changes!.map((c) => c.text)).toEqual(["B."]);
  });
  it("can't bring a photo in, and leaves those there", async () => {
    const tram = "![A tram](https://photos.test/a.jpg)";
    kept = [mine({ body: `One.\n\n${tram}` })];
    const { call } = open("a1");
    await call("read_article");
    const made = "![x](https://made.up/x.jpg)";
    expect((await call("change_article", { after: 1, text: made })).message).toContain("you can't add a photo");
    expect((await call("change_article", { from: 1, text: made })).status).toBe("problems");
    await call("change_article", { from: 1, to: 2, text: `Uno.\n\n${made}\n\n${tram}` });
    expect(kept[0].changes?.[0].text).toBe(`Uno.\n\n${tram}`);
  });
  it("offers other titles, each to be picked", async () => {
    await open("a1").call("change_article", { titles: ["Last tram", "One o'clock", "Night trams"] });
    expect(kept[0].changes).toMatchObject([
      { part: "title", was: "Night trams", text: "Last tram" },
      { part: "title", was: "Night trams", text: "One o'clock" },
    ]);
  });
  it("won't change blocks it hasn't read this turn, that aren't there, or that the writer changed since", async () => {
    const { call } = open("a1");
    const change = { from: 3, to: 3, text: "3." };
    expect(await call("change_article", change)).toMatchObject({ status: "problems" });
    await call("read_article");
    expect(await call("change_article", { ...change, to: 9 })).toMatchObject({ status: "problems" });
    kept = [mine({ body: "One.\n\n## Two\n\nThree, by hand." })];
    expect(await call("change_article", change)).toMatchObject({ status: "problems" });
    expect(kept[0].changes).toBeUndefined();
  });
  it("asks which, where none is on screen and there are several", async () => {
    kept = [mine(), mine({ id: "a2", title: "Buses" })];
    const { call } = open();
    const asked = await call("read_article");
    expect(asked).toMatchObject({ status: "which", articles: [{ id: "a1" }, { id: "a2", title: "Buses" }] });
    expect(await call("read_article", { article: "a2" })).toMatchObject({ title: "Buses" });
  });
});

it("tells the model which one is open, by its title", () => {
  kept = [mine()];
  expect(open("a1").cap.context!.join(" ")).toMatch(/Night trams.*a1/);
  expect(open().cap.context ?? []).toEqual([]);
});

it("carries an article read earlier without its words", () => {
  const short = articles.short!.read_article({ status: "read", id: "a1", title: "T", blocks: { 1: "One." } });
  expect(short).toMatchObject({ id: "a1", title: "T" });
  expect(short).not.toHaveProperty("blocks");
});
