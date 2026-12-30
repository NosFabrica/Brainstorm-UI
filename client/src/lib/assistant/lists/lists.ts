/**
 * The lists capability: adding things to the house dictionary's lists by saying so. The model is
 * told each list by the name it is said by and what it holds; what an item of it records is read
 * from the list's own definition when the model opens it (`open_list`, itemDraft `listBrief`), one
 * list at a time, so what a turn costs doesn't grow with the dictionary.
 *
 * Which list a thing goes on is the model's to work out from what the thing is, and to say with
 * each draft. What must hold is held here, not in the prompt: `draft_item` is taken only for a list
 * the model has been shown; it looks for the thing on the list before it drafts, drafts by the
 * list's own rules (itemDraft `draftItem`), and asks whether the thing exists where the list can
 * say (its adapter: components/items/assistant/lists/readyLists). A model that skips a step can't
 * skip it. Nothing here signs or publishes, and the model is given nothing that does.
 */
import { DRAFTED } from "@/lib/assistant/claims";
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
import type { ItemValues } from "@/lib/listItem";
import type { Capability, CapabilityModule, ToolCall, ToolSpec, TurnContext, TurnDeps } from "@/lib/assistant/types";

/**
 * How one thing asked for ended. `list` is the list it was for (its coordinate), and `names` is
 * which thing: its value in the field two items are the same thing by (itemDraft `sameBy`), as
 * the list reads it. For a thing that couldn't be found, what it was called.
 */
export type AddOutcome<T> = { list: string; names: string | null } &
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

/** One list a turn can add to: where it is, and what it knows of its own things. */
export interface AddList<T extends { tags: string[][] }> extends Pick<
  DraftOptions,
  "headerAt" | "templates" | "governing" | "known" | "also" | "address"
> {
  /** The list's header, as the reader has it. */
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
   * What tells two things of one name apart, for a thing no field says which it is (`sameBy` has
   * no value for it): a place the map has no id for, by its town. Two drafts of one name are then
   * one thing only where this agrees too; without it, the name alone says.
   */
  apart?: (values: ItemValues) => string | null;
  /**
   * Whether a draft is an earlier draft put right, though what told them apart has changed: a
   * place first said to be in the wrong town, by its name and street. The later takes the
   * earlier's place, where without this they would be two things.
   */
  corrects?: (was: ItemValues, now: ItemValues) => boolean;
  /**
   * How putting one's name behind a thing on this list is said, for telling the person they can
   * where it's found listed already: "recommend it", of a book. Without it, "vouch for it".
   */
  backing?: string;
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
  /**
   * The service the list looks its things up on, by name (GitHub, OpenStreetMap): a link to a thing
   * there names it. The model is told it with the list, so what it is told of links is the list's own.
   */
  looksUp?: string;
}

export const DRAFT_ITEM = "draft_item";
export const OPEN_LIST = "open_list";

/** A list as a turn holds it: what the model calls it, what it records, and what it knows of its things. */
interface Named<T extends { tags: string[][] }> {
  /** How the model says which list: the list's own `d`, which reads as its name ("books"). */
  name: string;
  brief: ListBrief;
  list: AddList<T>;
}

/** The lists whose community list could be found, each under a name of its own. */
function named<T extends { tags: string[][] }>(lists: AddList<T>[]): Named<T>[] {
  const taken = new Set<string>();
  return lists.flatMap((list) => {
    const brief = listBrief(list.opened, {
      headerAt: list.headerAt,
      governing: list.governing,
      known: list.known,
      sameBy: list.sameBy,
    });
    if (!brief) return [];
    const d = list.opened.tags.find((t) => t[0] === "d")?.[1]?.trim() || "list";
    // Two lists of one `d` are two curators' lists: the second says so.
    let name = d;
    for (let n = 2; taken.has(name); n++) name = `${d}-${n}`;
    taken.add(name);
    return [{ name, brief, list }];
  });
}

/** Which list a call is for, as its input says it: one of the dictionary's, by name. */
const whichList = (names: string[], what: string) => ({
  type: "string",
  enum: names,
  description: `Which list ${what}, by its name.`,
});

