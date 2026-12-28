/**
 * The assistant's model comparison: the same things asked of different models, with and without
 * the house dictionary's definitions, to see whether the dictionary is what the drafting rests on.
 * A model that works from the definitions should do as well cheap as dear; one left to its own
 * idea of what a list records should do worse, most of all on a list of the house's own.
 *
 * Each case is one turn of the real loop (lib/assistant `assistantTurn`), so the gate, the rules and the
 * checking are the app's. Only the model is swapped, and what it is shown:
 *
 * - `gated`: as the app runs. The model is told which lists there are, and reads a list's
 *   definition by opening it.
 * - `upfront`: every list's definition is in the conversation before anything is asked, as a
 *   build that put them all in the prompt would have it. What that costs grows with the dictionary.
 * - `withheld`: the model is never shown a definition, whatever it opens, nor told which fields a
 *   refused draft got wrong (that is the definition too, said another way). It drafts from what
 *   it supposes such a thing records.
 *
 * What a pass doesn't say: a draft may carry more than was wanted, right or made up (`fieldsExtra`
 * counts those, to be looked at), and a case the provider never answered is no failing of the
 * model's (`errors`, kept apart from the scores).
 *
 * Nothing here reaches a network: a caller hands in the model (live.test.ts, for a real one).
 */
import { assistantTurn, type AddList, type AgentMessage, type Model, type ModelRequest } from "@/lib/assistant";

export type Arm = "gated" | "upfront" | "withheld";
export const ARMS: readonly Arm[] = ["gated", "upfront", "withheld"];

type Listed = { id: string; tags: string[][] };

export interface EvalCase {
  id: string;
  /** What the person says. */
  says: string;
  /** The drafts a right answer makes: for which list (its coordinate), carrying at least what. None: nothing should be drafted. */
  wants: { list: string; values: Record<string, string> }[];
}

export interface CaseResult {
  case: string;
  arm: Arm;
  /** Every wanted draft made for its list with its fields right, and nothing drafted besides. */
  passed: boolean;
  drafted: number;
  /** How often the model tried to draft, taken or not: a thing for no list is passed only untried. */
  attempts: number;
  /** Of the wanted drafts, how many were made for the right list. */
  listsRight: number;
  /** Of the wanted fields, how many a draft for the right list carries, as wanted. */
  fieldsRight: number;
  fieldsWanted: number;
  /** The fields the matched drafts carry that weren't wanted: right or made up, a score can't say. */
  fieldsExtra: number;
  /** How often the model was asked. */
  calls: number;
  /** Why the turn ended without an answer, where it did. */
  error?: string;
}

/** A value as it is compared: its letters and digits, whatever its capitals, accents or punctuation. */
const plain = (value: string) =>
  value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
/** Right is the wanted words being there: "2nd floor" for "2", "The Tool Library" for "tool library". */
const carries = (got: string | undefined, want: string) => {
  if (!got) return false;
  const [has, wanted] = [plain(got), plain(want)];
  // A number is right as a number: "2nd" for "2", and not "20".
  return /^\d+$/.test(wanted)
    ? new RegExp(`(^| )${wanted}(st|nd|rd|th)?( |$)`).test(has)
    : ` ${has} `.includes(` ${wanted} `);
};

/** A model that is never shown what a list records: what it opens comes back with the name alone. */
function withholding(model: Model): Model {
  return (request: ModelRequest) =>
    model({
      ...request,
      messages: request.messages.map((m): AgentMessage => {
        const output = m.role === "tool" ? (m.output as { status?: string; name?: string; records?: unknown }) : null;
        if (m.role !== "tool") return m;
        // What was wrong with a draft names the list's fields: that is the definition, by another door.
        if (output?.status === "problems")
          return { ...m, output: { status: "problems", message: "The draft doesn't fit what the list records." } };
        if (!output?.records) return m;
        return {
          ...m,
          output:
            output.status === "opened"
              ? { status: "opened", name: output.name }
              : { status: output.status, name: output.name, message: "Nothing was drafted: open the list first." },
        };
      }),
    });
}

/** A conversation that begins with every list opened, read by the loop itself: its definitions are in what the model is sent from then on. */
async function everyListOpen(lists: AddList<Listed>[]): Promise<AgentMessage[]> {
  let asked = 0;
  const opener: Model = async ({ tools }) => {
    const names = (tools[0].inputSchema as { properties: { list: { enum: string[] } } }).properties.list.enum;
    return asked++
      ? { text: "They're open.", toolCalls: [] }
      : { text: null, toolCalls: names.map((list, i) => ({ id: `open-${i}`, name: "open_list", input: { list } })) };
  };
  const turn = await assistantTurn([], "Open every list before we start.", {
    model: opener,
    lists,
    tail: () => "evalopen",
  });
  return turn.messages;
}

