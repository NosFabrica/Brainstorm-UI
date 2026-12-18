// @vitest-environment node
/**
 * The assistant's model comparison against real models (harness.ts). It spends credit on the key
 * it is given, so it never runs on its own: only through its own script, which says it is meant
 * (`ASSISTANT_EVAL=run`), and with `ASSISTANT_EVAL_KEY` and `ASSISTANT_EVAL_MODELS` both set, by
 * whoever's key it is. A key left set in a shell runs nothing under `npm test`.
 *
 *   ASSISTANT_EVAL_KEY=…  ASSISTANT_EVAL_MODELS=<dear model>,<cheap model>  npm run eval:assistant
 *
 * - `ASSISTANT_EVAL_MODELS`: the models to compare, by the provider's own ids, separated by commas.
 * - `ASSISTANT_EVAL_URL`: an OpenAI-style address other than OpenRouter's.
 * - `ASSISTANT_EVAL_ARMS`: some of `gated,upfront,withheld`, where not all three.
 *
 * The key is read from the environment and sent only to that address. Nothing here prints it.
 */
import { describe, expect, it } from "vitest";
import { chatCompletionsModel } from "@/services/assistant/model";
import { CASES, LISTS } from "./fixtures";
import { ARMS, runEval, tableOf, type Arm, type EvalModel } from "./harness";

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

// The test setup puts a fetch that refuses in place of the network before each test: this is the
// one suite that means to reach it, and takes the real one while it is still there.
const network = globalThis.fetch.bind(globalThis);

/** A model at the address, with what the provider says each reply cost added up. */
const reached = (model: string): EvalModel => ({
  name: model,
  make: () => {
    const spent = { in: 0, out: 0 };
    let told = false;
    return {
      model: chatCompletionsModel({ url: URL_, key: KEY, model }, async (url, init) => {
        const response = await network(url, init);
        const usage = (
          (await response
            .clone()
            .json()
            .catch(() => null)) as { usage?: { prompt_tokens?: number; completion_tokens?: number } } | null
        )?.usage;
        if (usage) {
          told = true;
          spent.in += usage.prompt_tokens ?? 0;
          spent.out += usage.completion_tokens ?? 0;
        }
        return response;
      }),
      spent: () => (told ? spent : null),
    };
  },
});

describe.skipIf(!MEANT || !KEY || !MODELS.length)("the assistant's model comparison, against real models", () => {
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
      console.log(`\n${tableOf(rows)}\n`);
      // A run that never got an answer measured nothing: the key, the address or a model's id is wrong.
      const answered = rows.flatMap((r) => r.results).filter((r) => !r.error);
      expect(answered.length, rows.flatMap((r) => r.results).find((r) => r.error)?.error).toBeGreaterThan(0);
    },
    30 * 60_000,
  );
});
