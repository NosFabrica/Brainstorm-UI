/**
 * One turn of adding something to a list by saying so: what the person said
 * goes to a model with what the list records (itemDraft `listBrief`) and one
 * thing it can do, `draft_item`; what comes back is the model's reply and how
 * the turn ended — an item drafted, the thing found already on the list, the
 * thing found not to exist, or neither yet.
 *
 * The rules are held here, not in the prompt. `draft_item` looks for the thing
 * on the list before it drafts, drafts by the list's own rules (itemDraft
 * `draftItem`), and asks whether the thing exists where the list can say; a
 * model that skips a step can't skip it. Nothing here signs or publishes, and
 * the model is given nothing that does.
 *
 * The model is a function: whoever calls this says how one is reached.
 */
import type { EventTemplate } from "@/lib/conceptCopy";
import type { HeaderEvent } from "@/lib/conceptResolution";
import {
  alreadyListed,
  draftItem,
  listBrief,
  type DraftOptions,
  type ItemDraft,
  type ListBrief,
} from "@/lib/itemDraft";
import { ITEM_RULES } from "@/lib/itemRules";
import type { ItemValues } from "@/lib/listItem";

export interface ToolCall {
  id: string;
  name: string;
  input: unknown;
}

export type AgentMessage =
  | { role: "user"; text: string }
  | { role: "assistant"; text: string | null; toolCalls: ToolCall[] }
  | { role: "tool"; callId: string; name: string; output: unknown };

export interface ToolSpec {
  name: string;
  description: string;
  /** JSON Schema of the tool's input. */
  inputSchema: Record<string, unknown>;
}

export interface ModelRequest {
  system: string;
  messages: AgentMessage[];
  tools: ToolSpec[];
}

export interface ModelReply {
  text: string | null;
  toolCalls: ToolCall[];
}

export type Model = (request: ModelRequest) => Promise<ModelReply>;

/**
 * How one thing asked for ended. `names` is which thing: its value in the field
 * two items are the same thing by (itemDraft `sameBy`), as the list reads it.
 * For a thing that couldn't be found, what it was called.
 */
export type AddOutcome<T> = { names: string | null } &
  /** An item ready for the person to look over and publish. `tail` is what its address was made with. */
  (
    | {
        kind: "draft";
        values: ItemValues;
        tail: string;
        draft: ItemDraft & { item: EventTemplate };
        /** What the person should know of how it was drafted (`Resolved` `note`). */
        note?: string;
      }
    /** The thing is on the list already: these are its items, to vouch for. */
    | { kind: "listed"; items: T[] }
    /** The list could say whether the thing exists, and it doesn't. */
    | { kind: "not-found"; why: string }
    /** More than one thing it could be, each as its values: whoever shows the turn can offer them to pick from. */
    | { kind: "which"; choices: ItemValues[] }
  );

/**
 * What a turn is doing, said as it starts each thing: waiting on the model, looking for a thing
 * on the list, or asking whether it exists. `names` is which thing, where the draft says.
 */
export type AddStep = { at: "model" } | { at: "list"; names: string | null } | { at: "exists"; names: string | null };

/** Which thing a draft means, as a list that can look it up found it. */
export type Resolved =
  /**
   * The one thing, with what was found out of it: the draft's values from here on. `note` is what
   * the person should know of a draft made this way (a place's pin put on its street, not its door).
   */
  | { found: "one"; values: ItemValues; note?: string }
  | { found: "none"; why: string }
  /** More than one thing it could be, each as its values: the person says which. */
  | { found: "several"; choices: ItemValues[] };

export interface AddDeps<T extends { tags: string[][] }> extends Pick<
  DraftOptions,
  "headerAt" | "templates" | "governing" | "known" | "also" | "address"
