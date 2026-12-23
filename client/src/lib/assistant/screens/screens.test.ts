/** The screens capability in a turn, with a scripted model: written, put right, changed, and told what it shows. */
import { describe, expect, it } from "vitest";
import { assistantTurn, type AgentMessage, type ModelReply, type ModelRequest } from "@/lib/assistant";
import { ProgramFailed, screenOutputShort, type ScreenBench, type ScreenSource } from "./screens";
import type { ScreenRun } from "./view";

const ID = "1".repeat(64);
const KEY = "a".repeat(64);
const run = (over: Partial<ScreenRun> = {}): ScreenRun => ({
  blocks: [{ type: "posts", items: [{ id: ID, note: "9 replies" }] }],
  controls: [{ type: "number", name: "hours", label: "Hours", start: 12, value: 24, min: 1, max: 48, step: 1 }],
  posts: [{ id: ID, pubkey: KEY, created_at: 0, kind: 1, tags: [], content: "hello", sig: "s" }],
  names: { [KEY]: "Ana" },
  logs: [],
  at: 1,
  ...over,
});
const call = (name: string, input: unknown): ModelReply => ({ text: null, toolCalls: [{ id: name, name, input }] });

async function turn(replies: ModelReply[], over: Partial<ScreenBench> = {}, history: AgentMessage[] = []) {
  const asked: ModelRequest[] = [];
  const ran: Pick<ScreenSource, "code" | "values">[] = [];
  let n = 0;
  const result = await assistantTurn<{ tags: string[][] }>(history, "build me one", {
    model: async (request) => {
      asked.push(structuredClone(request));
      return replies[asked.length - 1] ?? { text: "Done.", toolCalls: [] };
    },
    lists: [],
    tail: () => `t${++n}`,
    screens: {
      recall: () => undefined,
      kept: () => [{ id: "screen-old", title: "Old" }],
      ...over,
      run: async (source) => {
        ran.push(source);
        return over.run ? over.run(source) : run();
      },
    },
  });
  const told = result.messages.flatMap((m) => (m.role === "tool" ? [m.output as Record<string, unknown>] : []));
  return { ...result, asked, ran, told };
}

describe("the chat's screens", () => {
  it("offer one short tool until they are asked for, then what a program can use", async () => {
    const { asked, told } = await turn([call("work_with_screens", {})]);
    const names = (r: ModelRequest) => r.tools.map((t) => t.name).filter((t) => t.includes("screen"));
    expect(names(asked[0])).toEqual(["work_with_screens"]);
    expect(names(asked[1])).toEqual(["run_screen", "read_screen"]);
    expect(told[0]).toMatchObject({ kept: [{ id: "screen-old", title: "Old" }] });
    expect(told[0].program).toContain("nostr.search");
    // A later turn has it in its prompt, once, and not in the old answer.
    const { asked: next } = await turn([], {}, [
      { role: "user", text: "x" },
      { role: "assistant", text: null, toolCalls: [{ id: "c", name: "work_with_screens", input: {} }] },
      { role: "tool", callId: "c", name: "work_with_screens", output: told[0] },
    ]);
    expect(next[0].system).toContain("nostr.search(words");
    expect(JSON.stringify(next[0].messages)).not.toContain("nostr.search");
  });

  it("are shown, and the model told what they show", async () => {
    const { told, screens, reply } = await turn([
      call("run_screen", { title: "Mine", code: "```js\nshow.text('x')\n```" }),
      { text: "", toolCalls: [] },
    ]);
    expect(told[0]).toMatchObject({
      status: "shown",
      screen: "screen-t1",
      blocks: [{ type: "posts", count: 1, items: [{ author: "Ana", note: "9 replies", text: "hello" }] }],
    });
    expect(screens).toMatchObject([{ id: "screen-t1", title: "Mine", code: "show.text('x')", values: { hours: 24 } }]);
    expect(reply).toContain("Here's your screen");
  });

  it("say where a program failed, and show only the one put right", async () => {
    const { told, screens } = await turn(
      [call("run_screen", { code: "a();\nbad();" }), call("run_screen", { screen: "screen-t1", code: "good()" })],
      {
        run: async ({ code }) => {
          if (code.includes("bad")) throw new ProgramFailed("ReferenceError: bad is not defined", 2, ["got here"]);
          return run();
        },
      },
    );
    expect(told[0]).toMatchObject({ status: "failed", screen: "screen-t1", line: 2, at: "bad();", logs: ["got here"] });
    expect(screens).toMatchObject([{ id: "screen-t1", code: "good()" }]);
  });

  it("change a screen under its own id, with its controls as the person left them", async () => {
    const old: ScreenSource = { id: "screen-old", title: "Old", code: "old()", values: { hours: 6 } };
    const { ran, screens } = await turn(
      [call("run_screen", { screen: "screen-old", code: "newer()" }), call("run_screen", { screen: "screen-old" })],
      { recall: (id) => (id === old.id ? old : undefined) },
    );
    expect(ran[0]).toMatchObject({ code: "newer()", values: { hours: 6 } });
    expect(ran[1].code).toBe("newer()");
    expect(screens).toMatchObject([{ id: "screen-old", title: "Old" }]);
  });

  it("run nothing for a screen there isn't, no code, or too much of it", async () => {
    const { told, ran } = await turn([
      call("run_screen", { screen: "nope" }),
      call("run_screen", { title: "Empty" }),
      call("run_screen", { code: "x".repeat(30_000) }),
    ]);
    expect(told.map((t) => t.status)).toEqual(["error", "error", "error"]);
    expect(ran).toEqual([]);
  });

  it("start anew where a whole program comes with an id there isn't", async () => {
    const { screens } = await turn([call("run_screen", { screen: "made-up", code: "x()" })]);
    expect(screens).toMatchObject([{ id: "screen-t1", code: "x()" }]);
  });

  it("aren't said to be built when none was run", async () => {
    const { asked } = await turn([{ text: "I've built your screen.", toolCalls: [] }]);
    expect(JSON.stringify(asked[1].messages)).toContain("no screen was run");
  });

  it("are carried short in later turns", () => {
    expect(screenOutputShort({ status: "shown", screen: "s", title: "T", blocks: [1, 2] })).not.toHaveProperty(
      "blocks",
    );
    expect(screenOutputShort({ status: "failed", message: "m" })).toEqual({ status: "failed", message: "m" });
  });
});
