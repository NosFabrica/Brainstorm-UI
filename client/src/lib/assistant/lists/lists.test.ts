import { describe, expect, it, vi } from "vitest";
import {
  assistantTurn,
  type TurnDeps,
  type AddList,
  type AgentMessage,
  type Model,
  type ModelReply,
  type ModelRequest,
} from "@/lib/assistant";
import { definitionOf, type HeaderEvent } from "@/lib/conceptResolution";

const CURATOR = "b83a28b7e4e5d20bd960c5faeb6625f95529166b8bdb045d42634a2f35919450";
const COMMUNITY = `39998:${CURATOR}:github-accounts`;

const community: HeaderEvent = {
  id: "c".repeat(64),
  pubkey: CURATOR,
  kind: 39998,
  created_at: 1,
  tags: [
    ["d", "github-accounts"],
    ["names", "GitHub account", "GitHub accounts"],
    ["required", "github-username"],
    ["b", COMMUNITY, "pointer"],
  ],
};

/** The definition the reader's app draws GitHub accounts with: a copy that also declares a description. */
const HOUSE = "3".repeat(64);
const house = definitionOf({
  ...community,
  id: HOUSE,
  pubkey: HOUSE,
  tags: [...community.tags.slice(0, 3), ["optional", "description"], ["b", COMMUNITY, "pointer"]],
});

type Listed = { id: string; tags: string[][] };

/** A model that says what it's told to, one reply per call, and keeps what it was asked. */
function scripted(...replies: ModelReply[]): Model & { asked: ModelRequest[] } {
  const asked: ModelRequest[] = [];
  const model = async (request: ModelRequest) => {
    asked.push(structuredClone(request));
    const reply = replies[asked.length - 1];
    if (!reply) throw new Error("The script ran out of replies.");
    return reply;
  };
  return Object.assign(model, { asked });
}

const drafts = (values: Record<string, string>, id = "call-1"): ModelReply => ({
  text: null,
  toolCalls: [{ id, name: "draft_item", input: { values } }],
});
const says = (text: string): ModelReply => ({ text, toolCalls: [] });

/** What a test says of the one list it adds to, and of the turn. */
type Over = Partial<AddList<Listed>> & Partial<Pick<TurnDeps<Listed>, "doing" | "tail" | "here">>;
const githubAccounts = (over: Partial<AddList<Listed>> = {}): AddList<Listed> => ({
  opened: community,
  governing: house,
  items: async () => [],
  ...over,
});
const deps = (model: Model, { doing, here, tail = () => "a1b2c3d4", ...list }: Over = {}): TurnDeps<Listed> => ({
  model,
  tail,
  doing,
  here,
  lists: [githubAccounts(list)],
});

/**
 * A conversation in which the model has already opened every list it can add to, as it must
 * before a draft is taken (the tests of that are at the foot): what most of these are about is
 * what happens after. Opened by the loop itself, so what was read is what the list records.
 */
async function opened(d: TurnDeps<Listed>): Promise<AgentMessage[]> {
  let asked = 0;
  const opener: Model = async ({ tools }) => {
    const names = (tools[0].inputSchema as { properties: { list: { enum: string[] } } }).properties.list.enum;
    return asked++
      ? { text: "They're open.", toolCalls: [] }
      : { text: null, toolCalls: names.map((list, i) => ({ id: `seen-${i}`, name: "open_list", input: { list } })) };
  };
  return (await assistantTurn([], "Open the lists.", { model: opener, lists: d.lists, tail: d.tail })).messages;
}
/** One turn of such a conversation: the first thing said in it, after the lists were opened. */
const add = async (said: string, d: TurnDeps<Listed>) => assistantTurn(await opened(d), said, d);

