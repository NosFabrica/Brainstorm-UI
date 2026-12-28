// @vitest-environment node
/**
 * The assistant's evals against real models. It spends credit on the key
 * it is given, so it never runs on its own: only through its own script, which says it is meant
 * (`ASSISTANT_EVAL=run`), and with `ASSISTANT_EVAL_KEY` and `ASSISTANT_EVAL_MODELS` both set, by
 * whoever's key it is. A key left set in a shell runs nothing under `npm test`.
 *
 *   ASSISTANT_EVAL_KEY=…  ASSISTANT_EVAL_MODELS=<dear model>,<cheap model>  npm run eval:assistant
 *
 * - `ASSISTANT_EVAL_MODELS`: the models to compare, by the provider's own ids, separated by commas.
 * - `ASSISTANT_EVAL_URL`: an OpenAI-style address other than OpenRouter's.
 *   Brainstorm AI is one: `<API>/user/ai/v1`, asked as the app asks it (streamed, with its limit, a
 *   busy answer waited out), with `ASSISTANT_EVAL_KEY` a session token of a throwaway account's. The
 *   gateway takes 30 calls a minute from one reader, so a run waits on it.
 * - `ASSISTANT_EVAL_SUITE`: `lists`, `tools` or `answers`, where not all.
 *   - `lists` (harness.ts): adding to lists, `gated` against `upfront` against `withheld` definitions.
 *   - `tools` (toolHarness.ts): a case or more a capability (toolCases.ts), each with its instruction
 *     file and, where a case names one, without it: an instruction the models do as well without is
 *     one to cut (docs/agents/assistant-instructions.md).
 *   - `answers` (answers.ts): the help with a reply, a comment or a quote, with what is around the post and
 *     without. Two calls a case.
 * - `ASSISTANT_EVAL_WITH=only`: the `tools` suite without its withheld arm, for before and after a change.
 * - `ASSISTANT_EVAL_ARMS`: some of `gated,upfront,withheld`, where not all three (`lists` only).
 *
 * The key is read from the environment and sent only to that address. Nothing here prints it.
 */
import { describe, expect, it } from "vitest";
import { readInstructions } from "@/lib/assistant/instructions/plugin";
import { chatCompletionsModel, houseModel } from "@/services/assistant/model";
import { CASES, LISTS } from "./fixtures";
import { ARMS, runEval, tableOf, type Arm, type EvalModel } from "./harness";
import { ANSWER_CASES, answerTableOf, runAnswerCase, type AnswerResult } from "./answers";
import { TOOL_CASES } from "./toolCases";
import { runToolEval, toolTableOf, withheldTableOf } from "./toolHarness";

const env = (name: string) => process.env[name]?.trim() ?? "";
const KEY = env("ASSISTANT_EVAL_KEY");
const MODELS = env("ASSISTANT_EVAL_MODELS")
  .split(",")
  .map((m) => m.trim())
  .filter(Boolean);
const URL_ = env("ASSISTANT_EVAL_URL") || "https://openrouter.ai/api/v1";
const MEANT = env("ASSISTANT_EVAL") === "run";
const asked = env("ASSISTANT_EVAL_ARMS")
  .split(",")
  .map((a) => a.trim())
  .filter(Boolean);
// An arm that isn't one is a slip to hear of, not a reason to run all three.
const unknown = asked.filter((a) => !ARMS.includes(a as Arm));
if (MEANT && unknown.length)
  throw new Error(`ASSISTANT_EVAL_ARMS names no such arm: ${unknown.join(", ")}. There are ${ARMS.join(", ")}.`);
const arms = asked.length ? ARMS.filter((a) => asked.includes(a)) : ARMS;
const SUITES = ["lists", "tools", "answers"] as const;
const suite = env("ASSISTANT_EVAL_SUITE");
if (MEANT && suite && !SUITES.includes(suite as (typeof SUITES)[number]))
  throw new Error(`ASSISTANT_EVAL_SUITE names no such suite: ${suite}. There are ${SUITES.join(", ")}.`);
const runs = (one: (typeof SUITES)[number]) => MEANT && !!KEY && MODELS.length > 0 && (!suite || suite === one);

// The test setup puts a fetch that refuses in place of the network before each test: this is the
// one suite that means to reach it, and takes the real one while it is still there.
const network = globalThis.fetch.bind(globalThis);

/** What a run was billed for, and how long it took: the usage each answer carried, whole or at a stream's end. */
interface Bill {
  calls: number;
  in: number;
  cached: number;
  out: number;
  seconds: number;
}
const bills = new Map<string, Bill>();

interface Usage {
  prompt_tokens?: number;
  completion_tokens?: number;
  prompt_tokens_details?: { cached_tokens?: number } | null;
}

function usageIn(text: string): Usage | null {
  const lines = text.startsWith("data:") ? text.split("\n").map((l) => l.replace(/^data:\s*/, "")) : [text];
  for (const line of lines.reverse()) {
    try {
      const usage = (JSON.parse(line) as { usage?: Usage | null }).usage;
      if (usage) return usage;
    } catch {
      // Not JSON (`[DONE]`, a blank line): the one before it.
    }
  }
  return null;
}

