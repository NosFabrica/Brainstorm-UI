/**
 * The Assistant's instructions, checked as a whole (docs/agents/assistant-instructions.md): what the
 * build checks of each file (./plugin), and what only the app can say: that the tools they name are
 * real, that each area is a capability's, and that a body names no tool it isn't sent with.
 */
import { openDesk } from "@/lib/assistant/writing/writing";
import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import { CAPABILITIES } from "@/lib/assistant/capabilities";
import { assistantTurn } from "@/lib/assistant/turn";
import type { ModelRequest, TurnDeps } from "@/lib/assistant/types";
import type { RelayBench } from "@/lib/assistant/relays/tools";
import { LISTS } from "@/test/assistantEval/fixtures";
import { evalDeps, writingNow } from "@/test/assistantEval/toolHarness";
import { parseInstruction, problemsAcross } from "./format";
import { readInstructions, SKILLS_DIR } from "./plugin";
import { INSTRUCTIONS, libraryFor, readInstruction, slashMenu } from "./registry";
import { guideFor, READ_INSTRUCTION } from "./guide";
import { ASSISTANT_SETTINGS } from "@/lib/assistant/settings/catalog";
import { settingInstruction } from "@/lib/assistant/settings/settings";
import { ASSISTANT_PAGES } from "@/lib/assistant/pages/catalog";
import { pageInstruction } from "@/lib/assistant/pages/pages";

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
    answering: {
      allows: { reply: true, comment: true, quote: true },
      post: async () => null,
      people: async () => [],
      held: () => undefined,
    },
    acting: {
      me: "f".repeat(64),
      allows: ["follow", "unfollow", "mute", "unmute", "report", "repost", "react"],
      who: async () => [],
      post: async () => null,
      inThread: async () => [],
      seen: async () => [],
      standing: async () => ({ already: new Set<string>() }),
    },
    making: { allows: { event: true, poll: true }, zone: "UTC", now: () => 0, held: () => undefined },
    pages: true,
    articles: {
      here: null,
      begun: () => [{ id: "a1", title: "Night trams", subtitle: "", body: "One.", topics: [], at: 1 }],
      keep: () => true,
      tidy: async (text) => text,
      newId: () => "a2",
    },
    feed: async () => ({ notes: [], follows: 0 }),
    notices: async () => ({ shown: [], more: 0, others: 0 }),
    health: async () => ({ checks: [], at: 0 }),
    find: async (ask) => ({ ask, things: [], feeds: [], more: false, href: "/" }),
    saves: async () => ({
      ask: { what: "read", words: "", fresh: false, saved: true },
      things: [],
      feeds: [],
      more: false,
      href: "/saved",
    }),
    going: async () => ({
      ask: { what: "events", words: "", fresh: false, mine: true },
      things: [],
      feeds: [],
      more: false,
      href: "/",
    }),
    settings: async () => ({ kind: "choice", value: "" }),
    search: {
      run: async () => ({ found: [], more: false }),
      kept: async () => ({ locked: false, searches: [] }),
    },
    screens: {
      run: async () => Promise.reject(new Error("not here")),
      recall: () => undefined,
      here: () => [],
      kept: () => [],
    },
    relays: { me: "a".repeat(64) } as RelayBench,
    events: {
      me: "a".repeat(64),
      read: { request: async () => Promise.reject(new Error("not here")), from: async () => [] },
      write: { newest: async () => null, relay: (url) => url, held: () => undefined },
    },
    screen: { on: { kind: "topic", tag: "trams" }, read: async () => ({ found: [], total: 0 }) },
    onPage: writingNow(["gm"]),
    tail: () => "t",
  };
  // A conversation that has worked with relays already is offered their tools whole.
  await assistantTurn(
    [
      { role: "tool", callId: "c", name: "work_with_relays", output: {} },
      { role: "tool", callId: "s", name: "search_relay", output: {} },
      { role: "tool", callId: "w", name: "work_with_screens", output: {} },
    ],
    "hi",
    deps,
  );
  // The screens' gate goes once they are open, and an instruction speaks of it.
  return new Set([...asked!.tools.map((t) => t.name), "work_with_screens"]);
}

const all = readInstructions();

describe("the Assistant's instructions", () => {
  it("are read by the build without a problem, and served as they are", () => {
    expect(all.length).toBeGreaterThan(0);
    expect(INSTRUCTIONS.map((i) => i.id)).toEqual(all.map((i) => i.id));
  });

  it("are kept in one folder of their own at the top of the repo, and nowhere else", () => {
    expect(path.relative(process.cwd(), SKILLS_DIR)).toBe("brainstorm-assistant-skills");
    const beside = fs
      .readdirSync(path.join(process.cwd(), "client/src/lib/assistant/instructions"), { recursive: true })
      .filter((file) => String(file).endsWith(".md"));
    expect(beside).toEqual([]);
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
    expect(named).toEqual([]);
  });

  it("are read whole, body and all, by id", async () => {
    for (const { id, body } of all) expect((await readInstruction(id))?.body).toBe(body);
    expect(await readInstruction("no.such")).toBeUndefined();
  });
});