describe("assistantTurn", () => {
  it("turns what someone says into a drafted item for the list, and publishes nothing", async () => {
    const model = scripted(
      drafts({ "github-username": "octocat", description: "GitHub's mascot" }),
      says("Here's octocat, ready for you to look over."),
    );
    const turn = await add("add octocat, GitHub's mascot", deps(model));

    expect(turn.reply).toBe("Here's octocat, ready for you to look over.");
    expect(turn.outcomes[0]).toMatchObject({
      kind: "draft",
      draft: {
        filedUnder: COMMUNITY,
        item: {
          kind: 39999,
          tags: [
            ["d", "octocat-a1b2c3d4"],
            ["z", COMMUNITY],
            ["github-username", "octocat"],
            ["description", "GitHub's mascot"],
            ["alt", "GitHub account: octocat"],
          ],
        },
      },
    });
    // The model was told which list there is, and given two things it can do: open a list, and draft.
    expect(model.asked[0].system).toContain('"github-accounts"');
    expect(model.asked[0].tools.map((t) => t.name)).toEqual([
      "open_list",
      "draft_item",
      "find_instructions",
      "read_instruction",
    ]);
    // What it drafted came back to it before it answered.
    expect(model.asked[1].messages.at(-1)).toMatchObject({
      role: "tool",
      callId: "call-1",
      output: { status: "drafted" },
    });
    // The conversation so far is handed back, to carry into the next turn.
    expect(turn.messages.slice((await opened(deps(model))).length).map((m) => m.role)).toEqual([
      "user",
      "assistant",
      "tool",
      "assistant",
    ]);
  });

  it("drafts nothing for a thing already on the list: it hands back the items that are there", async () => {
    const there: Listed = {
      id: "there",
      tags: [
        ["z", COMMUNITY],
        ["github-username", "Octocat"],
      ],
    };
    const model = scripted(drafts({ "github-username": "octocat" }), says("octocat is already on the list."));
    const turn = await add("add octocat", deps(model, { items: async () => [there] }));

    expect(turn.outcomes).toEqual([{ kind: "listed", list: COMMUNITY, names: "octocat", items: [there] }]);
    expect(model.asked[1].messages.at(-1)).toMatchObject({ role: "tool", output: { status: "already-listed" } });
  });

  it("tells the model the item that's there is shown to the person, so it doesn't guess how it came to be listed", async () => {
    const there: Listed = { id: "there", tags: [["github-username", "octocat"]] };
    const model = scripted(drafts({ "github-username": "octocat" }), says("octocat is already on the list."));
    await add("add octocat", deps(model, { items: async () => [there] }));

    const told = (model.asked[1].messages.at(-1) as { output: { message: string } }).output.message;
    expect(told).toMatch(/shown to the person/);
    expect(told).toMatch(/Don't guess/);
    expect(told).toMatch(/they can vouch for it from its card/);
  });

  it("says it in the list's own word, where a thing on it is recommended and not vouched for", async () => {
    const there: Listed = { id: "there", tags: [["github-username", "octocat"]] };
    const model = scripted(drafts({ "github-username": "octocat" }), says(""));
    const turn = await add("add octocat", deps(model, { items: async () => [there], backing: "recommend it" }));
    const told = (model.asked[1].messages.at(-1) as { output: { message: string } }).output.message;
    expect(told).toMatch(/they can recommend it from its card/);
    expect(told).not.toMatch(/vouch/);
    // And where the model ends without a word, what the person reads says the same.
    expect(turn.reply).toBe("That's already on the list. You can recommend it from its card.");
  });

  it("drafts nothing for a thing the list can say doesn't exist", async () => {
    const model = scripted(drafts({ "github-username": "no-such-handle" }), says("There's no such account."));
    const verify = async () => ({ ok: false as const, why: "GitHub has no account named no-such-handle." });
    const turn = await add("add no-such-handle", deps(model, { verify }));

    expect(turn.outcomes).toEqual([
      {
        kind: "not-found",
        list: COMMUNITY,
        names: "no-such-handle",
        why: "GitHub has no account named no-such-handle.",
      },
    ]);
    expect(model.asked[1].messages.at(-1)).toMatchObject({ role: "tool", output: { status: "not-found" } });
  });

  it("doesn't ask whether a thing exists before the draft holds what the list requires", async () => {
    let asked = 0;
    const verify = async () => (asked++, { ok: true as const });
    const model = scripted(drafts({ description: "Someone on GitHub" }), says("Which account do you mean?"));
    const turn = await add("add that GitHub person", deps(model, { verify }));

    expect(asked).toBe(0);
    expect(turn.outcomes).toEqual([]);
    expect(turn.reply).toBe("Which account do you mean?");
    expect(model.asked[1].messages.at(-1)).toMatchObject({
      role: "tool",
      output: {
        status: "problems",
        problems: [{ field: "github-username", message: 'GitHub accounts require "github-username".', blocking: true }],
      },
    });
  });

  it("reads a value the way the list does before it looks for the thing or drafts it", async () => {
    const there: Listed = {
      id: "there",
      tags: [
        ["z", COMMUNITY],
        ["github-username", "octocat"],
      ],
    };
    const tidy = (values: Record<string, string>) => ({
      ...values,
      "github-username": values["github-username"].replace(/^@/, ""),
    });
    const listed = scripted(drafts({ "github-username": "@octocat" }), says("Already there."));
    expect((await add("add @octocat", deps(listed, { tidy, items: async () => [there] }))).outcomes).toEqual([
      { kind: "listed", list: COMMUNITY, names: "octocat", items: [there] },
    ]);

    const fresh = scripted(drafts({ "github-username": "@hubot" }), says("Drafted."));
    const turn = await add("add @hubot", deps(fresh, { tidy }));
    expect(turn.outcomes[0]).toMatchObject({ kind: "draft", values: { "github-username": "hubot" } });
  });

  it("fills in what the list can find out for itself, where the draft says nothing and the list has the field", async () => {
    const verify = async () => ({
      ok: true as const,
      suggests: { description: "The Octocat", website: "https://github.blog" },
    });
    const model = scripted(drafts({ "github-username": "octocat" }), says("Drafted."));
    const turn = await add("add octocat", deps(model, { verify }));

    // `description` is a field of the list; `website` isn't, so it's left out rather than made up.
    expect(turn.outcomes[0]).toMatchObject({
      kind: "draft",
      values: { "github-username": "octocat", description: "The Octocat" },
    });
    const drafted = turn.outcomes[0];
    expect(drafted.kind === "draft" && drafted.draft.item.tags).toContainEqual(["description", "The Octocat"]);
    expect(drafted.kind === "draft" && drafted.draft.item.tags.some((t) => t[0] === "website")).toBe(false);
    // The model is told what was filled in, so it can say so.
    expect(model.asked[1].messages.at(-1)).toMatchObject({
      role: "tool",
      output: { status: "drafted", filled: { description: "The Octocat" } },
    });
  });

  it("keeps what the person said over what the list found out", async () => {
    const verify = async () => ({ ok: true as const, suggests: { description: "The Octocat" } });
    const model = scripted(drafts({ "github-username": "octocat", description: "GitHub's mascot" }), says("Drafted."));
    const turn = await add("add octocat, GitHub's mascot", deps(model, { verify }));
    expect(turn.outcomes[0]).toMatchObject({ kind: "draft", values: { description: "GitHub's mascot" } });
  });

  it("lets a later draft in the same turn stand in for an earlier one", async () => {
    const model = scripted(
      drafts({ description: "GitHub's mascot" }),
      drafts({ "github-username": "octocat", description: "GitHub's mascot" }, "call-2"),
      says("Drafted octocat."),
    );
    const turn = await add("add GitHub's mascot, octocat", deps(model));
    expect(turn.outcomes).toMatchObject([{ kind: "draft", values: { "github-username": "octocat" } }]);
  });

  it("drafts each of several things asked for at once, and says which is which", async () => {
    const there: Listed = {
      id: "there",
      tags: [
        ["z", COMMUNITY],
        ["github-username", "dependabot"],
      ],
    };
    const model = scripted(
      {
        text: null,
        toolCalls: [
          { id: "a", name: "draft_item", input: { values: { "github-username": "hubot" } } },
          { id: "b", name: "draft_item", input: { values: { "github-username": "dependabot" } } },
          { id: "c", name: "draft_item", input: { values: { "github-username": "monalisa" } } },
        ],
      },
      says("Two drafted; dependabot is already there."),
    );
    const turn = await add("add hubot, dependabot and monalisa", deps(model, { items: async () => [there] }));

    expect(turn.outcomes.map((o) => [o.kind, o.names])).toEqual([
      ["draft", "hubot"],
      ["listed", "dependabot"],
      ["draft", "monalisa"],
    ]);
    // Each draft is its own item, with its own address.
    const ds = turn.outcomes.flatMap((o) =>
      o.kind === "draft" ? [o.draft.item.tags.find((t) => t[0] === "d")![1]] : [],
    );
    expect(new Set(ds).size).toBe(2);
    // Every call was answered, in order, before the model spoke.
    expect(model.asked[1].messages.slice(-3).map((m) => m.role === "tool" && m.callId)).toEqual(["a", "b", "c"]);
  });

  it("lets a later draft of the same thing stand in for an earlier one, and leaves the others be", async () => {
    const model = scripted(
      {
        text: null,
        toolCalls: [
          { id: "a", name: "draft_item", input: { values: { "github-username": "hubot" } } },
          { id: "b", name: "draft_item", input: { values: { "github-username": "octocat" } } },
        ],
      },
      drafts({ "github-username": "Octocat", description: "GitHub's mascot" }, "c"),
      says("Done."),
    );
    const turn = await add("add hubot and octocat, GitHub's mascot", deps(model));
    expect(turn.outcomes.map((o) => o.names)).toEqual(["hubot", "Octocat"]);
    expect(turn.outcomes[1]).toMatchObject({ kind: "draft", values: { description: "GitHub's mascot" } });
  });

  it("hands back the tail a draft's address was made with, so the same draft can be written again by hand", async () => {
    const model = scripted(drafts({ "github-username": "octocat" }), says("Drafted."));
    const turn = await add("add octocat", deps(model));
    expect(turn.outcomes[0]).toMatchObject({ kind: "draft", tail: "a1b2c3d4" });
  });

  it("tells a model that reaches for anything but drafting that there is nothing else", async () => {
    const model = scripted(
      {
        text: null,
        toolCalls: [{ id: "call-1", name: "publish_item", input: { values: { "github-username": "octocat" } } }],
      },
      says("I can only draft it for you."),
    );
    const turn = await add("add octocat and publish it", deps(model));

    expect(turn.outcomes).toEqual([]);
    expect(model.asked[1].messages.at(-1)).toMatchObject({
      role: "tool",
      name: "publish_item",
      output: { status: "error" },
    });
  });

  it("drafts nothing from a call that names a tag of the protocol's as a field, and tells the model why", async () => {
    const model = scripted(
      drafts({ "github-username": "octocat", p: "9".repeat(64), expiration: "1" }),
      says("I can't add those."),
    );
    const turn = await add("add octocat and mention someone", deps(model));

    expect(turn.outcomes).toEqual([]);
    expect(model.asked[1].messages.at(-1)).toMatchObject({
      role: "tool",
      output: {
        status: "problems",
        problems: [
          { field: "p", blocking: true },
          { field: "expiration", blocking: true },
        ],
      },
    });
  });

  it("says what happened in its own words when the model ends a turn without any", async () => {
    const model = scripted(drafts({ "github-username": "octocat" }), { text: null, toolCalls: [] });
    const turn = await add("add octocat", deps(model));
    expect(turn.reply).toBe("I've drafted octocat. It's yours to look over.");
  });

  it("keeps what it said for the model's silence in the conversation, so the next turn has no empty message in it", async () => {
    const model = scripted(drafts({ "github-username": "octocat" }), { text: null, toolCalls: [] }, says("Hello."));
    const first = await add("add octocat", deps(model));
    expect(first.messages.at(-1)).toEqual({
      role: "assistant",
      text: "I've drafted octocat. It's yours to look over.",
      toolCalls: [],
    });

    await assistantTurn(first.messages, "thanks", deps(model));
    // A provider refuses a conversation holding an assistant message with no words and no call.
    const wordless = model.asked[2].messages.filter(
      (m) => m.role === "assistant" && !m.text?.trim() && !m.toolCalls.length,
    );
    expect(wordless).toEqual([]);
  });

  it("stops a model that never answers, and says so", async () => {
    const loops = Array.from({ length: 20 }, (_, i) => drafts({ description: "No handle" }, `call-${i}`));
    const model = scripted(...loops);
    const turn = await add("add something", deps(model));

    // Six, and one more for the one list it could have had to read.
    expect(model.asked).toHaveLength(7);
    expect(turn.outcomes).toEqual([]);
    expect(turn.reply).toBe("I couldn't get that drafted. Try saying what to add another way.");
  });

  it("carries the conversation into the next turn", async () => {
    const model = scripted(says("Which account do you mean?"), drafts({ "github-username": "octocat" }), says("Done."));
    const first = await add("add that GitHub person", deps(model));
    const second = await assistantTurn(first.messages, "octocat", deps(model));

    // After the list's opening, which the conversation began with.
    expect(model.asked[1].messages.slice((await opened(deps(model))).length).map((m) => m.role)).toEqual([
      "user",
      "assistant",
      "user",
    ]);
    expect(second.outcomes).toMatchObject([{ kind: "draft" }]);
  });
  it("says what it's doing as it does it, a thing at a time", async () => {
    const steps: unknown[] = [];
    const model = scripted(
      {
        text: null,
        toolCalls: [
          { id: "call-1", name: "draft_item", input: { values: { "github-username": "octocat" } } },
          { id: "call-2", name: "draft_item", input: { values: { "github-username": "hubot" } } },
        ],
      },
      says("One drafted, one was there."),
    );
    await add(
      "add octocat and hubot",
      deps(model, {
        items: async () => [{ id: "1".repeat(64), tags: [["github-username", "hubot"]] }],
        verify: async () => ({ ok: true }),
        doing: (step) => steps.push(step),
      }),
    );

    expect(steps).toEqual([
      { at: "model" },
      { at: "list", list: COMMUNITY, names: "octocat" },
      { at: "exists", list: COMMUNITY, names: "octocat" },
      // hubot is on the list already: nobody is asked whether it exists.
      { at: "list", list: COMMUNITY, names: "hubot" },
      { at: "model" },
    ]);
  });
  it("reads the list once in a turn, however many things are asked for", async () => {
    let reads = 0;
    const model = scripted(
      {
        text: null,
        toolCalls: [
          { id: "call-1", name: "draft_item", input: { values: { "github-username": "octocat" } } },
          { id: "call-2", name: "draft_item", input: { values: { "github-username": "hubot" } } },
        ],
      },
      drafts({ "github-username": "monalisa" }, "call-3"),
      says("Two drafted, one was there."),
    );
    const turn = await add(
      "add octocat, hubot and monalisa",
      deps(model, {
        items: async () => {
          reads++;
          return [{ id: "1".repeat(64), tags: [["github-username", "hubot"]] }];
        },
      }),
    );

    expect(turn.outcomes.map((o) => o.kind)).toEqual(["draft", "listed", "draft"]);
    expect(reads).toBe(1);

    // A turn that drafts nothing reads nothing; the next that drafts reads again, as something may have been published.
    await assistantTurn(
      turn.messages,
      "thanks",
      deps(scripted(says("Any time.")), { items: async () => (reads++, []) }),
    );
    expect(reads).toBe(1);
    await assistantTurn(
      turn.messages,
      "add dependabot",
      deps(scripted(drafts({ "github-username": "dependabot" }), says("Done.")), { items: async () => (reads++, []) }),
    );
    expect(reads).toBe(2);
  });
});

/** A list whose things share names: a place is the one the map has, by the map's id. */
const PLACES = `39998:${CURATOR}:food-and-drink-places`;
const places: HeaderEvent = {
  id: "d".repeat(64),
  pubkey: CURATOR,
  kind: 39998,
  created_at: 1,
  tags: [
    ["d", "food-and-drink-places"],
    ["names", "Food and Drink Place", "Food and Drink Places"],
    ["required", "name"],
    ["required", "category"],
    ["recommended", "locality"],
    ["recommended", "osm-id"],
    ["optional", "description"],
    ["b", PLACES, "pointer"],
  ],
};
const onTheMap = { name: "Coque", category: "restaurant", locality: "San Salvador de Jujuy", "osm-id": "node:1" };
const foodAndDrink = (over: Partial<AddList<Listed>> = {}): AddList<Listed> => ({
  opened: places,
  sameBy: "osm-id",
  items: async () => {
    throw new Error("A list asked for by the thing is not read whole.");
  },
  find: async () => [],
  ...over,
});
const placeDeps = (model: Model, { doing, here, tail = () => "a1b2c3d4", ...list }: Over = {}): TurnDeps<Listed> => ({
  model,
  tail,
  doing,
  here,
  lists: [foodAndDrink(list)],
});

describe("assistantTurn, for a list that says which thing is meant", () => {
  it("asks which thing it is before looking on the list, and drafts it as it was found", async () => {
    const steps: unknown[] = [];
    const sought: unknown[] = [];
    const model = scripted(
      drafts({ name: "coque", locality: "Jujuy", description: "Best sorrentinos" }),
      says("Done."),
    );
    const turn = await add(
      "add coque in jujuy, best sorrentinos",
      placeDeps(model, {
        resolve: async (values) => ({ found: "one", values: { ...values, ...onTheMap } }),
        find: async (values) => (sought.push(values), []),
        doing: (step) => steps.push(step),
      }),
    );

    // Looked for on the list as the thing the map has, not as it was typed.
    expect(sought).toEqual([{ ...onTheMap, description: "Best sorrentinos" }]);
    expect(turn.outcomes).toMatchObject([
      { kind: "draft", names: "node:1", values: { ...onTheMap, description: "Best sorrentinos" } },
    ]);
    expect(turn.outcomes[0].kind === "draft" && turn.outcomes[0].draft.item.tags).toEqual(
      expect.arrayContaining([
        ["z", PLACES],
        ["name", "Coque"],
        ["osm-id", "node:1"],
        ["description", "Best sorrentinos"],
      ]),
    );
    // What it's doing is said by what people call the thing, never by its id.
    expect(steps).toEqual([
      { at: "model" },
      { at: "exists", list: PLACES, names: "coque" },
      { at: "list", list: PLACES, names: "Coque" },
      { at: "model" },
    ]);
  });

  it("hands the model the choices when more than one thing matches, and drafts the one it's told", async () => {
    const other = { ...onTheMap, locality: "Salta", "osm-id": "node:2" };
    const model = scripted(
      drafts({ name: "coque" }),
      drafts({ name: "coque", "osm-id": "node:2" }, "call-2"),
      says("Drafted the one in Salta."),
    );
    const turn = await add(
      "add coque",
      placeDeps(model, {
        resolve: async (values) =>
          values["osm-id"]
            ? { found: "one", values: { ...values, ...other } }
            : { found: "several", choices: [onTheMap, other] },
      }),
    );

    expect(model.asked[1].messages.at(-1)).toMatchObject({
      role: "tool",
      output: { status: "several", choices: [onTheMap, other] },
    });
    // Told which, the choice is made: what's left of it is the draft.
    expect(turn.outcomes).toMatchObject([{ kind: "draft", names: "node:2", values: other }]);
    expect(turn.outcomes).toHaveLength(1);
  });

  it("ends a turn on the choices when it isn't told which, for whoever shows them", async () => {
    const other = { ...onTheMap, locality: "Salta", "osm-id": "node:2" };
    const model = scripted(drafts({ name: "coque" }), says("Which one?"));
    const turn = await add(
      "add coque",
      placeDeps(model, { resolve: async () => ({ found: "several", choices: [onTheMap, other] }) }),
    );
    expect(turn.outcomes).toEqual([{ kind: "which", list: PLACES, names: "coque", choices: [onTheMap, other] }]);
  });

  it("tells the model the choices are shown to the person, so its reply only asks which", async () => {
    const other = { ...onTheMap, locality: "Salta", "osm-id": "node:2" };
    const model = scripted(drafts({ name: "coque" }), says("Which one?"));
    await add(
      "add coque",
      placeDeps(model, { resolve: async () => ({ found: "several", choices: [onTheMap, other] }) }),
    );
    const told = (model.asked[1].messages.at(-1) as { output: { message: string } }).output.message;
    expect(told).toMatch(/shown to the person as buttons/);
    expect(told).toMatch(/one short question/);
  });

  it("drafts nothing for a thing that can't be found", async () => {
    const model = scripted(drafts({ name: "nowhere cafe" }), says("I couldn't find it."));
    const turn = await add(
      "add nowhere cafe",
      placeDeps(model, { resolve: async () => ({ found: "none", why: "The map has no place by that name." }) }),
    );

    expect(turn.outcomes).toEqual([
      { kind: "not-found", list: PLACES, names: "nowhere cafe", why: "The map has no place by that name." },
    ]);
    expect(model.asked[1].messages.at(-1)).toMatchObject({ output: { status: "not-found" } });
  });

  it("calls a thing listed when the list has that very thing, not one that shares its name", async () => {
    const namesake = {
      id: "1".repeat(64),
      tags: [
        ["name", "Coque"],
        ["osm-id", "node:9"],
      ],
    };
    const same = {
      id: "2".repeat(64),
      tags: [
        ["name", "Coque (old sign)"],
        ["osm-id", "node:1"],
      ],
    };
    const resolve: AddList<Listed>["resolve"] = async (values) => ({
      found: "one",
      values: { ...values, ...onTheMap },
    });

    const drafted = await add(
      "add coque",
      placeDeps(scripted(drafts({ name: "coque" }), says("Drafted.")), { resolve, find: async () => [namesake] }),
    );
    expect(drafted.outcomes).toMatchObject([{ kind: "draft" }]);

    const listed = await add(
      "add coque",
      placeDeps(scripted(drafts({ name: "coque" }), says("It's there.")), {
        resolve,
        find: async () => [namesake, same],
      }),
    );
    expect(listed.outcomes).toEqual([{ kind: "listed", list: PLACES, names: "node:1", items: [same] }]);
  });

  it("keeps of what was found only what the list records", async () => {
    const model = scripted(drafts({ name: "coque" }), says("Done."));
    const turn = await add(
      "add coque",
      placeDeps(model, {
        resolve: async (values) => ({ found: "one", values: { ...values, ...onTheMap, wheelchair: "yes" } }),
      }),
    );
    expect(turn.outcomes).toMatchObject([{ kind: "draft", values: onTheMap }]);
  });
  it("tells the model what was recorded of the thing it found, so it can say so and not ask for it", async () => {
    const model = scripted(drafts({ name: "coque" }), says("Done."));
    await add(
      "add coque",
      placeDeps(model, { resolve: async (values) => ({ found: "one", values: { ...values, ...onTheMap } }) }),
    );
    expect(model.asked[1].messages.at(-1)).toMatchObject({ output: { status: "drafted", values: onTheMap } });
  });

  it("keeps to itself what only the app can put right: a link template nobody handed it", async () => {
    const linked = {
      ...places,
      tags: [...places.tags, ["link", "e".repeat(64), "wss://relay.example", "id", "osm-id"]],
    };
    const model = scripted(drafts({ name: "coque" }), says("Done."));
    const turn = await add(
      "add coque",
      placeDeps(model, {
        opened: linked,
        resolve: async (values) => ({ found: "one", values: { ...values, ...onTheMap } }),
      }),
    );

    // The draft itself still knows: whoever shows it can say so.
    expect(turn.outcomes[0].kind === "draft" && turn.outcomes[0].draft.problems.map((p) => p.code)).toContain(
      "template-not-given",
    );
    expect(JSON.stringify(model.asked[1].messages.at(-1))).not.toContain("template");
  });
  it("drafts a thing it was told of when the lookup has none, says what should be known of the draft, and names it by what it's called", async () => {
    const told = { name: "Osaka", category: "restaurant", locality: "Austin" };
    const model = scripted(drafts(told), says("Drafted from what you told me."));
    const turn = await add(
      "add osaka in austin",
      placeDeps(model, {
        resolve: async (values) => ({ found: "one", values, note: "The pin is on the street, not at the door." }),
      }),
    );

    // No map id to be the same thing by: it goes by its name, so saying it again puts the draft right
    // and doesn't make a second one.
    expect(turn.outcomes).toMatchObject([
      { kind: "draft", names: "Osaka", values: told, note: "The pin is on the street, not at the door." },
    ]);
    expect(model.asked[1].messages.at(-1)).toMatchObject({
      output: { status: "drafted", note: "The pin is on the street, not at the door." },
    });
  });

  it("keeps two things of one name apart by what the list tells them apart by, where no field says which each is", async () => {
    const joes = (locality: string, more: Record<string, string> = {}) => ({
      name: "Joe's",
      category: "restaurant",
      locality,
      ...more,
    });
    const model = scripted(
      {
        text: null,
        toolCalls: [joes("Austin"), joes("Dallas"), joes("Austin", { description: "Pizza by the slice" })].map(
          (values, i) => ({
            id: `call-${i}`,
            name: "draft_item",
            input: { values },
          }),
        ),
      },
      says("Drafted."),
    );
    const turn = await add(
      "add joe's in austin and joe's in dallas; the one in austin does pizza",
      placeDeps(model, {
        // The map has neither: each is drafted from what was said of it.
        resolve: async (values) => ({ found: "one", values }),
        apart: (values) => values.locality ?? null,
      }),
    );
    // Two places, not one drafted over the other; and the one said again is put right, not doubled.
    expect(turn.outcomes.map((o) => (o.kind === "draft" ? o.values : null))).toEqual([
      joes("Austin", { description: "Pizza by the slice" }),
      joes("Dallas"),
    ]);
    expect(new Set(turn.outcomes.map((o) => o.names)).size).toBe(2);
  });

  it("takes a draft said again with what told it apart put right for the same thing, where the list can say so", async () => {
    // The test's list has no field for a street: what a place is described by stands in for its door.
    const joes = (description: string, locality: string) => ({
      name: "Joe's",
      category: "restaurant",
      description,
      locality,
    });
    const calls = (...all: Record<string, string>[]): ModelReply => ({
      text: null,
      toolCalls: all.map((values, i) => ({
        id: `call-${i}-${values.locality}`,
        name: "draft_item",
        input: { values },
      })),
    });
    const list = {
      resolve: async (values: Record<string, string>) => ({ found: "one" as const, values }),
      apart: (values: Record<string, string>) => values.locality ?? null,
      // The same door is the same place, whatever town it was first said to be in.
      corrects: (was: Record<string, string>, now: Record<string, string>) =>
        was.name === now.name && was.description === now.description,
    };
    // Put right in a later step of the turn, the draft is the same one.
    const model = scripted(
      calls(joes("12 Main St", "Austn"), joes("4 Elm St", "Dallas")),
      calls(joes("12 Main St", "Austin")),
      says("Drafted."),
    );
    const turn = await add("add joe's at 12 main st in austn, and at 4 elm st in dallas", placeDeps(model, list));
    expect(turn.outcomes.map((o) => (o.kind === "draft" ? o.values.locality : null))).toEqual(["Austin", "Dallas"]);

    // Asked for side by side, two of one name at one street number in two towns are two places:
    // nothing was said in between for either to be putting right.
    const together = scripted(calls(joes("1 Main St", "Springfield"), joes("1 Main St", "Shelbyville")), says("Both."));
    const both = await add("add joe's at 1 main st in springfield and in shelbyville", placeDeps(together, list));
    expect(both.outcomes.map((o) => (o.kind === "draft" ? o.values.locality : null))).toEqual([
      "Springfield",
      "Shelbyville",
    ]);
  });

  it("leaves the choices standing when a thing with no name to go by ends some other way", async () => {
    const model = scripted(
      {
        text: null,
        toolCalls: [{ name: "coque" }, { category: "cafe" }].map((values, i) => ({
          id: `call-${i}`,
          name: "draft_item",
          input: { values },
        })),
      },
      says("Which Coque?"),
    );
    const turn = await add(
      "add coque, and a cafe",
      placeDeps(model, {
        resolve: async (values) =>
          values.name
            ? // As a lookup may hand them over: by what tells them apart to a person, not by the map's id.
              {
                found: "several",
                choices: [
                  { name: "Coque", locality: "Jujuy" },
                  { name: "Coque", locality: "Salta" },
                ],
              }
            : { found: "none", why: "A place needs a name to be looked for." },
      }),
    );
    expect(turn.outcomes.map((o) => o.kind)).toEqual(["which", "not-found"]);
  });

  it("asks the list whether two items are the same thing, where one field can't say", async () => {
    const bySite = {
      id: "3".repeat(64),
      tags: [
        ["name", "Osaka Mansun"],
        ["website", "https://osaka.example/"],
      ],
    };
    const other = {
      id: "4".repeat(64),
      tags: [
        ["name", "Osaka"],
        ["website", "https://other.example/"],
      ],
    };
    const told = { name: "Osaka", category: "restaurant", website: "https://osaka.example/" };
    const website: HeaderEvent = { ...places, tags: [...places.tags, ["optional", "website"]] };
    const turn = await add(
      "add osaka",
      placeDeps(scripted(drafts(told), says("It's there.")), {
        opened: website,
        resolve: async (values) => ({ found: "one", values }),
        find: async () => [other, bySite],
        same: (values, item) => item.tags.some((t) => t[0] === "website" && t[1] === values.website),
      }),
    );
    expect(turn.outcomes).toEqual([{ kind: "listed", list: PLACES, names: "Osaka", items: [bySite] }]);
  });
});

describe("assistantTurn, with more than one list to add to", () => {
  /** A call that says which list its thing is for. */
  const draftsOn = (list: string, values: Record<string, string>, id: string) => ({
    id,
    name: "draft_item",
    input: { list, values },
  });
  const both = (model: Model, over: Partial<TurnDeps<Listed>> = {}): TurnDeps<Listed> => ({
    model,
    tail: () => "a1b2c3d4",
    lists: [
      githubAccounts(),
      foodAndDrink({ resolve: async (values) => ({ found: "one", values: { ...values, ...onTheMap } }) }),
    ],
    ...over,
  });

  it("drafts each thing for the list the model says it's for, in one turn", async () => {
    const model = scripted(
      {
        text: null,
        toolCalls: [
          draftsOn("github-accounts", { "github-username": "octocat" }, "call-1"),
          draftsOn("food-and-drink-places", { name: "coque" }, "call-2"),
        ],
      },
      says("An account and a place, both drafted."),
    );
    const turn = await add("add octocat, and coque in jujuy", both(model));

    expect(turn.outcomes.map((o) => [o.kind, o.list, o.names])).toEqual([
      ["draft", COMMUNITY, "octocat"],
      ["draft", PLACES, "node:1"],
    ]);
    expect(turn.outcomes.map((o) => o.kind === "draft" && o.draft.filedUnder)).toEqual([COMMUNITY, PLACES]);
    // The model was told of each list, under the name it says it by: to open, and to draft for.
    const { system, tools } = model.asked[0];
    expect(system).toContain('"github-accounts"');
    expect(system).toContain('"food-and-drink-places"');
    expect(tools.find((t) => t.name === "open_list")?.inputSchema).toMatchObject({
      properties: { list: { enum: ["github-accounts", "food-and-drink-places"] } },
      required: ["list"],
    });
    expect(tools.find((t) => t.name === "draft_item")?.inputSchema).toMatchObject({
      properties: { list: { enum: ["github-accounts", "food-and-drink-places"] } },
      required: ["list", "values"],
    });
  });

  it("drafts nothing for a call that doesn't say which list, and tells the model which there are", async () => {
    const model = scripted(drafts({ "github-username": "octocat" }), says("Which list is it for?"));
    const turn = await add("add octocat", both(model));

    expect(turn.outcomes).toEqual([]);
    expect(model.asked[1].messages.at(-1)).toMatchObject({
      role: "tool",
      output: { status: "error", message: expect.stringMatching(/github-accounts.*food-and-drink-places/) },
    });
  });

  it("keeps two lists' things apart when they are called the same", async () => {
    const model = scripted(
      {
        text: null,
        toolCalls: [
          draftsOn("github-accounts", { "github-username": "coque" }, "call-1"),
          draftsOn("food-and-drink-places", { name: "coque", category: "cafe", "osm-id": "coque" }, "call-2"),
        ],
      },
      says("Both drafted."),
    );
    const turn = await add(
      "add coque the account and coque the place",
      both(model, { lists: [githubAccounts(), foodAndDrink()] }),
    );
    expect(turn.outcomes.map((o) => [o.kind, o.list])).toEqual([
      ["draft", COMMUNITY],
      ["draft", PLACES],
    ]);
  });

  it("says how each thing ended as soon as it has, without waiting for the model's last word", async () => {
    const came: [string, string | null][][] = [];
    let said = 0;
    const model: Model = async () => {
      said++;
      if (said === 1)
        return {
          text: null,
          toolCalls: [
            draftsOn("github-accounts", { "github-username": "octocat" }, "call-1"),
            draftsOn("github-accounts", { "github-username": "hubot" }, "call-2"),
          ],
        };
      // By the time the model is asked for its last word, both were already told.
      expect(came.at(-1)).toEqual([
        ["draft", "octocat"],
        ["draft", "hubot"],
      ]);
      return says("Both drafted.");
    };
    const turn = await add(
      "add octocat and hubot",
      both(model, { came: (outcomes) => came.push(outcomes.map((o) => [o.kind, o.names])) }),
    );

    // One at a time, in the order asked.
    expect(came).toEqual([
      [["draft", "octocat"]],
      [
        ["draft", "octocat"],
        ["draft", "hubot"],
      ],
    ]);
    expect(turn.outcomes.map((o) => o.names)).toEqual(["octocat", "hubot"]);
  });

  it("looks things up for different lists at the same time, and keeps them in the order asked", async () => {
    let answerMap: (found: { found: "one"; values: Record<string, string> }) => void = () => {};
    const asked: string[] = [];
    const model = scripted(
      {
        text: null,
        toolCalls: [
          draftsOn("food-and-drink-places", { name: "coque" }, "call-1"),
          draftsOn("github-accounts", { "github-username": "octocat" }, "call-2"),
        ],
      },
      says("Both drafted."),
    );
    const came: (string | null)[][] = [];
    const turn = add(
      "add coque and octocat",
      both(model, {
        lists: [
          githubAccounts({ verify: async () => (asked.push("github"), { ok: true }) }),
          foodAndDrink({
            // The map is slow to answer: GitHub is asked meanwhile.
            resolve: () => (asked.push("map"), new Promise((resolve) => (answerMap = resolve))),
          }),
        ],
        came: (outcomes) => came.push(outcomes.map((o) => o.names)),
      }),
    );
    await new Promise((r) => setTimeout(r, 20));
    expect(asked).toEqual(["map", "github"]);
    // The account was told while the place was still being looked for.
    expect(came).toEqual([["octocat"]]);

    answerMap({ found: "one", values: onTheMap });
    expect((await turn).outcomes.map((o) => o.names)).toEqual(["node:1", "octocat"]);
  });

  it("asks one list's service for one thing at a time", async () => {
    let asking = 0;
    let most = 0;
    const verify = async () => {
      most = Math.max(most, ++asking);
      await new Promise((r) => setTimeout(r, 5));
      asking--;
      return { ok: true as const };
    };
    const model = scripted(
      {
        text: null,
        toolCalls: [
          draftsOn("github-accounts", { "github-username": "octocat" }, "call-1"),
          draftsOn("github-accounts", { "github-username": "hubot" }, "call-2"),
        ],
      },
      says("Both drafted."),
    );
    await add("add octocat and hubot", both(model, { lists: [githubAccounts({ verify }), foodAndDrink()] }));
    expect(most).toBe(1);
  });

  it("tells the model of a lookup that broke, and goes on with the other things of the turn", async () => {
    const model = scripted(
      {
        text: null,
        toolCalls: [
          draftsOn("food-and-drink-places", { name: "coque" }, "call-1"),
          draftsOn("github-accounts", { "github-username": "octocat" }, "call-2"),
          draftsOn("food-and-drink-places", { name: "coque again" }, "call-3"),
        ],
      },
      says("Two drafted, one couldn't be looked up."),
    );
    let asked = 0;
    const came: (string | null)[][] = [];
    const turn = await add(
      "add coque, octocat and coque again",
      both(model, {
        lists: [
          githubAccounts(),
          foodAndDrink({
            // The map breaks at the first thing asked of it, and answers the next.
            resolve: async (values) => {
              if (asked++ === 0) throw new Error("The map fell over");
              return { found: "one", values: { ...values, ...onTheMap } };
            },
          }),
        ],
        came: (outcomes) => came.push(outcomes.map((o) => o.names)),
      }),
    );
    expect(turn.reply).toBe("Two drafted, one couldn't be looked up.");
    expect(turn.outcomes.map((o) => o.names)).toEqual(["octocat", "node:1"]);
    const told = model.asked[1].messages.flatMap((m) =>
      m.role === "tool" && m.name === "draft_item" ? [m.output as { status: string }] : [],
    );
    expect(told.map((t) => t.status)).toEqual(["error", "drafted", "drafted"]);
    expect(told[0]).toMatchObject({ message: expect.stringContaining("The map fell over") });
  });

  it("ends the turn when the list itself can't be read: that is the person's to hear of, not one thing's lookup", async () => {
    const model = scripted(
      {
        text: null,
        toolCalls: [
          { id: "call-1", name: "draft_item", input: { values: { "github-username": "octocat" } } },
          { id: "call-2", name: "draft_item", input: { values: { "github-username": "hubot" } } },
        ],
      },
      says("Never said."),
    );
    let reads = 0;
    await expect(
      add(
        "add octocat and hubot",
        deps(model, {
          items: async () => {
            reads++;
            throw new Error("The relay dropped");
          },
        }),
      ),
    ).rejects.toThrow("The relay dropped");
    // The model isn't asked again with a failure it can't put right, and the list isn't read for each thing.
    expect(model.asked).toHaveLength(1);
    expect(reads).toBe(1);
  });

  it("says nothing more of a turn that ended on a list unread, whatever the other lists were still looking up", async () => {
    const model = scripted(
      {
        text: null,
        toolCalls: [
          draftsOn("github-accounts", { "github-username": "octocat" }, "call-1"),
          draftsOn("food-and-drink-places", { name: "coque" }, "call-2"),
        ],
      },
      says("Never said."),
    );
    let answer = () => {};
    const came = vi.fn();
    const doing = vi.fn();
    const turn = add(
      "add octocat and coque",
      both(model, {
        lists: [
          // GitHub is slow to say the account exists; the places list can't be read meanwhile.
          githubAccounts({ verify: () => new Promise((resolve) => (answer = () => resolve({ ok: true }))) }),
          foodAndDrink({
            resolve: async (values) => ({ found: "one", values: { ...values, ...onTheMap } }),
            find: async () => {
              throw new Error("The relay dropped");
            },
          }),
        ],
        came,
        doing,
      }),
    );
    await expect(turn).rejects.toThrow("The relay dropped");
    const [cameBy, doingBy] = [came.mock.calls.length, doing.mock.calls.length];

    answer();
    await new Promise((r) => setTimeout(r, 10));
    // The person has the error by now, and may have tried again: a card from the turn that failed has no place.
    expect(came).toHaveBeenCalledTimes(cameBy);
    expect(doing).toHaveBeenCalledTimes(doingBy);
  });

  it("tells the model which list the person has open, for a thing that doesn't say where it goes", async () => {
    const model = scripted(says("Which place?"));
    await add("add coque", both(model, { here: PLACES }));
    expect(model.asked[0].system).toMatch(/has "food-and-drink-places" open/);

    const nowhere = scripted(says("Which?"));
    await add("add coque", both(nowhere));
    expect(nowhere.asked[0].system).not.toMatch(/has "[^"]+" open/);
  });
});

describe("assistantTurn, from the house dictionary first", () => {
  const opens = (list?: string, id = "open-1"): ModelReply => ({
    text: null,
    toolCalls: [{ id, name: "open_list", input: list ? { list } : {} }],
  });

  it("names the dictionary's lists to the model, and says what one records only once it is opened", async () => {
    const model = scripted(
      opens("github-accounts"),
      drafts({ "github-username": "octocat" }, "call-2"),
      says("Here's octocat."),
    );
    const turn = await assistantTurn([], "add octocat", deps(model));

    // What it starts from is the index: each list by its name and what it holds, and no list's fields.
    expect(model.asked[0].system).toContain('"github-accounts"');
    expect(model.asked[0].system).toContain("GitHub accounts");
    expect(model.asked[0].system).not.toContain("github-username");
    expect(model.asked[0].tools.map((t) => t.name)).toEqual([
      "open_list",
      "draft_item",
      "find_instructions",
      "read_instruction",
    ]);
    // Opening the list is what says what an item of it records, from the list's own definition.
    expect(model.asked[1].messages.at(-1)).toMatchObject({
      role: "tool",
      name: "open_list",
      output: {
        status: "opened",
        name: "github-accounts",
        records: {
          list: COMMUNITY,
          plural: "GitHub accounts",
          identifies: "github-username",
          fields: [
            { name: "github-username", requirement: "required" },
            { name: "description", requirement: "optional" },
          ],
        },
      },
    });
    expect(turn.outcomes[0]).toMatchObject({ kind: "draft", names: "octocat" });
  });

  it("drafts nothing for a list the model hasn't opened: it is given the list's definition to draft from instead", async () => {
    const doing = vi.fn();
    const model = scripted(
      // Straight to a draft, from what such a thing usually has.
      drafts({ username: "octocat" }),
      drafts({ "github-username": "octocat" }, "call-2"),
      says("Here's octocat."),
    );
    const turn = await assistantTurn([], "add octocat", deps(model, { doing }));

    // Refused, with what the list records: nothing came of the first.
    expect(model.asked[1].messages.at(-1)).toMatchObject({
      role: "tool",
      name: "draft_item",
      output: {
        status: "not-opened",
        name: "github-accounts",
        records: { identifies: "github-username" },
      },
    });
    // Having been shown it, the model drafts by it.
    expect(turn.outcomes).toHaveLength(1);
    expect(turn.outcomes[0]).toMatchObject({ kind: "draft", names: "octocat" });
    // Whoever shows the wait is told the dictionary was read, and for which list.
    expect(doing).toHaveBeenCalledWith({ at: "dictionary", list: COMMUNITY });

    // A list stays open for the conversation: the next turn drafts without opening it again.
    const next = scripted(drafts({ "github-username": "hubot" }), says("Here's hubot."));
    const after = await assistantTurn(turn.messages, "and hubot", deps(next));
    expect(after.outcomes[0]).toMatchObject({ kind: "draft", names: "hubot" });
  });

  const told = (model: { asked: ModelRequest[] }, n: number) =>
    model.asked[n].messages.flatMap((m) => (m.role === "tool" ? [m.output as { status: string; name?: string }] : []));
  /** A second list, of another curator's: books, by their title. */
  const LIBRARIAN = "7".repeat(64);
  const books = (d = "books", pubkey = LIBRARIAN): AddList<Listed> => ({
    opened: {
      id: "b".repeat(64),
      pubkey,
      kind: 39998,
      created_at: 1,
      tags: [
        ["d", d],
        ["names", "Book", "Books"],
        ["required", "title"],
        ["b", `39998:${pubkey}:${d}`, "pointer"],
      ],
    },
    items: async () => [],
  });
  const onList = (list: string, values: Record<string, string>, id: string): ModelReply => ({
    text: null,
    toolCalls: [{ id, name: "draft_item", input: { list, values } }],
  });

  it("takes no draft sent beside the opening of its own list: it was written before the definition was read", async () => {
    const model = scripted(
      {
        text: null,
        toolCalls: [
          { id: "open-1", name: "open_list", input: {} },
          { id: "call-1", name: "draft_item", input: { values: { "github-username": "octocat" } } },
        ],
      },
      drafts({ "github-username": "octocat" }, "call-2"),
      says("Here's octocat."),
    );
    const turn = await assistantTurn([], "add octocat", deps(model));
    expect(told(model, 1).map((t) => t.status)).toEqual(["opened", "not-opened"]);
    expect(told(model, 2).at(-1)).toMatchObject({ status: "drafted" });
    expect(turn.outcomes).toHaveLength(1);
  });

  it("opens the one list asked for: another's things wait on its own definition", async () => {
    const lists = [githubAccounts(), books()];
    const model = scripted(
      opens("github-accounts"),
      onList("books", { title: "Dune" }, "call-1"),
      onList("books", { title: "Dune" }, "call-2"),
      says("Here's Dune."),
    );
    const turn = await assistantTurn([], "add dune", { ...deps(model), lists });
    expect(told(model, 2).at(-1)).toMatchObject({ status: "not-opened", name: "books" });
    expect(turn.outcomes.map((o) => o.kind)).toEqual(["draft"]);
  });

  it("has a list read again where what it records has changed since it was opened", async () => {
    const first = await assistantTurn(
      [],
      "add octocat",
      deps(scripted(opens(), drafts({ "github-username": "octocat" }, "call-1"), says("Here's octocat."))),
    );
    // The reader's definition gains a field between one turn and the next.
    const fuller = definitionOf({
      ...community,
      id: HOUSE,
      pubkey: HOUSE,
      tags: [
        ...community.tags.slice(0, 3),
        ["optional", "description"],
        ["recommended", "homepage"],
        community.tags[3],
      ],
    });
    const model = scripted(
      drafts({ "github-username": "hubot" }, "call-2"),
      drafts({ "github-username": "hubot", homepage: "https://hubot.github.com" }, "call-3"),
      says("Here's hubot."),
    );
    const turn = await assistantTurn(first.messages, "and hubot", deps(model, { governing: fuller }));
    // What it read before isn't what the list records now: it is shown the list as it is.
    expect(told(model, 1).at(-1)).toMatchObject({ status: "not-opened", name: "github-accounts" });
    expect(JSON.stringify(told(model, 1).at(-1))).toContain("homepage");
    expect(turn.outcomes).toMatchObject([{ kind: "draft", values: { homepage: "https://hubot.github.com" } }]);
  });

  it("keeps a reading to the list it was of, where another of the same name comes to stand before it", async () => {
    const theirs = books("books", "8".repeat(64));
    const first = await assistantTurn([], "add dune", {
      ...deps(scripted(opens("books"), onList("books", { title: "Dune" }, "call-1"), says("Here's Dune."))),
      lists: [theirs],
    });
    expect(first.outcomes).toHaveLength(1);
    // Now a list of the same name is in hand before it: "books" is that one, and it was never read.
    const model = scripted(
      onList("books", { title: "Neuromancer" }, "call-2"),
      onList("books", { title: "Neuromancer" }, "call-3"),
      says("Here's Neuromancer."),
    );
    const turn = await assistantTurn(first.messages, "and neuromancer", { ...deps(model), lists: [books(), theirs] });
    expect(told(model, 1).at(-1)).toMatchObject({ status: "not-opened", name: "books" });
    expect(turn.outcomes).toMatchObject([{ kind: "draft", list: `39998:${LIBRARIAN}:books` }]);
  });

  it("allows a turn a call more for each list it may have to read, so three things for three lists end in the model's own words", async () => {
    const lists = [githubAccounts(), books(), books("zines")];
    // A model that does one thing a reply: read, draft, read, draft, read, draft, and say so.
    const model = scripted(
      opens("github-accounts", "o1"),
      onList("github-accounts", { "github-username": "octocat" }, "c1"),
      opens("books", "o2"),
      onList("books", { title: "Dune" }, "c2"),
      opens("zines", "o3"),
      onList("zines", { title: "Maximum Rocknroll" }, "c3"),
      says("An account, a book and a zine: all three drafted."),
    );
    const turn = await assistantTurn([], "add octocat, dune and maximum rocknroll", { ...deps(model), lists });
    expect(turn.outcomes.map((o) => o.kind)).toEqual(["draft", "draft", "draft"]);
    expect(turn.reply).toBe("An account, a book and a zine: all three drafted.");
  });
});
