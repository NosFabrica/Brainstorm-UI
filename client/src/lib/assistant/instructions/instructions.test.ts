/**
 * The Assistant's instructions, checked as a whole (docs/agents/assistant-instructions.md): what the
 * build checks of each file (./plugin), and what only the app can say: that the tools they name are
 * real, that each area is a capability's, and that a body names no tool it isn't sent with.
 */
import { describe, expect, it } from "vitest";
import { CAPABILITIES } from "@/lib/assistant/capabilities";
import { assistantTurn } from "@/lib/assistant/turn";
import type { ModelRequest, TurnDeps } from "@/lib/assistant/types";
import type { RelayBench } from "@/lib/assistant/relays/tools";
import { LISTS } from "@/test/assistantEval/fixtures";
import { parseInstruction } from "./format";
import { readInstructions } from "./plugin";
import { INSTRUCTIONS, readInstruction } from "./registry";

type Listed = { id: string; tags: string[][] };

/** Every tool there is: the drawer's whole offer. */
async function everyTool(): Promise<Set<string>> {
  let asked: ModelRequest | null = null;
  const deps: TurnDeps<Listed> = {
    model: async (request) => {
      asked = request;
      return { text: "ok", toolCalls: [] };
    },
    lists: LISTS,
    posting: true,
    pages: true,
    feed: async () => ({ notes: [], follows: 0 }),
    settings: async () => ({ kind: "choice", value: "" }),
    search: { run: async () => ({ found: [], more: false }) },
    relays: { me: "a".repeat(64) } as RelayBench,
    tail: () => "t",
  };
  await assistantTurn([], "hi", deps);
  return new Set(asked!.tools.map((t) => t.name));
}

const all = readInstructions();

describe("the Assistant's instructions", () => {
  it("are read by the build without a problem, and served as they are", () => {
    expect(all.length).toBeGreaterThan(0);
    expect(INSTRUCTIONS.map((i) => i.id)).toEqual(all.map((i) => i.id));
  });

  it("each belong to a capability, or to the core", () => {
    const areas = new Set(["core", ...CAPABILITIES.map((c) => c.id)]);
    expect(all.filter((i) => !areas.has(i.area)).map((i) => i.id)).toEqual([]);
  });

  it("name only tools there are", async () => {
    const tools = await everyTool();
    expect(all.flatMap((i) => i.tools.filter((t) => !tools.has(t)).map((t) => `${i.id}: ${t}`))).toEqual([]);
  });

  it("name in their words only tools they are sent with", async () => {
    const tools = [...(await everyTool())];
    const named = all.flatMap((i) =>
      tools
        .filter((t) => new RegExp(`\\b${t}\\b`).test(i.body) && !i.tools.includes(t))
        .map((t) => `${i.id} names ${t}`),
    );
    // Known, and put right with the core's rewrite (docs/assistant/ASSISTANT-ARCHITECTURE.md, finding 8).
    expect(named).toEqual(["search.searching names open_page"]);
  });

  it("are read whole, body and all, by id", async () => {
    for (const { id, body } of all) expect((await readInstruction(id))?.body).toBe(body);
    expect(await readInstruction("no.such")).toBeUndefined();
  });
});

describe("an instruction file", () => {
  const file = (head: string, body = "Do the thing.") => `---\n${head}\n---\n\n${body}\n`;

  it("is read with its front matter", () => {
    expect(
      parseInstruction(
        file(
          'id: search.trending\narea: search\nsummary: "What\'s trending"\ntools: [search_relay, chart_search]\nasks:\n  - what is trending\n  - top hashtags',
        ),
        "search",
      ),
    ).toEqual({
      instruction: {
        id: "search.trending",
        area: "search",
        summary: "What's trending",
        tools: ["search_relay", "chart_search"],
        asks: ["what is trending", "top hashtags"],
        load: "asked",
        order: 100,
        body: "Do the thing.",
      },
    });
  });

  it("says what is wrong with it", () => {
    const wrong = parseInstruction(file("id: Search.x\narea: feed\nload: offered\ncolour: red"), "search");
    expect("problems" in wrong && wrong.problems).toEqual([
      'There is no field "colour". The fields are: id, area, summary, tools, asks, load, order, owner.',
      'Its id "Search.x" doesn\'t start with its area, "feed.".',
      'Its id "Search.x" isn\'t <area>.<name> in lowercase letters, digits and hyphens.',
      'Its area is "feed", but it is in the folder "search".',
      "It has no summary.",
      "It is told where its tools are offered, so it needs tools.",
    ]);
    expect(parseInstruction("no front matter")).toEqual({
      problems: ["It has no front matter: start it with --- and its fields, then --- again."],
    });
  });

  it("read when asked about, says what it's asked by", () => {
    const wrong = parseInstruction(file("id: feed.x\narea: feed\nsummary: s"));
    expect("problems" in wrong && wrong.problems).toEqual([
      "It is read when asked about, so it needs asks: what a person says that it's for.",
    ]);
  });
});
