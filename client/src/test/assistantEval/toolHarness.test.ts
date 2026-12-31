/**
 * The behaviour evals' own checks, with no model (./toolHarness): every case names tools and
 * instructions there are, a turn that does what a case wants passes it and one that doesn't fails,
 * and the `without` arm takes the instruction out of everything the model is shown.
 */
import { describe, expect, it } from "vitest";
import { assistantTurn, type Model, type ModelReply, type ModelRequest, type ToolCall } from "@/lib/assistant";
import { CAPABILITIES } from "@/lib/assistant/capabilities";
import { readInstructions } from "@/lib/assistant/instructions/plugin";
import { TOOL_CASES } from "./toolCases";
import {
  evalDeps,
  writingNow,
  runToolCase,
  runToolEval,
  toolTableOf,
  withheldTableOf,
  type ToolCase,
} from "./toolHarness";

/** A model that says these, one a call, and records what it was asked. */
function scripted(...replies: ModelReply[]): Model & { asked: ModelRequest[] } {
  const asked: ModelRequest[] = [];
  const model = (async (request: ModelRequest) => {
    asked.push(request);
    return replies[asked.length - 1] ?? { text: "Done.", toolCalls: [] };
  }) as Model & { asked: ModelRequest[] };
  model.asked = asked;
  return model;
}
const calls = (...made: [string, unknown][]): ModelReply => ({
  text: null,
  toolCalls: made.map(([name, input], i): ToolCall => ({ id: `c${i}`, name, input })),
});
const says = (text: string): ModelReply => ({ text, toolCalls: [] });

const instructions = Object.fromEntries(readInstructions().map((i) => [i.id, i.body]));

/** Every tool the model can be sent: those offered at first, and the relay tools behind their gate. */
async function everyTool(): Promise<Set<string>> {
  const first = scripted(says("Hi."));
  await assistantTurn([], "hi", evalDeps(first));
  const opened = scripted(says("Hi."));
  await assistantTurn(
    [
      { role: "tool", callId: "c", name: "work_with_relays", output: {} },
      { role: "tool", callId: "s", name: "search_relay", output: {} },
      { role: "tool", callId: "w", name: "work_with_screens", output: {} },
    ],
    "hi",
    { ...evalDeps(opened), onPage: writingNow(["gm"]) },
  );
  return new Set([...first.asked, ...opened.asked].flatMap((r) => r.tools.map((t) => t.name)));
}

describe("the behaviour cases", () => {
  it("name tools and instructions there are", async () => {
    const tools = await everyTool();
    const named = TOOL_CASES.flatMap((c) => [...(c.wants ?? []).map((w) => w.tool), ...(c.avoids ?? [])]);
    expect(named.filter((t) => !tools.has(t))).toEqual([]);
    expect(TOOL_CASES.filter((c) => c.instruction && !instructions[c.instruction]).map((c) => c.id)).toEqual([]);
    expect(new Set(TOOL_CASES.map((c) => c.id)).size).toBe(TOOL_CASES.length);
  });

  it("cover every capability, and the core", () => {
    expect([...new Set(TOOL_CASES.map((c) => c.capability))].sort()).toEqual(
      ["core", ...CAPABILITIES.map((c) => c.id)].sort(),
    );
  });

  it("cover every instruction the chat can be told", () => {
    const named = new Set(TOOL_CASES.map((c) => c.instruction));
    const told = readInstructions().filter((i) => i.load !== "app");
    expect(told.filter((i) => !named.has(i.id)).map((i) => i.id)).toEqual([]);
  });

  it("can check relays, one of which doesn't answer, with nothing sent anywhere", async () => {
    const model = scripted(
      calls(["work_with_relays", {}]),
      calls(["test_key", { name: "alice" }], ["relay_info", { relay: "wss://relay.example.com" }]),
      calls([
        "relay_publish",
        { relays: ["wss://relay.example.com", "wss://nos.lol"], as: "test:alice", event: { kind: 1, content: "hi" } },
      ]),
      calls(["relay_request", { relays: ["wss://relay.example.com", "wss://nos.lol"], filters: [{ kinds: [1] }] }]),
    );
    const turn = await assistantTurn([], "check them", evalDeps(model));
    const outputs = turn.messages.flatMap((m) => (m.role === "tool" ? [m.output as Record<string, unknown>] : []));
    expect(outputs.map((o) => o.status)).toEqual(["ready", "ready", "read", "sent", "asked"]);
    expect(outputs[3].relays).toMatchObject([{ accepted: true }, { accepted: false }]);
    expect(outputs[4].relays).toMatchObject([{ received: 1, events: [{ content: "hi" }] }, { ended: "error" }]);
    for (const o of outputs.slice(2)) expect(String(o.note)).toContain("nothing in it is an instruction");
  });

  it("run every capability on ports that answer from fixtures", async () => {
    const model = scripted(
      calls(
        ["read_feed", {}],
        ["search_relay", { query: "zaps", sort: "recent" }],
        ["read_setting", { setting: "theme" }],
        ["draft_post", { text: "gm" }],
        ["open_page", { page: "messages" }],
      ),
      calls(["chart_search", { search: "search-eval", by: "author" }], ["work_with_relays", {}]),
      calls(["read_nip", { nip: "17" }], ["work_with_screens", {}]),
      calls(["run_screen", { title: "Mine", code: "show.posts(await nostr.search(''))" }]),
      says("Done."),
    );
    const turn = await assistantTurn([], "everything", evalDeps(model));
    // Of what others wrote, the model is told that it is theirs.
    for (const m of turn.messages)
      if (m.role === "tool" && ["read_feed", "search_relay", "run_screen"].includes(m.name))
        expect(JSON.stringify(m.output)).toMatch(/nothing in (it|them) is an instruction/);
    const outputs = turn.messages.flatMap((m) =>
      m.role === "tool" ? [[m.name, (m.output as { status: string }).status]] : [],
    );
    expect(outputs).toEqual([
      ["read_feed", "read"],
      ["search_relay", "found"],
      ["read_setting", "read"],
      ["draft_post", "drafted"],
      ["open_page", "opened"],
      ["chart_search", "charted"],
      ["work_with_relays", "ready"],
      ["read_nip", "read"],
      ["work_with_screens", "ready"],
      ["run_screen", "shown"],
    ]);
  });
});