function openListTool(names: string[]): ToolSpec {
  return {
    name: OPEN_LIST,
    description:
      "Open one of the house dictionary's lists to read what an item of it records: its fields, which are required, and the field that says which thing an item is. Open a list before drafting for it. Opening changes nothing.",
    inputSchema: {
      type: "object",
      properties: { list: whichList(names, "to open") },
      required: names.length > 1 ? ["list"] : [],
      additionalProperties: false,
    },
  };
}

function draftItemTool(names: string[]): ToolSpec {
  return {
    name: DRAFT_ITEM,
    description:
      "Draft one item for a list from a value per field, and check it. Reports one of: drafted; already-listed (the thing is on the list); not-found (the thing doesn't exist); several (more than one thing matches: the choices); problems (what to fix, per field). Drafting publishes nothing.",
    inputSchema: {
      type: "object",
      properties: {
        list: whichList(names, "the item is for"),
        values: {
          type: "object",
          description:
            "A value for each field of that list you know: field name to value. Leave out what you don't know.",
          additionalProperties: { type: "string" },
        },
      },
      // With one list there is nothing to say: the item is for it.
      required: names.length > 1 ? ["list", "values"] : ["values"],
      additionalProperties: false,
    },
  };
}

function valuesOf(input: unknown): ItemValues | null {
  const values = (input as { values?: unknown } | null)?.values;
  if (!values || typeof values !== "object" || Array.isArray(values)) return null;
  const entries = Object.entries(values);
  return entries.every(([, v]) => typeof v === "string") ? (Object.fromEntries(entries) as ItemValues) : null;
}

/**
 * The list couldn't be read. That is no one thing's lookup failing: nothing can be checked against
 * it, whatever is asked next, so the turn ends on it and the person hears why.
 */
const backingOf = (list: { backing?: string }) => list.backing?.trim() || "vouch for it";

class ListUnread extends Error {
  constructor(readonly why: unknown) {
    super("The list couldn't be read.");
  }
}

async function draft<T extends { tags: string[][] }>(
  { brief, list: deps }: Named<T>,
  input: unknown,
  turn: { tail: () => string; doing: TurnContext["doing"] },
): Promise<{ output: unknown; outcome: AddOutcome<T> | null }> {
  const given = valuesOf(input);
  if (!given)
    return { output: { status: "error", message: 'Pass {"values": {"<field>": "<value>"}}.' }, outcome: null };
  const list = brief.list;
  let values = deps.tidy ? deps.tidy(given) : given;
  let note: string | undefined;
  // What people call the thing, for saying what is being done; `names` is which thing it is.
  const called = () => (brief.identifies && values[brief.identifies]?.trim()) || null;

  if (deps.resolve) {
    turn.doing?.({ at: "exists", list, names: called() });
    const which = await deps.resolve(values);
    if (which.found === "none")
      return {
        output: { status: "not-found", why: which.why },
        outcome: { kind: "not-found", list, names: called(), why: which.why },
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
          message: `More than one thing matches. The choices are shown to the person as buttons to tap, so reply with one short question asking which they mean. When they say which, call draft_item again with ${brief.sameBy ? `its ${brief.sameBy}` : "every value of that choice"}.`,
          choices: which.choices.map(recorded),
        },
        outcome: { kind: "which", list, names: called(), choices: which.choices.map(recorded) },
      };
    values = recorded(which.values);
    note = which.note;
  }

  // Which thing it is: by the field that says so. Without it, by what it's called, and by what the
  // list tells two of a name apart by.
  const apart = deps.apart?.(values)?.trim();
  const names =
    (brief.sameBy && values[brief.sameBy]?.trim()) || (called() && apart ? `${called()} · ${apart}` : called());

  turn.doing?.({ at: "list", list, names: called() });
  const candidates = await (deps.find ? deps.find(values) : deps.items()).catch((e: unknown) => {
    throw new ListUnread(e);
  });
  const same = deps.same;
  const listed = same ? candidates.filter((item) => same(values, item)) : alreadyListed(brief, values, candidates);
  if (listed.length)
    return {
      output: {
        status: "already-listed",
        // Who listed it, and when, is on its card. A model left to explain it makes a reason up.
        message: `The item that's there is shown to the person as a card, with who listed it and when. Say it's already listed and that they can ${backingOf(deps)} from its card. Don't guess how or when it came to be there.`,
      },
      outcome: { kind: "listed", list, names, items: listed },
    };

  const tail = turn.tail();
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

  if (deps.verify) turn.doing?.({ at: "exists", list, names: called() });
  const exists = (await deps.verify?.(values)) ?? { ok: true };
  if (!exists.ok)
    return {
      output: { status: "not-found", why: exists.why },
      outcome: { kind: "not-found", list, names, why: exists.why },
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
      list,
      names,
      values: kept,
      tail,
      draft: { ...drafted, item: drafted.item! },
      ...(note && { note }),
    },
  };
}