> {
  model: Model;
  /** The list the person opened. */
  opened: HeaderEvent;
  /** The items on the list, read when a turn first drafts: once a turn, however many things it drafts. */
  items: () => Promise<T[]>;
  /**
   * The list's items that may be this thing, for a list too long to read whole: asked for by the
   * thing, in place of `items`.
   */
  find?: (values: ItemValues) => Promise<T[]>;
  /** The field two items are the same thing by, where it isn't the one they're named by (itemDraft `sameBy`). */
  sameBy?: string;
  /**
   * Whether an item of the list is the thing a draft means, where no one field can say: a place
   * the map has no id for is the same place by its website, or by its name where it stands.
   * In place of the one-field rule (itemDraft `alreadyListed`).
   */
  same?: (values: ItemValues, item: T) => boolean;
  /**
   * Which thing a draft means, for a list whose things are looked up (a place, on the map) and not
   * taken at their word. Asked before the list is looked on: the thing is looked for as it was found.
   */
  resolve?: (values: ItemValues) => Promise<Resolved>;
  /**
   * Whether the thing a draft names exists, for a list that can say (a GitHub account's handle).
   * A list that can also find out more of it `suggests` values: they fill the list's own fields
   * the draft left empty, and nothing else.
   */
  verify?: (values: ItemValues) => Promise<{ ok: true; suggests?: ItemValues } | { ok: false; why: string }>;
  /** A draft's values as the list reads them: a handle out of "@handle" or a profile's address. */
  tidy?: (values: ItemValues) => ItemValues;
  /** The random tail of a drafted item's `d` (listItem `randomTail`). */
  tail: () => string;
  /** Told each thing the turn starts on, for whoever is showing the wait. */
  doing?: (step: AddStep) => void;
}

export interface AddTurn<T> {
  /** The conversation so far, to hand to the next turn. */
  messages: AgentMessage[];
  reply: string;
  /**
   * How each thing asked for ended, in the order asked; empty when the model asked something or
   * only talked. A thing drafted twice in a turn is here once, as it last was.
   */
  outcomes: AddOutcome<T>[];
}

/** How many times one turn may ask the model: a draft, a fix or two, an answer. */
const MAX_STEPS = 6;

const DRAFT_ITEM: ToolSpec = {
  name: "draft_item",
  description:
    "Draft one item for the list from a value per field, and check it. Reports one of: drafted; already-listed (the thing is on the list); not-found (the thing doesn't exist); several (more than one thing matches: the choices); problems (what to fix, per field). Drafting publishes nothing.",
  inputSchema: {
    type: "object",
    properties: {
      values: {
        type: "object",
        description: "A value for each field of the list you know: field name to value. Leave out what you don't know.",
        additionalProperties: { type: "string" },
      },
    },
    required: ["values"],
    additionalProperties: false,
  },
};

export function addSystemPrompt(brief: ListBrief): string {
  return `${ITEM_RULES}\n\nThe list:\n${JSON.stringify(brief, null, 2)}`;
}

function valuesOf(input: unknown): ItemValues | null {
  const values = (input as { values?: unknown } | null)?.values;
  if (!values || typeof values !== "object" || Array.isArray(values)) return null;
  const entries = Object.entries(values);
  return entries.every(([, v]) => typeof v === "string") ? (Object.fromEntries(entries) as ItemValues) : null;
}