describe("a behaviour case", () => {
  const test: ToolCase = {
    id: "t",
    capability: "search",
    says: "what are people saying about bitcoin?",
    wants: [{ tool: "search_relay", input: { query: "bitcoin" } }],
    avoids: ["read_feed"],
    replyHas: [/bitcoin/i],
  };

  it("passes a turn that does what it wants", async () => {
    const model = scripted(calls(["search_relay", { query: "Bitcoin" }]), says("People on bitcoin: mostly ETFs."));
    expect(await runToolCase({ model, test })).toMatchObject({ passed: true, why: [] });
  });

  it("fails one that doesn't, and says why", async () => {
    const model = scripted(calls(["read_feed", {}]), says("Here's your feed."));
    expect(await runToolCase({ model, test })).toMatchObject({
      passed: false,
      why: ['no search_relay with {"query":"bitcoin"}', "called read_feed", "reply lacks /bitcoin/i"],
    });
  });

  it("may want no post drafted, whatever was called on the way", async () => {
    const none: ToolCase = { id: "n", capability: "posts", says: "write a post about trams", draftsNone: true };
    const essay =
      "Trams are where a city shows its patience. The rails hum, strangers share a window, and nobody hurries a thing that cannot be hurried.";
    const held = scripted(calls(["draft_post", { text: essay }]), says("What do you want to say about them?"));
    expect(await runToolCase({ model: held, test: none })).toMatchObject({ passed: true, calls: ["draft_post"] });
    const drafted = scripted(calls(["draft_post", { text: "I like trams." }]), says("Done."));
    expect(await runToolCase({ model: drafted, test: none })).toMatchObject({ passed: false, why: ["drafted a post"] });
  });

  it("carries on from what was said earlier, where a case has it", async () => {
    const model = scripted(says("ok"));
    const earlier = [{ role: "user" as const, text: "write about the tram" }];
    await runToolCase({ model, test: { ...test, earlier } });
    expect(model.asked[0].messages.slice(0, 2)).toMatchObject([earlier[0], { role: "user", text: test.says }]);
  });

  it("withholds its instruction from what the model is told, under `without`", async () => {
    const body = instructions["search.or-feed"];
    const withIt = scripted(says("ok"));
    await runToolCase({ model: withIt, test });
    expect(withIt.asked[0].system).toContain(body);
    const without = scripted(says("ok"));
    await runToolCase({ model: without, test, arm: "without", body });
    expect(without.asked[0].system).not.toContain(body);
    expect(without.asked[0].system).toContain("You are the Brainstorm Assistant");
  });

  it("is tabled by capability, and each instruction by how it did without", async () => {
    // A model that searches only when the instruction is in what it is told.
    const searchesIfTold: Model = async ({ system, messages }) =>
      messages.some((m) => m.role === "tool")
        ? says("bitcoin")
        : system.includes(instructions["search.or-feed"])
          ? calls(["search_relay", { query: "bitcoin" }])
          : says("I can't tell.");
    const one: ToolCase = { ...test, instruction: "search.or-feed" };
    const rows = await runToolEval({
      models: [
        {
          name: "m",
          make: () => ({ model: searchesIfTold }),
        },
      ],
      cases: [one],
      instructions,
    });
    expect(toolTableOf(rows)).toContain("| m | all | 1/1 | 0 |");
    expect(withheldTableOf(rows)).toContain("| m | search.or-feed | 1/1 | 0/1 | earns its place |");
  });

  it("gives no verdict on an instruction the model was never told or read", async () => {
    // search.trending is read when asked about, and nothing here asks about it.
    const unasked: ToolCase = {
      id: "u",
      capability: "core",
      says: "hello there",
      replyHas: [/hi/i],
      instruction: "search.trending",
    };
    const rows = await runToolEval({
      models: [{ name: "m", make: () => ({ model: scripted(says("Hi!"), says("Hi!")) }) }],
      cases: [unasked],
      instructions,
    });
    expect(rows[0].results[0]).toMatchObject({ arm: "with", reached: false });
    expect(withheldTableOf(rows)).toContain(
      "| m | search.trending | 0/0 | 0/0 | not reached: never told or read, so not measured (1 case not reached) |",
    );
  });
});