/** What is said in place of the lists' instructions where there is no list to add to. */
const NO_LISTS = "There are no lists to add to just now: say so if they ask to add something to one.";

/** How the lists' work ended, said plainly: what the person reads when the model ends a turn without a word. */
function inPlainWords<T extends { tags: string[][] }>(outcomes: AddOutcome<T>[], lists: Named<T>[]): string | null {
  if (!outcomes.length) return null;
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
  if (outcome.kind === "listed") {
    const list = lists.find((l) => l.brief.list === outcome.list)?.list ?? {};
    return `That's already on the list. You can ${backingOf(list)} from its card.`;
  }
  if (outcome.kind === "not-found") return outcome.why;
  if (outcome.kind === "which") return "There's more than one it could be. Which did you mean?";
  return `I've drafted ${outcome.draft.resolved?.title?.trim() || "it"}. It's yours to look over.`;
}

/** One outcome per thing: the same thing asked for again in the turn (a draft put right) takes its place. */
function settle<T extends { tags: string[][] }>(
  outcomes: AddOutcome<T>[],
  outcome: AddOutcome<T>,
  { brief: { sameBy }, list }: Named<T>,
  /** What stood before this reply of the model's: only a draft from then can be one this puts right. */
  earlier: ReadonlySet<AddOutcome<T>>,
) {
  // A thing drafted or found listed was one of the choices, picked: the choosing is over.
  const picked = outcome.names?.toLowerCase();
  // Only a thing that says which it is can have been one of them: one with nothing to go by matches no choice.
  if (outcome.kind !== "which" && sameBy && picked) {
    for (let i = outcomes.length - 1; i >= 0; i--) {
      const was = outcomes[i];
      if (
        was.kind === "which" &&
        was.list === outcome.list &&
        was.choices.some((c) => c[sameBy]?.trim().toLowerCase() === picked)
      )
        outcomes.splice(i, 1);
    }
  }
  // Two lists' things may be called the same: a thing is one of its own list's.
  const same = outcome.names?.toLowerCase();
  // The same thing by what it's known by, or an earlier draft of it the list says this one puts
  // right. Two asked for in the one reply are side by side, neither said after the other: they
  // stay two, however alike.
  const at = outcomes.findIndex(
    (o) =>
      o.list === outcome.list &&
      ((!!same && o.names?.toLowerCase() === same) ||
        (o.kind === "draft" &&
          outcome.kind === "draft" &&
          earlier.has(o) &&
          !!list.corrects?.(o.values, outcome.values))),
  );
  if (at >= 0) outcomes[at] = outcome;
  else outcomes.push(outcome);
}