/** A model at the address, with what the provider says each reply cost added up. */
const reached = (model: string): EvalModel => ({
  name: model,
  make: () => {
    const spent = { in: 0, out: 0 };
    let told = false;
    const send = async (url: string, init: RequestInit) => {
      const at = Date.now();
      const response = await network(url, init);
      const copy = response.clone();
      // Read whole here, so what it cost is counted before the turn goes on.
      const usage = usageIn(await copy.text().catch(() => ""));
      if (usage) {
        told = true;
        spent.in += usage.prompt_tokens ?? 0;
        spent.out += usage.completion_tokens ?? 0;
        const bill = bills.get(model) ?? { calls: 0, in: 0, cached: 0, out: 0, seconds: 0 };
        bills.set(model, {
          calls: bill.calls + 1,
          in: bill.in + (usage.prompt_tokens ?? 0),
          cached: bill.cached + (usage.prompt_tokens_details?.cached_tokens ?? 0),
          out: bill.out + (usage.completion_tokens ?? 0),
          seconds: bill.seconds + (Date.now() - at) / 1000,
        });
      }
      return response;
    };
    const house = URL_.replace(/\/+$/, "").endsWith("/user/ai/v1");
    const asked = house
      ? houseModel({ url: URL_, model }, (url, init) =>
          send(url, { ...init, headers: { ...init.headers, access_token: KEY } }),
        )
      : chatCompletionsModel({ url: URL_, key: KEY, model }, send);
    return {
      // Brainstorm AI streams in the app, so it is streamed here.
      model: house ? (request) => asked(request, { saying: () => {} }) : asked,
      spent: () => (told ? spent : null),
    };
  },
});

const billTable = () =>
  [
    "| Model | Calls | Tokens in | Of them cached | Tokens out | Seconds a call |",
    "| --- | --- | --- | --- | --- | --- |",
    ...[...bills].map(
      ([model, b]) =>
        `| ${model} | ${b.calls} | ${b.in} | ${b.cached} | ${b.out} | ${(b.seconds / b.calls).toFixed(1)} |`,
    ),
  ].join("\n");

describe.skipIf(!runs("lists"))("the assistant's model comparison, against real models", () => {
  it(
    "asks each model the same things, with the dictionary's definitions and without",
    async () => {
      const rows = await runEval({
        models: MODELS.map(reached),
        arms,
        lists: LISTS,
        cases: CASES,
        said: (model, r) =>
          console.log(
            `${r.error ? "----" : r.passed ? "pass" : "FAIL"}  ${model}  ${r.arm}  ${r.case}  (${r.calls} calls${r.error ? `; no answer: ${r.error}` : ""})`,
          ),
      });
      console.log(`\n${tableOf(rows)}\n\n${billTable()}\n`);
      // A run that never got an answer measured nothing: the key, the address or a model's id is wrong.
      const answered = rows.flatMap((r) => r.results).filter((r) => !r.error);
      expect(answered.length, rows.flatMap((r) => r.results).find((r) => r.error)?.error).toBeGreaterThan(0);
    },
    30 * 60_000,
  );
});

describe.skipIf(!runs("tools"))("the assistant's capabilities and instructions, against real models", () => {
  it(
    "asks each model each capability's cases, with each case's instruction and without it",
    async () => {
      const rows = await runToolEval({
        models: MODELS.map(reached),
        cases: TOOL_CASES,
        ...(env("ASSISTANT_EVAL_WITH") !== "only" && {
          instructions: Object.fromEntries(readInstructions().map((i) => [i.id, i.body])),
        }),
        said: (model, r) =>
          console.log(
            `${r.error ? "----" : r.passed ? "pass" : "FAIL"}  ${model}  ${r.arm}  ${r.case}  [${r.calls.join(" ")}]${r.why.length ? `  ${r.why.join("; ")}` : ""}${r.error ? `; no answer: ${r.error}` : ""}`,
          ),
      });
      console.log(`\n${toolTableOf(rows)}\n\n${withheldTableOf(rows)}\n\n${billTable()}\n`);
      const answered = rows.flatMap((r) => r.results).filter((r) => !r.error);
      expect(answered.length, rows.flatMap((r) => r.results).find((r) => r.error)?.error).toBeGreaterThan(0);
    },
    30 * 60_000,
  );
});

describe.skipIf(!runs("answers"))("the help with an answer, against real models", () => {
  it(
    "asks each model for ideas for each conversation, with what is around it and without",
    async () => {
      const all: AnswerResult[] = [];
      for (const reach of MODELS.map(reached)) {
        const { model } = reach.make();
        const results: AnswerResult[] = [];
        for (const test of ANSWER_CASES)
          for (const arm of ["around", "alone"] as const) results.push(await runAnswerCase(model, test, arm));
        console.log(`\n${answerTableOf(reach.name, results)}\n`);
        all.push(...results);
      }
      console.log(`${billTable()}\n`);
      expect(all.filter((r) => !r.error).length, all.find((r) => r.error)?.error).toBeGreaterThan(0);
    },
    30 * 60_000,
  );
});
