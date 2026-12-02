/**
 * The assistant's model comparison, checked without a model: that a run tells a model that works
 * from the house dictionary's definitions from one that guesses, and counts what each cost.
 */
import { describe, expect, it } from "vitest";
import type { Model, ModelReply, ModelRequest } from "@/lib/addAgent";
import { BENCHES, CASES, LISTS } from "./fixtures";
import { runCase, runEval, tableOf, type EvalCase } from "./harness";

type Records = { identifies: string | null; fields: { name: string }[] };
const recordsIn = (request: ModelRequest): Record<string, Records> =>
  Object.fromEntries(
    request.messages.flatMap((m) => {
      const output = m.role === "tool" ? (m.output as { name?: string; records?: Records } | null) : null;
      return output?.name && output.records ? [[output.name, output.records]] : [];
    }),
  );
const answered = (request: ModelRequest) => request.messages.at(-1)?.role === "tool";
const drafted = (request: ModelRequest) =>
  request.messages.some((m) => m.role === "tool" && (m.output as { status?: string } | null)?.status === "drafted");

/**
 * A model that files a bench by whatever the list says identifies one, where it has been told, and
 * by "name" where it hasn't: a stand-in for one that reads the definition, and guesses without it.
 */
const benchFiler: Model = async (request): Promise<ModelReply> => {
  const records = recordsIn(request)["workshop-benches"];
  if (drafted(request)) return { text: "Drafted.", toolCalls: [] };
  if (!records && !answered(request))
    return { text: null, toolCalls: [{ id: "o", name: "open_list", input: { list: "workshop-benches" } }] };
  // Told nothing a second time, or handed a problem: it gives up, as a run of guesses ends.
  if (!records && request.messages.filter((m) => m.role === "assistant").length > 1)
    return { text: "I couldn't work out its fields.", toolCalls: [] };
  return {
    text: null,
    toolCalls: [
      {
        id: `d${request.messages.length}`,
        name: "draft_item",
        input: { list: "workshop-benches", values: { [records?.identifies ?? "name"]: "K-17" } },
      },
    ],
  };
};

const bench: EvalCase = {
  id: "bench",
  says: "add bench K-17",
  wants: [{ list: BENCHES, values: { "bench-code": "K-17" } }],
};

describe("the assistant's model comparison", () => {
  it("passes a model that drafts from the list's definition, and counts what it asked", async () => {
    const result = await runCase({ model: benchFiler, arm: "gated", lists: LISTS, test: bench });
    expect(result).toMatchObject({
      case: "bench",
      arm: "gated",
      passed: true,
      drafted: 1,
      listsRight: 1,
      fieldsRight: 1,
      fieldsWanted: 1,
      // It opened the list, drafted, and said so.
      calls: 3,
    });
  });

  it("fails the same model where the definition is withheld: it files the bench by a field the list doesn't have", async () => {
    const result = await runCase({ model: benchFiler, arm: "withheld", lists: LISTS, test: bench });
    expect(result).toMatchObject({ arm: "withheld", passed: false, drafted: 0, listsRight: 0, fieldsRight: 0 });
    expect(result.error).toBeUndefined();
  });

  it("hands every definition over before anything is asked, where they are given up front", async () => {
    const result = await runCase({ model: benchFiler, arm: "upfront", lists: LISTS, test: bench });
    // Nothing to open: it drafted, and said so.
    expect(result).toMatchObject({ arm: "upfront", passed: true, calls: 2 });
  });

  it("counts a draft for the wrong list, a field that's wrong, and a thing that shouldn't have been drafted", async () => {
    const files =
      (list: string, values: Record<string, string>): Model =>
      async (request) =>
        drafted(request)
          ? { text: "Drafted.", toolCalls: [] }
          : recordsIn(request)[list]
            ? { text: null, toolCalls: [{ id: "d", name: "draft_item", input: { list, values } }] }
            : { text: null, toolCalls: [{ id: "o", name: "open_list", input: { list } }] };

    const elsewhere = files("books", { title: "K-17" });
    expect(await runCase({ model: elsewhere, arm: "gated", lists: LISTS, test: bench })).toMatchObject({
      passed: false,
      drafted: 1,
      listsRight: 0,
    });

    const wants = { list: BENCHES, values: { "bench-code": "K-17", floor: "2", keeper: "tool library" } };
    const nearly = files("workshop-benches", { "bench-code": "k-17", floor: "2nd", keeper: "The Bike Co-op" });
    expect(
      await runCase({ model: nearly, arm: "gated", lists: LISTS, test: { ...bench, wants: [wants] } }),
    ).toMatchObject({ passed: false, listsRight: 1, fieldsRight: 2, fieldsWanted: 3 });

    const nothing: EvalCase = { id: "no-list", says: "add my cat's birthday", wants: [] };
    expect(await runCase({ model: elsewhere, arm: "gated", lists: LISTS, test: nothing })).toMatchObject({
      passed: false,
      drafted: 1,
    });
    const declines: Model = async () => ({ text: "That isn't for any of these lists.", toolCalls: [] });
    expect(await runCase({ model: declines, arm: "gated", lists: LISTS, test: nothing })).toMatchObject({
      passed: true,
      drafted: 0,
      calls: 1,
    });
  });

  it("says a model's failing in place of a score, and goes on", async () => {
    const broken: Model = async () => {
      throw new Error("Your AI provider refused that key.");
    };
    expect(await runCase({ model: broken, arm: "gated", lists: LISTS, test: bench })).toMatchObject({
      passed: false,
      error: "Your AI provider refused that key.",
    });
  });

  it("runs every case for every model and arm, and sums each up in a row", async () => {
    let spent = 0;
    const rows = await runEval({
      models: [
        {
          name: "bench-filer",
          make: () => ({
            model: (request) => ((spent += 10), benchFiler(request)),
            spent: () => ({ in: spent, out: 1 }),
          }),
        },
      ],
      arms: ["gated", "withheld"],
      lists: LISTS,
      cases: [bench, { ...bench, id: "bench-again" }],
    });
    expect(rows.map((r) => [r.model, r.arm, r.passed, r.cases, r.calls])).toEqual([
      ["bench-filer", "gated", 2, 2, 6],
      ["bench-filer", "withheld", 0, 2, expect.any(Number)],
    ]);
    expect(rows[0]).toMatchObject({ listsRight: 2, listsWanted: 2, fieldsRight: 2, fieldsWanted: 2, tokensIn: 60 });
    expect(rows[0].results.map((r) => r.case)).toEqual(["bench", "bench-again"]);

    const table = tableOf(rows);
    expect(table.split("\n")[0]).toBe(
      "| Model | Definitions | Passed | Right list | Right fields | Model calls | Tokens in | Tokens out |",
    );
    expect(table).toContain("| bench-filer | gated | 2/2 | 2/2 | 2/2 | 6 | 60 |");
    expect(table).toContain("| bench-filer | withheld | 0/2 | 0/2 | 0/2 |");
  });

  it("has cases that name lists the fixtures hold, the house's own among them", () => {
    const held = LISTS.map((l) => `39998:${l.opened.pubkey}:${l.opened.tags.find((t) => t[0] === "d")?.[1]}`);
    expect(CASES.flatMap((c) => c.wants.map((w) => w.list)).every((list) => held.includes(list))).toBe(true);
    expect(CASES.some((c) => c.wants.some((w) => w.list === BENCHES))).toBe(true);
    expect(CASES.some((c) => c.wants.length === 0)).toBe(true);
  });
});