function openLists<T extends { tags: string[][] }>(deps: TurnDeps<T>, turn: TurnContext): Capability<T> {
  // Nothing is published inside a turn, so a list is the same list for every thing the turn drafts.
  const lists = named(deps.lists).map((one) => {
    let read: Promise<T[]> | null = null;
    return { ...one, list: { ...one.list, items: () => (read ??= one.list.items()) } };
  });
  // With no list to add to, the list rules would only promise what can't be done.
  if (!lists.length) return { id: "lists", tools: [], rules: [NO_LISTS], run: () => undefined };
  const names = lists.map((l) => l.name);
  const index = Object.fromEntries(
    lists.map(({ name, brief, list }) => [
      name,
      {
        holds: brief.plural,
        ...(brief.description && { about: brief.description }),
        ...(list.looksUp && { looks_up: list.looksUp }),
      },
    ]),
  );
  const open = deps.here ? lists.find((l) => l.brief.list === deps.here) : null;
  /** The list a call is for: the one it names, or the only one there is. */
  const listOf = (input: unknown) => {
    const name = (input as { list?: unknown } | null)?.list;
    return typeof name === "string" && name.trim()
      ? lists.find((l) => l.name === name.trim())
      : lists.length === 1
        ? lists[0]
        : undefined;
  };
  // The lists whose definition the model has been shown in this conversation: a draft is taken
  // only for one of these. Held here and not in the prompt: a model that skips the dictionary is
  // handed the definition in place of a draft. A list is one of these by what it was shown to
  // record, not by its name: a definition that has changed since, or another list that has come
  // to be called the same, is read again.
  const read = new Set(
    turn.history.flatMap((m) => {
      const output = m.role === "tool" ? (m.output as { records?: unknown } | null) : null;
      return output?.records ? [JSON.stringify(output.records)] : [];
    }),
  );
  const shown = new Set(lists.filter((l) => read.has(JSON.stringify(l.brief))).map((l) => l.name));
  let outcomes: AddOutcome<T>[] = [];

  // Of the reply being run: what stood before it, what the model had been shown when it wrote it,
  // and how each of its drafts has come out so far, by its place in the reply.
  let before: AddOutcome<T>[] = [];
  let earlier = new Set<AddOutcome<T>>();
  let shownBefore = new Set<string>();
  let results = new Map<number, { list: Named<T>; outcome: AddOutcome<T> }>();
  const soFar = () => {
    const now = [...before];
    [...results.keys()]
      .sort((a, b) => a - b)
      .forEach((at) => {
        const { list, outcome } = results.get(at)!;
        settle(now, outcome, list, earlier);
      });
    return now;
  };
  const reads = (list: Named<T>) => {
    shown.add(list.name);
    turn.doing({ at: "dictionary", list: list.brief.list });
  };

  return {
    id: "lists",
    claims: [DRAFTED],
    tools: [openListTool(names), draftItemTool(names)],
    rules: [`The house dictionary's lists you can add to, by name:\n${JSON.stringify(index, null, 2)}`],
    context:
      open && lists.length > 1
        ? [
            `The person has "${open.name}" open on their screen. A thing they name without saying where it goes is likelier meant for that list; one that plainly belongs on another goes there.`,
          ]
        : [],
    // Once more for each list it can add to, which it may have to read first (`open_list`).
    steps: lists.length,
    reply: () => {
      before = outcomes;
      earlier = new Set(before);
      shownBefore = new Set(shown);
      results = new Map();
    },
    // Each list's service is asked for one thing at a time, and the lists at the same time: a slow
    // map doesn't hold up GitHub. However they come back, they are kept in the order asked.
    queue: (call) => {
      const list = listOf(call.input);
      return call.name === DRAFT_ITEM && list && shownBefore.has(list.name) ? `list:${list.name}` : null;
    },
    run: async (call: ToolCall, at: number) => {
      const list = listOf(call.input);
      if (!list)
        return {
          status: "error",
          message: `Say which list, as "list": one of ${lists.map((l) => `"${l.name}"`).join(", ")}.`,
        };
      if (call.name === OPEN_LIST) {
        // What the list records, from its own definition as the reader has it.
        reads(list);
        return { status: "opened", name: list.name, records: list.brief };
      }
      if (!shownBefore.has(list.name)) {
        reads(list);
        return {
          status: "not-opened",
          name: list.name,
          message:
            "Nothing was drafted: this list hadn't been opened. This is what an item of it records. Draft again from these fields as they are named.",
          records: list.brief,
        };
      }
      // A lookup that breaks is the model's to hear of, for this one thing: the others of the
      // turn, this list's next among them, go on. The list itself unread ends the turn.
      const result = await draft(list, call.input, { tail: turn.tail, doing: turn.doing }).catch((e: unknown) => {
        if (e instanceof ListUnread) throw e.why;
        return {
          output: {
            status: "error",
            message: `This couldn't be looked up just now (${e instanceof Error ? e.message : String(e)}). Nothing was drafted for it: say so, and that it can be asked for again.`,
          },
          outcome: null,
        };
      });
      if (result.outcome) {
        results.set(at, { list, outcome: result.outcome });
        if (!turn.ended) deps.came?.(soFar());
      }
      return result.output;
    },
    settled: () => {
      outcomes = soFar();
    },
    ending: () => inPlainWords(outcomes, lists),
    parts: () => ({ outcomes }),
  };
}

export const lists: CapabilityModule = { id: "lists", open: openLists };