export async function runCase({
  model,
  arm,
  lists,
  test,
}: {
  model: Model;
  arm: Arm;
  lists: AddList<Listed>[];
  test: EvalCase;
}): Promise<CaseResult> {
  let calls = 0;
  let attempts = 0;
  const shown = arm === "withheld" ? withholding(model) : model;
  const counted: Model = async (request) => {
    calls++;
    const reply = await shown(request);
    attempts += reply.toolCalls.filter((call) => call.name === "draft_item").length;
    return reply;
  };
  const fieldsWanted = test.wants.reduce((n, w) => n + Object.keys(w.values).length, 0);
  const result = (over: Partial<CaseResult>): CaseResult => ({
    case: test.id,
    arm,
    passed: false,
    drafted: 0,
    attempts,
    listsRight: 0,
    fieldsRight: 0,
    fieldsWanted,
    fieldsExtra: 0,
    calls,
    ...over,
  });
  try {
    const history = arm === "upfront" ? await everyListOpen(lists) : [];
    const turn = await assistantTurn(history, test.says, { model: counted, lists, tail: () => "evalcase" });
    const drafts = turn.outcomes.flatMap((o) => (o.kind === "draft" ? [o] : []));
    // Each wanted draft is the one of its list that comes nearest: a draft answers one want.
    const left = [...drafts];
    let listsRight = 0;
    let fieldsRight = 0;
    let fieldsExtra = 0;
    for (const want of test.wants) {
      const right = (d: (typeof drafts)[number]) =>
        Object.entries(want.values).filter(([field, value]) => carries(d.values[field], value)).length;
      const best = left.filter((d) => d.list === want.list).sort((a, b) => right(b) - right(a))[0];
      if (!best) continue;
      left.splice(left.indexOf(best), 1);
      listsRight++;
      fieldsRight += right(best);
      fieldsExtra += Object.keys(best.values).filter(
        (field) => best.values[field]?.trim() && !(field in want.values),
      ).length;
    }
    return result({
      drafted: drafts.length,
      listsRight,
      fieldsRight,
      fieldsExtra,
      passed:
        drafts.length === test.wants.length &&
        listsRight === test.wants.length &&
        fieldsRight === fieldsWanted &&
        // A thing for no list is declined, not tried and stopped by the list's own rules.
        (test.wants.length > 0 || attempts === 0),
    });
  } catch (e) {
    return result({ error: e instanceof Error ? e.message : String(e) });
  }
}

/** A model to compare, made afresh for each arm so what it spent is that arm's. */
export interface EvalModel {
  name: string;
  /** `spent` is the tokens it has been charged since it was made, where the provider says; null where it doesn't. */
  make: () => { model: Model; spent?: () => { in: number; out: number } | null };
}

/** One model under one arm, over every case. The scores are of the cases that were answered. */
export interface EvalRow {
  model: string;
  arm: Arm;
  cases: number;
  /** The cases the provider never answered: nothing is said of the model by those. */
  errors: number;
  passed: number;
  listsRight: number;
  listsWanted: number;
  fieldsRight: number;
  fieldsWanted: number;
  fieldsExtra: number;
  calls: number;
  tokensIn: number | null;
  tokensOut: number | null;
  results: CaseResult[];
}

export async function runEval({
  models,
  arms = ARMS,
  lists,
  cases,
  said,
}: {
  models: EvalModel[];
  arms?: readonly Arm[];
  lists: AddList<Listed>[];
  cases: EvalCase[];
  /** Told of each case as it ends, for a run long enough to want watching. */
  said?: (model: string, result: CaseResult) => void;
}): Promise<EvalRow[]> {
  const rows: EvalRow[] = [];
  for (const { name, make } of models) {
    for (const arm of arms) {
      const { model, spent } = make();
      const results: CaseResult[] = [];
      // One at a time: a provider's limit is met by a burst, and the order is the cases'.
      for (const test of cases) {
        const result = await runCase({ model, arm, lists, test });
        results.push(result);
        said?.(name, result);
      }
      const answered = results.filter((r) => !r.error);
      const sum = (of: (r: CaseResult) => number, from = answered) => from.reduce((n, r) => n + of(r), 0);
      const wants = new Map(cases.map((c) => [c.id, c.wants.length]));
      const tokens = spent?.() ?? null;
      rows.push({
        model: name,
        arm,
        cases: results.length,
        errors: results.length - answered.length,
        passed: sum((r) => +r.passed),
        listsRight: sum((r) => r.listsRight),
        listsWanted: sum((r) => wants.get(r.case) ?? 0),
        fieldsRight: sum((r) => r.fieldsRight),
        fieldsWanted: sum((r) => r.fieldsWanted),
        fieldsExtra: sum((r) => r.fieldsExtra),
        calls: sum((r) => r.calls, results),
        tokensIn: tokens?.in ?? null,
        tokensOut: tokens?.out ?? null,
        results,
      });
    }
  }
  return rows;
}

/** The rows as a table to paste: one line a model and arm. */
export function tableOf(rows: EvalRow[]): string {
  const line = (cells: (string | number)[]) => `| ${cells.join(" | ")} |`;
  const head = [
    "Model",
    "Definitions",
    "Passed",
    "Right list",
    "Right fields",
    "Extra fields",
    "No answer",
    "Model calls",
    "Tokens in",
    "Tokens out",
  ];
  return [
    line(head),
    line(head.map(() => "---")),
    ...rows.map((r) =>
      line([
        r.model,
        r.arm,
        `${r.passed}/${r.cases - r.errors}`,
        `${r.listsRight}/${r.listsWanted}`,
        `${r.fieldsRight}/${r.fieldsWanted}`,
        r.fieldsExtra,
        r.errors,
        r.calls,
        r.tokensIn ?? "n/a",
        r.tokensOut ?? "n/a",
      ]),
    ),
  ].join("\n");
}