/** The instructions capabilities make of what they hold, found among the files'. */
const MADE = [...ASSISTANT_PAGES.map(pageInstruction), ...ASSISTANT_SETTINGS.map(settingInstruction)];

describe("finding an instruction by what is said (no model)", () => {
  /** How far down an instruction may be found for one of its own asks. */
  const TOP = 3;

  it("finds each by every one of its asks, among the first few", async () => {
    const library = libraryFor(await everyTool(), MADE);
    const missed = all
      .filter((i) => i.load === "asked")
      .flatMap((i) =>
        i.asks
          .filter((ask) => !library.find(ask, TOP).some((f) => f.meta.id === i.id))
          .map(
            (ask) =>
              `${i.id} isn't found for "${ask}": ${
                library
                  .find(ask, TOP)
                  .map((f) => f.meta.id)
                  .join(", ") || "nothing"
              }`,
          ),
      );
    expect(missed).toEqual([]);
  });

  it("finds each page by what is done on it", async () => {
    const library = libraryFor(await everyTool(), MADE);
    const missed = ASSISTANT_PAGES.filter(
      (p) => !library.find(p.holds, TOP).some((f) => f.meta.id === `pages.${p.key}`),
    ).map((p) => p.key);
    expect(missed).toEqual([]);
  });

  it("finds each setting by what it decides, and by its choices", async () => {
    const library = libraryFor(await everyTool(), MADE);
    const finds = (said: string) => library.find(said, TOP).map((f) => f.meta.id);
    const missed = ASSISTANT_SETTINGS.filter((s) => !finds(s.about).includes(`settings.${s.key}`)).map((s) => s.key);
    expect(missed).toEqual([]);
    expect(finds("switch to dark mode")).toContain("settings.theme");
    expect(finds("make my messages disappear after a week")).toContain("settings.dm-timer");
    expect(finds("who can message me")).toContain("settings.dm-reach");
    expect(finds("add a relay to my relays")).toContain("settings.relays");
  });

  it("finds nothing for what no instruction is about", async () => {
    const library = libraryFor(await everyTool(), MADE);
    expect(library.find("write me a haiku about autumn leaves")).toEqual([]);
    expect(library.find("hi")).toEqual([]);
  });

  it("finds each by its asks however few others are offered with it", () => {
    // The smallest library it can be in: only its own tools offered, and no pages beside it.
    const missed = all
      .filter((i) => i.load === "asked")
      .flatMap((i) => {
        const alone = libraryFor(new Set(i.tools));
        return i.asks
          .filter((ask) => !alone.find(ask, TOP).some((f) => f.meta.id === i.id))
          .map((ask) => `${i.id} isn't found for "${ask}" among ${alone.all.length}`);
      });
    expect(missed).toEqual([]);
  });

  it("finds only what its tools are offered for", () => {
    const bare = libraryFor(new Set());
    expect(bare.all.map((i) => i.id)).not.toContain("search.trending");
    expect(bare.all.map((i) => i.id)).toContain("core.trust-signals");
  });
});

