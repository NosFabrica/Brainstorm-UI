/**
 * The instructions' own part of a turn (docs/agents/assistant-instructions.md): before the turn's
 * first call, the instructions that bear on what the person said are found (./find) and told last
 * in the prompt; after it, the model can look for more (`find_instructions`) and read one whole
 * (`read_instruction`). Not one of the registry's capabilities: it is offered by the turn
 * (lib/assistant/turn), over what the others offer, wherever there is something to find.
 */
import type { Capability, ToolSpec, TurnContext } from "@/lib/assistant/types";
import type { Found, Library } from "./find";

export const FIND_INSTRUCTIONS = "find_instructions";
export const READ_INSTRUCTION = "read_instruction";

/** How many of what a search found are told before the first call, and how much of them whole. */
const TOLD_FIRST = 3;
const TOLD_WHOLE = 1600;
/** Of what was found before the first call, only what scored this near the best is told. */
const NEAR_BEST = 0.5;
/** How many find_instructions reports. */
const FOUND_MOST = 6;

function tools(areas: string[]): ToolSpec[] {
  return [
    {
      name: FIND_INSTRUCTIONS,
      description: `Look through Brainstorm's own instructions: how things are done on Brainstorm, what its words mean, and its pages. Reports the best matches, each by id with what it's for. Instructions are kept on: ${areas.join(", ")}.`,
      inputSchema: {
        type: "object",
        properties: { query: { type: "string", description: "What to look for, in a few words." } },
        required: ["query"],
        additionalProperties: false,
      },
    },
    {
      name: READ_INSTRUCTION,
      description: "Read one of Brainstorm's instructions whole, by its id.",
      inputSchema: {
        type: "object",
        properties: { id: { type: "string", description: "The instruction's id." } },
        required: ["id"],
        additionalProperties: false,
      },
    },
  ];
}

/** The found instructions as the model is told them before its first call: the best whole, the rest by summary. */
async function told(found: Found[], library: Library): Promise<string | null> {
  if (!found.length) return null;
  let room = TOLD_WHOLE;
  const parts: string[] = [];
  for (const { meta } of found) {
    // One whose body can't be loaded just now (offline, or a deploy since the page loaded) is told
    // by its summary: the turn goes on without it.
    const whole = await library.read(meta.id).catch(() => undefined);
    if (whole && whole.body.length <= room) {
      room -= whole.body.length;
      parts.push(`${meta.id}:\n${whole.body}`);
    } else parts.push(`${meta.id}: ${meta.summary} (read_instruction for the whole)`);
  }
  return `Brainstorm's instructions that may bear on what they just said:\n\n${parts.join("\n\n")}`;
}

/**
 * The guide for one turn, over `library()` as it stands (what the turn offers decides what is in
 * it). Offered only where there is something to find. `picked`: the instruction whose skill the
 * person picked, told whole whatever they said.
 */
export function guideFor<T>(
  library: () => Library,
  turn: TurnContext,
  picked?: string,
): Capability<T> & { prepare: () => Promise<void> } {
  let first: string | null = null;
  /** Whether the model has looked: the steps reading takes are given only to a turn that does. */
  let used = false;
  return {
    id: "guide",
    get tools() {
      const all = library().all;
      return all.length ? tools([...new Set(all.map((i) => i.area))].sort()) : [];
    },
    rules: [],
    get context() {
      return first ? [first] : [];
    },
    get steps() {
      return used ? 2 : 0;
    },
    prepare: async () => {
      const lib = library();
      // One not in the library is one told on every call already, or whose tools aren't offered.
      const skill =
        picked && lib.all.some((i) => i.id === picked) ? await lib.read(picked).catch(() => undefined) : undefined;
      // Only what matched near as well as the best: a word in common is no reason to tell one.
      const found = lib.all.length ? lib.find(turn.said, TOLD_FIRST) : [];
      const others = await told(
        found.filter((f) => f.score >= found[0].score * NEAR_BEST && f.meta.id !== skill?.id),
        lib,
      );
      const chosen = skill && `Brainstorm's instructions for the skill they picked:\n\n${skill.id}:\n${skill.body}`;
      first = [chosen, others].filter(Boolean).join("\n\n") || null;
    },
    run: async (call) => {
      const input = (call.input ?? {}) as { query?: unknown; id?: unknown };
      used = true;
      turn.doing({ at: "instructions" });
      if (call.name === FIND_INSTRUCTIONS) {
        const query = typeof input.query === "string" ? input.query.trim() : "";
        if (!query) return { status: "error", message: "Say what to look for, as query." };
        const found = library().find(query, FOUND_MOST);
        return found.length
          ? { status: "found", instructions: found.map((f) => ({ id: f.meta.id, summary: f.meta.summary })) }
          : {
              status: "none",
              message: "No instruction is about that: answer from what you know, and say so where it matters.",
            };
      }
      const id = typeof input.id === "string" ? input.id.trim() : "";
      let whole: Awaited<ReturnType<Library["read"]>>;
      try {
        whole = id ? await library().read(id) : undefined;
      } catch (e) {
        return {
          status: "error",
          message: `That instruction couldn't be loaded just now (${e instanceof Error ? e.message : String(e)}): go on without it.`,
        };
      }
      return whole
        ? { status: "read", id: whole.id, instruction: whole.body }
        : { status: "error", message: `There is no instruction "${id}" here: find_instructions gives their ids.` };
    },
  };
}