async function draft<T extends { tags: string[][] }>(
  brief: ListBrief,
  input: unknown,
  deps: AddDeps<T>,
): Promise<{ output: unknown; outcome: AddOutcome<T> | null }> {
  const given = valuesOf(input);
  if (!given)
    return { output: { status: "error", message: 'Pass {"values": {"<field>": "<value>"}}.' }, outcome: null };
  let values = deps.tidy ? deps.tidy(given) : given;
  let note: string | undefined;
  // What people call the thing, for saying what is being done; `names` is which thing it is.
  const called = () => (brief.identifies && values[brief.identifies]?.trim()) || null;

  if (deps.resolve) {
    deps.doing?.({ at: "exists", names: called() });
    const which = await deps.resolve(values);
    if (which.found === "none")
      return {
        output: { status: "not-found", why: which.why },
        outcome: { kind: "not-found", names: called(), why: which.why },
      };
    // Of what was found, the list's own fields; what the draft itself said stays, to be checked as any draft's is.
    const recorded = (found: ItemValues) =>
      Object.fromEntries(
        Object.entries(found).filter(([name]) => name in given || brief.fields.some((f) => f.name === name)),
      );
    if (which.found === "several")
      return {
        output: {
          status: "several",
          // The choices reach the person as an outcome, for whoever shows them to draw: said again in words, they are read twice.
          message: `More than one thing matches. The choices are shown to the person as buttons to tap, so reply with one short question asking which they mean. When they say which, call draft_item again with its ${brief.sameBy}.`,
          choices: which.choices.map(recorded),
        },
        outcome: { kind: "which", names: called(), choices: which.choices.map(recorded) },
      };
    values = recorded(which.values);
    note = which.note;
  }

  // Which thing it is: by the field that says so, else by what it's called.
  const names = (brief.sameBy && values[brief.sameBy]?.trim()) || called();

  deps.doing?.({ at: "list", names: called() });
  const candidates = await (deps.find ? deps.find(values) : deps.items());
  const same = deps.same;
  const listed = same ? candidates.filter((item) => same(values, item)) : alreadyListed(brief, values, candidates);
  if (listed.length) return { output: { status: "already-listed" }, outcome: { kind: "listed", names, items: listed } };

  const tail = deps.tail();
  const draftOf = (v: ItemValues) =>
    draftItem(deps.opened, v, {
      tail,
      headerAt: deps.headerAt,
      templates: deps.templates,
      governing: deps.governing,
      known: deps.known,
      also: deps.also,
      address: deps.address,
    });
  const asGiven = draftOf(values);
  // What the model is told is what it or the person can put right. A link template the caller didn't
  // hand over is neither's: the draft keeps the note, and whoever shows the draft can say so.
  const problemsOf = (d: typeof asGiven) =>
    d.problems
      .filter((p) => p.code !== "template-not-given")
      .map(({ field, message, blocking }) => ({ field, message, blocking }));
  if (!asGiven.item) return { output: { status: "problems", problems: problemsOf(asGiven) }, outcome: null };

  if (deps.verify) deps.doing?.({ at: "exists", names: called() });
  const exists = (await deps.verify?.(values)) ?? { ok: true };
  if (!exists.ok)
    return {
      output: { status: "not-found", why: exists.why },
      outcome: { kind: "not-found", names, why: exists.why },
    };

  // What the list found out for itself fills its own fields the draft left empty. The person's word stands.
  const filled = Object.fromEntries(
    Object.entries(exists.suggests ?? {}).filter(
      ([name, value]) => value.trim() && !values[name]?.trim() && brief.fields.some((f) => f.name === name),
    ),
  );
  const fuller = Object.keys(filled).length ? draftOf({ ...values, ...filled }) : null;
  // A suggestion that spoils the draft is dropped: the item as the person gave it is sound.
  const [drafted, kept] = fuller?.item ? [fuller, { ...values, ...filled }] : [asGiven, values];

  return {
    output: {
      status: "drafted",
      title: drafted.resolved?.title ?? null,
      ...(drafted === fuller && { filled }),
      // A thing that was looked up is recorded as it was found: the model is told what that was.
      ...(deps.resolve && { values: kept }),
      ...(note && { note }),
      notes: problemsOf(drafted),
    },
    outcome: {
      kind: "draft",
      names,
      values: kept,
      tail,
      draft: { ...drafted, item: drafted.item! },
      ...(note && { note }),
    },
  };
}