describe("what a turn is told", () => {
  /** The system prompt of a turn's first call. */
  const toldFor = async (said: string, over: Partial<TurnDeps<Listed>> = {}, opened = false) => {
    let system = "";
    const model: TurnDeps<Listed>["model"] = async (request) => {
      system ||= request.system;
      return { text: "ok", toolCalls: [] };
    };
    await assistantTurn(
      opened ? [{ role: "tool", callId: "w", name: "work_with_screens", output: { status: "ready" } }] : [],
      said,
      { ...evalDeps(model), ...over },
    );
    return system;
  };
  const bodyOf = (id: string) => all.find((i) => i.id === id)!.body;

  it.each([false, true])("has how to tidy whom they follow, with screens open: %s", async (opened) => {
    expect(await toldFor("unfollow inactive accounts", {}, opened)).toContain(bodyOf("actions.tidying"));
  });

  it("has when to build a screen where / screen is picked, once screens are open too", async () => {
    expect(await toldFor("another", { skill: "screen" }, true)).toContain(bodyOf("screens.starting"));
  });

  it("sends muting to the tool that does it", async () => {
    const acting = await toldFor("whose posts are muted");
    expect(acting).toContain('Setting "muted"');
    expect(acting).toContain("use propose_action with action mute or unmute");
    const without = await toldFor("whose posts are muted", { acting: undefined });
    expect(without).toContain('Setting "muted"');
    expect(without).not.toContain("propose_action");
  });

  it("has nothing of what only the app reads, which it reads all the same", async () => {
    const body = bodyOf("articles.describing-photos");
    expect(await toldFor("describe this photo")).not.toContain("articles.describing-photos");
    expect((await readInstruction("articles.describing-photos"))?.body).toBe(body);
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
      'There is no field "colour". The fields are: id, area, summary, tools, asks, load, order, owner, slash, title, hint, prompt, says.',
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

describe("an instruction in the / menu", () => {
  const head = "id: posts.x\narea: posts\nsummary: s\ntools: [draft_post]\nasks: [reply to this]";
  const read = (more: string) => parseInstruction(`---\n${head}\n${more}\n---\nDo it.`, "posts");

  it("says what it's called there, what it does, and what to say with it", () => {
    expect(read('slash: reply\ntitle: Reply\nhint: Answer a post\nprompt: "What do you want to say?"')).toMatchObject({
      instruction: {
        menu: { slash: "reply", title: "Reply", hint: "Answer a post", prompt: "What do you want to say?" },
      },
    });
    // One there is nothing to add to says what it says by itself.
    expect(read('slash: feed\ntitle: My feed\nhint: h\nsays: "What\'s new?"')).toMatchObject({
      instruction: { menu: { slash: "feed", says: "What's new?" } },
    });
    expect(read("")).not.toHaveProperty("instruction.menu");
  });

  it("is refused half said, or by a name that can't be typed", () => {
    expect(read("slash: reply")).toEqual({
      problems: ["It is in the / menu, so it needs slash, title, hint, and prompt or says: it has no title, hint."],
    });
    for (const both of ["", "\nprompt: p\nsays: s"])
      expect(read(`slash: reply\ntitle: Reply\nhint: h${both}`)).toEqual({
        problems: [
          "It is in the / menu, so it needs one of prompt (what to say with it) and says (what it says by itself).",
        ],
      });
    expect(read("slash: Re ply\ntitle: Reply\nhint: h\nprompt: s")).toEqual({
      problems: ['Its slash "Re ply" isn\'t one word of lowercase letters.'],
    });
  });

  it("lists every one in the folder once, and only those whose tools are offered", async () => {
    const menu = slashMenu(await everyTool());
    expect(menu.map((m) => m.slash)).toEqual([
      "post",
      "thread",
      "reply",
      "comment",
      "quote",
      "article",
      "event",
      "poll",
      "list",
      "find",
      "search",
      "trending",
      "feed",
      "summarize",
      "replies",
      "health",
      "setting",
      "screen",
      "follow",
    ]);
    expect(slashMenu(new Set(["draft_post"])).map((m) => m.slash)).toEqual(["post"]);
  });

  it("is refused where two have one name", () => {
    const one = { id: "a.b", menu: { slash: "post", title: "", hint: "", prompt: "" } };
    expect(problemsAcross([one, { ...one, id: "a.c" }])).toEqual([
      'The / menu\'s "post" is given to more than one instruction.',
    ]);
  });
});

describe("an instruction's length", () => {
  const long = (load: string, letters: number) =>
    parseInstruction(
      `---\nid: feed.x\narea: feed\nsummary: s\ntools: [read_feed]\nasks: [my feed]\nload: ${load}\n---\n${"a".repeat(letters)}`,
      "feed",
    );

  it.each(["always", "offered", "asked"])("is held to about 1,000 tokens when it is told: %s", (load) => {
    expect(long(load, 4000)).toHaveProperty("instruction");
    expect(long(load, 4001)).toEqual({
      problems: ["It is 4001 characters: at most 4000. Split it into one file an action."],
    });
  });
});

describe("an instruction that can't be loaded", () => {
  // As after a deploy, or offline: the area's bodies are a chunk the browser can't fetch.
  const unloadable = () => {
    const library = libraryFor(new Set(["search_relay", "chart_search", "feature_results"]));
    return { ...library, read: () => Promise.reject(new Error("Failed to fetch dynamically imported module")) };
  };
  const turn = {
    history: [],
    said: "what's trending on nostr",
    tail: () => "t",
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

  it("is told by its summary before the first call, and the turn goes on", async () => {
    const guide = guideFor(unloadable, turn);
    await guide.prepare();
    expect(guide.context?.join("")).toContain("search.trending: What's trending");
  });

  it("is answered as not loaded when the model reads it", async () => {
    const guide = guideFor(unloadable, turn);
    expect(await guide.run({ id: "c", name: READ_INSTRUCTION, input: { id: "search.trending" } }, 0)).toMatchObject({
      status: "error",
      message: expect.stringContaining("couldn't be loaded"),
    });
  });
});