/** How a turn ended, said plainly: what the person reads when the model ends one without a word. */
function inPlainWords<T>(outcomes: AddOutcome<T>[]): string {
  if (!outcomes.length) return "I couldn't get that drafted. Try saying what to add another way.";
  if (outcomes.length > 1) {
    const count = (kind: AddOutcome<T>["kind"]) => outcomes.filter((o) => o.kind === kind).length;
    const said = [
      count("draft") && `${count("draft")} drafted`,
      count("listed") && `${count("listed")} already on the list`,
      count("not-found") && `${count("not-found")} not found`,
      count("which") && `${count("which")} to pick from more than one`,
    ].filter(Boolean);
    return `${said.join(", ")}. The drafts are yours to look over.`;
  }
  const [outcome] = outcomes;
  if (outcome.kind === "listed") return "That's already on the list. You can vouch for the item that's there.";
  if (outcome.kind === "not-found") return outcome.why;
  if (outcome.kind === "which") return "There's more than one it could be. Which did you mean?";
  return `I've drafted ${outcome.draft.resolved?.title?.trim() || "it"}. It's yours to look over.`;
}

export async function addTurn<T extends { tags: string[][] }>(
  history: AgentMessage[],
  said: string,
  deps: AddDeps<T>,
): Promise<AddTurn<T>> {
  const messages: AgentMessage[] = [...history, { role: "user", text: said }];
  const brief = listBrief(deps.opened, {
    headerAt: deps.headerAt,
    governing: deps.governing,
    known: deps.known,
    sameBy: deps.sameBy,
  });
  if (!brief) {
    return {
      messages,
      reply: "This list's community list couldn't be found, so there's nowhere to add to.",
      outcomes: [],
    };
  }
  const system = addSystemPrompt(brief);
  // Nothing is published inside a turn, so the list is the same list for every thing the turn drafts.
  let read: Promise<T[]> | null = null;
  const within: AddDeps<T> = { ...deps, items: () => (read ??= deps.items()) };
  const outcomes: AddOutcome<T>[] = [];
  // One outcome per thing: the same thing asked for again in the turn (a draft put right) takes its place.
  const settle = (outcome: AddOutcome<T>) => {
    // A thing drafted or found listed was one of the choices, picked: the choosing is over.
    if (outcome.kind !== "which" && brief.sameBy) {
      const picked = outcome.names?.toLowerCase();
      for (let i = outcomes.length - 1; i >= 0; i--) {
        const was = outcomes[i];
        if (was.kind === "which" && was.choices.some((c) => c[brief.sameBy!]?.trim().toLowerCase() === picked))
          outcomes.splice(i, 1);
      }
    }
    const same = outcome.names?.toLowerCase();
    const at = same ? outcomes.findIndex((o) => o.names?.toLowerCase() === same) : -1;
    if (at >= 0) outcomes[at] = outcome;
    else outcomes.push(outcome);
  };

  for (let step = 0; step < MAX_STEPS; step++) {
    deps.doing?.({ at: "model" });
    const reply = await deps.model({ system, messages, tools: [DRAFT_ITEM] });
    if (!reply.toolCalls.length) {
      // What the person is shown is what the conversation holds: a model that ends without a word
      // would otherwise leave an empty message behind, which a provider refuses on every turn after.
      const ending = reply.text?.trim() || inPlainWords(outcomes);
      messages.push({ role: "assistant", text: ending, toolCalls: [] });
      return { messages, reply: ending, outcomes };
    }
    messages.push({ role: "assistant", text: reply.text, toolCalls: reply.toolCalls });

    for (const call of reply.toolCalls) {
      const result =
        call.name === DRAFT_ITEM.name
          ? await draft(brief, call.input, within)
          : { output: { status: "error", message: `There is no ${call.name}. You can draft_item.` }, outcome: null };
      if (call.name === DRAFT_ITEM.name && result.outcome) settle(result.outcome);
      messages.push({ role: "tool", callId: call.id, name: call.name, output: result.output });
    }
  }
  // Stopped, not finished: what the person is told is kept in the conversation here too.
  const ending = inPlainWords(outcomes);
  messages.push({ role: "assistant", text: ending, toolCalls: [] });
  return { messages, reply: ending, outcomes };
}
