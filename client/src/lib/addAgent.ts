/**
 * One turn of adding something to a list by saying so: what the person said
 * goes to a model with what each list it can add to records (itemDraft
 * `listBrief`) and one thing it can do, `draft_item`; what comes back is the
 * model's reply and how the turn ended — an item drafted, the thing found
 * already on its list, the thing found not to exist, or neither yet.
 *
 * Which list a thing goes on is the model's to work out from what the thing
 * is, and to say with each draft. There is one conversation, not one a list.
 *
 * The rules are held here, not in the prompt. `draft_item` looks for the thing
 * on the list before it drafts, drafts by the list's own rules (itemDraft
 * `draftItem`), and asks whether the thing exists where the list can say; a
 * model that skips a step can't skip it. Nothing here signs or publishes, and
 * the model is given nothing that does.
 *
 * Where the caller offers them, a turn can do two things more (lib/assistantRules):
 * `draft_post` drafts a post for the person to read over and publish, and
 * `read_feed` reads their feed, the latest posts of whom they follow, for the
 * model to sum up and for whoever shows the turn to show, and `open_page`
 * names a page of Brainstorm (lib/assistantPages) for whoever shows the turn
 * to take the person to. `read_setting` and `change_setting` read and change
 * the person's settings (lib/assistantSettings): a change is handed back for
 * whoever shows the turn to apply, at once or once the person confirms it.
 * None of them publishes as the person.
 *
 * Where the caller hands it a search (lib/assistantSearch), a turn can search
 * Brainstorm's relay as the Search page does (`search_relay`), chart what it
 * found (`chart_search`, counted in code), and pick results to show under a
 * heading (`feature_results`).
 *
 * Where the caller hands it a relay bench (lib/assistantRelayTools), a turn can
 * also work with relays as a client does: read a NIP, ask relays for events and
 * send them events signed by throwaway test keys, to check how they behave.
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
import { FEED_RULES, GENERAL_RULES, PAGE_RULES, POST_RULES, SETTING_RULES } from "@/lib/assistantRules";
import {
  ASSISTANT_SETTINGS,
  applyDelta,
  choiceLabel,
  growsPast,
  normalizeAll,
  settingOf,
  waitsForConfirm,
  type SettingChange,
  type SettingValue,
} from "@/lib/assistantSettings";
import { ASSISTANT_PAGES, pageFor } from "@/lib/assistantPages";
import {
  RELAY_TOOLS,
  READ_NIP,
  relayOutputShort,
  relayRules,
  relayTools,
  runRelayTool,
  type RelayBench,
} from "@/lib/assistantRelayTools";
import {
  CHART_SEARCH,
  FEATURE_RESULTS,
  SEARCH_RELAY,
  SEARCH_RULES,
  SEARCH_TABS,
  SEARCH_TOOLS,
  chartOf,
  chartSearchTool,
  featureOf,
  featureResultsTool,
  searchAskOf,
  searchHref,
  searchOutput,
  searchOutputShort,
  searchRelayTool,
  type SearchBench,
  type SearchChart,
  type SearchFeature,
  type SearchRead,
} from "@/lib/assistantSearch";
import type { NostrEvent } from "nostr-tools";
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

/**
 * What a turn is doing, said as it starts each thing: waiting on the model, reading a list's
 * definition from the house dictionary, looking for a thing on its list, or asking whether it
 * exists. `list` is which list, and `names` which thing, where the draft says.
 */
export type AddStep =
  | { at: "model" }
  | { at: "feed" }
  | { at: "settings" }
  | { at: "relays" }
  | { at: "search"; query: string }
  | { at: "nip"; nip: string }
  | { at: "dictionary"; list: string }
  | { at: "list"; list: string; names: string | null }
  | { at: "exists"; list: string; names: string | null };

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
}

/** A post drafted for the person to read over and publish. `key` is which draft: one put right keeps its key. */
export interface PostDraft {
  key: string;
  text: string;
}

/** One post of the person's feed, and who wrote it as they'd name them. */
export interface FeedNote {
  event: NostrEvent;
  author: string;
}

/** The feed as it was read: its posts, newest first, and how many people it was read for. */
export interface FeedRead {
  notes: FeedNote[];
  follows: number;
}

export interface AddDeps<T extends { tags: string[][] }> {
  model: Model;
  /** Whether it may draft posts for the person (`draft_post`). Drafting publishes nothing. */
  posting?: boolean;
  /** Reads the person's feed, where it may (`read_feed`): the latest posts of the people they follow. */
  feed?: (ask: { limit: number }) => Promise<FeedRead>;
  /** Whether it may name a page of Brainstorm to take the person to (`open_page`). */
  pages?: boolean;
  /**
   * Reads the person's settings, where it may read and change them (`read_setting`, `change_setting`).
   * A change is not made here: it is handed back in the turn's `changes`.
   */
  settings?: (key: string) => Promise<SettingValue>;
  /**
   * The relay bench, where it may work with relays itself (lib/assistantRelayTools): read NIPs, ask
   * relays, and send them events signed by test keys. It never signs as the person but to authenticate.
   */
  relays?: RelayBench;
  /**
   * Searches Brainstorm's relay, where it may (`search_relay`, and the charts and picks made of
   * what it finds). Reads only.
   */
  search?: SearchBench;
  /** The lists the turn can add to. One whose community list can't be found is left out. */
  lists: AddList<T>[];
  /**
   * The list on the person's screen, where there is one of these (its coordinate): a thing that
   * doesn't say where it goes is likelier meant for there.
   */
  here?: string | null;
  /** The random tail of a drafted item's `d` (listItem `randomTail`). */
  tail: () => string;
  /** Told each thing the turn starts on, for whoever is showing the wait. */
  doing?: (step: AddStep) => void;
  /**
   * Told how things have ended so far, each time one more has: a draft can be shown while the
   * model is still to say its last word. In the order asked, as the turn's `outcomes` will be.
   */
  came?: (outcomes: AddOutcome<T>[]) => void;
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
  /** The posts drafted in the turn, in the order drafted: one drafted again is here once, as it last was. */
  posts: PostDraft[];
  /** The feed, where the turn read it: as it was last read. */
  feed: FeedRead | null;
  /** The page the turn named to take the person to, where it named one: the last it named. */
  page: { path: string; name: string } | null;
  /** The settings changes the turn asked for, one a setting: the last asked for each. */
  changes: SettingChange[];
  /** The searches the turn ran, in the order run: for a later turn's chart or pick (`SearchBench` `recall`). */
  searches: SearchRead[];
  /** What the turn showed of its searches, in the order shown: each search, and the charts and picks made of them. */
  shown: SearchShown[];
}

/** One thing a turn showed of a search. */
export type SearchShown =
  | { kind: "search"; read: SearchRead }
  | { kind: "chart"; chart: SearchChart }
  | { kind: "feature"; feature: SearchFeature };

/**
 * How many times one turn may ask the model: a draft, a fix or two, an answer. And once more for
 * each list it can add to, which it may have to read first (`open_list`).
 */
const MAX_STEPS = 6;
/** And this many more where it works with relays: reading the NIPs, then a case or two a call. */
const RELAY_STEPS = 14;
const RELAY_QUEUE = "\u0000relays";
const LAST_STEP =
  "This is your last step this turn: call no more tools. Report what you have found so far, and what is still to check, which they can ask you to carry on with.";
const RELAYS_STOPPED =
  "I ran out of steps before I could finish. The relay checks I ran are listed above: ask me to carry on and I'll pick up from there.";

const DRAFT_ITEM = "draft_item";
const OPEN_LIST = "open_list";
const DRAFT_POST = "draft_post";
const READ_FEED = "read_feed";
const OPEN_PAGE = "open_page";
const READ_SETTING = "read_setting";
const CHANGE_SETTING = "change_setting";
const SETTINGS_QUEUE = "\u0000settings";
const SEARCH_QUEUE = "\u0000search";
/** Posts the model is shown of a feed read, at most, and of each post's text. */
const FEED_MOST = 20;
const FEED_DEFAULT = 10;
const FEED_TEXT = 600;
const FEED_QUEUE = "\u0000feed";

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

function draftPostTool(): ToolSpec {
  return {
    name: DRAFT_POST,
    description:
      "Draft a post (a public note) for the person to publish under their own name, from the whole text it should say. To change a post drafted earlier, give its id as replaces. Reports drafted, with the draft's id. Drafting publishes nothing: the person reads it over, can change it, and publishes it.",
    inputSchema: {
      type: "object",
      properties: {
        text: { type: "string", description: "The post's whole text, as it would be published." },
        replaces: { type: "string", description: "The id of a post drafted earlier that this one takes the place of." },
      },
      required: ["text"],
      additionalProperties: false,
    },
  };
}

function readFeedTool(): ToolSpec {
  return {
    name: READ_FEED,
    description:
      "Read the person's feed: the latest posts (the last two days) of the people they follow, newest first, each with its author, when it was posted, and its text. The posts are shown to the person as cards beside your reply. Reading changes nothing.",
    inputSchema: {
      type: "object",
      properties: {
        limit: {
          type: "integer",
          minimum: 1,
          maximum: FEED_MOST,
          description: `How many posts, at most. ${FEED_DEFAULT} unless they asked for more or fewer.`,
        },
      },
      additionalProperties: false,
    },
  };
}

function openPageTool(): ToolSpec {
  const pages = ASSISTANT_PAGES.map(
    (p) => `- ${p.key}: ${p.name}. ${p.holds}${p.about ? ` (about: ${p.about})` : ""}`,
  ).join("\n");
  return {
    name: OPEN_PAGE,
    description: `Open a page of Brainstorm for the person, beside this chat. The pages, by key, with what is done on each:\n${pages}`,
    inputSchema: {
      type: "object",
      properties: {
        page: { type: "string", enum: ASSISTANT_PAGES.map((p) => p.key), description: "Which page, by its key." },
        about: { type: "string", description: "For a page that needs it: who or what the page is of." },
        tab: {
          type: "string",
          enum: Object.keys(SEARCH_TABS),
          description: "For search: which of its tabs to open it on. all unless they want one kind of thing.",
        },
      },
      required: ["page"],
      additionalProperties: false,
    },
  };
}

/** Each setting as the model is told it: what it decides, where it is kept, its choices or what it holds. */
function settingsIndex(): string {
  return ASSISTANT_SETTINGS.map((s) => {
    const takes =
      s.type === "choice"
        ? `Choices: ${s.choices.map((c) => `${c.value} (${c.label})`).join(", ")}.`
        : `A list of ${s.entry}${s.most ? `, at most ${s.most}` : ""}.`;
    const lands = waitsForConfirm(s) ? "The person confirms a change." : "A change is made at once, with Undo.";
    return `- ${s.key}: ${s.name}. ${s.about} ${takes} ${lands}`;
  }).join("\n");
}

function readSettingTool(): ToolSpec {
  return {
    name: READ_SETTING,
    description: `Read what one of the person's settings is set to. Reading changes nothing. The settings, by key:\n${settingsIndex()}`,
    inputSchema: {
      type: "object",
      properties: {
        setting: {
          type: "string",
          enum: ASSISTANT_SETTINGS.map((s) => s.key),
          description: "Which setting, by its key.",
        },
      },
      required: ["setting"],
      additionalProperties: false,
    },
  };
}

function changeSettingTool(): ToolSpec {
  return {
    name: CHANGE_SETTING,
    description:
      "Change one of the person's settings (listed with read_setting). For a setting of choices, give value. For a list, give add and remove: what is on it already and not named stays. Reports changed (made as your reply is shown, with Undo), waiting (shown to the person on a card to confirm), unchanged, or what is wrong.",
    inputSchema: {
      type: "object",
      properties: {
        setting: {
          type: "string",
          enum: ASSISTANT_SETTINGS.map((s) => s.key),
          description: "Which setting, by its key.",
        },
        value: { type: "string", description: "For a setting of choices: the choice, by its value." },
        add: { type: "array", items: { type: "string" }, description: "For a list: what to put on it." },
        remove: { type: "array", items: { type: "string" }, description: "For a list: what to take off it." },
      },
      required: ["setting"],
      additionalProperties: false,
    },
  };
}

/** What the model is told of a list's private part, which it can't see. */
const PRIVATE_PART = "It has a private part too, which can't be read or changed here: anyone on it is not in holds.";

/** A setting as the model reads it. */
function settingOutput(key: string, value: SettingValue) {
  const setting = settingOf(key)!;
  return value.kind === "choice"
    ? { status: "read", setting: key, name: setting.name, value: value.value, means: choiceLabel(setting, value.value) }
    : {
        status: "read",
        setting: key,
        name: setting.name,
        holds: value.values,
        count: value.values.length,
        ...(value.hidden && { private: PRIVATE_PART }),
      };
}

/** What a call to change_setting comes to: a change to hand back, or what to tell the model instead. */
async function settingChange(
  input: unknown,
  read: (key: string) => Promise<SettingValue>,
  id: string,
): Promise<{ change: SettingChange | null; output: unknown }> {
  const { setting: key, value, add, remove } = (input ?? {}) as Record<string, unknown>;
  const setting = typeof key === "string" ? settingOf(key.trim()) : undefined;
  if (!setting)
    return {
      change: null,
      output: {
        status: "error",
        message: `There is no such setting. They are: ${ASSISTANT_SETTINGS.map((s) => s.key).join(", ")}.`,
      },
    };
  const confirm = waitsForConfirm(setting);
  const told = (change: SettingChange) => ({
    change,
    output: confirm
      ? {
          status: "waiting",
          id,
          message:
            "Shown to the person on a card to confirm. Nothing has changed until they do: ask them to look it over.",
        }
      : { status: "changed", id, message: "Changed as your reply is shown. They can undo it beside your reply." },
  });
  if (setting.type === "choice") {
    const to = typeof value === "string" ? value.trim() : "";
    if (!setting.choices.some((c) => c.value === to))
      return {
        change: null,
        output: {
          status: "problems",
          message: `Nothing was changed: give value as one of ${setting.choices.map((c) => `"${c.value}"`).join(", ")}.`,
        },
      };
    const now = await read(setting.key);
    const from = now.kind === "choice" ? now.value : "";
    if (from === to)
      return { change: null, output: { status: "unchanged", message: `It is ${choiceLabel(setting, to)} already.` } };
    return told({ id, setting: setting.key, type: "choice", from, to });
  }
  const adding = normalizeAll(setting, add);
  const removing = normalizeAll(setting, remove);
  const bad = [...adding.bad, ...removing.bad];
  if (bad.length)
    return {
      change: null,
      output: { status: "problems", message: `Nothing was changed: ${JSON.stringify(bad)} isn't ${setting.entry}.` },
    };
  // Named both to add and to take off, a thing is neither: what the card shows and what is signed must agree.
  const both = adding.ok.filter((x) => removing.ok.includes(x));
  const toAdd = adding.ok.filter((x) => !both.includes(x));
  const toRemove = removing.ok.filter((x) => !both.includes(x));
  if (!toAdd.length && !toRemove.length)
    return {
      change: null,
      output: {
        status: "problems",
        message: both.length
          ? `Nothing was changed: ${JSON.stringify(both)} was named both to add and to remove. Say which.`
          : "Nothing was changed: say what to add or remove.",
      },
    };
  const now = await read(setting.key);
  const before = now.kind === "list" ? now.values : [];
  const hidden = now.kind === "list" && !!now.hidden;
  // One to take off that isn't on the part that can be read may be on the private part: it can't
  // be told from not being on the list, so it isn't said to be either.
  const unseen = hidden ? toRemove.filter((x) => !before.includes(x)) : [];
  if (unseen.length)
    return {
      change: null,
      output: {
        status: "problems",
        message: `Nothing was changed: ${JSON.stringify(unseen)} isn't on the public part of the list. ${PRIVATE_PART} Say so: don't say they aren't on it.`,
      },
    };
  const after = applyDelta(before, { add: toAdd, remove: toRemove });
  if (growsPast(setting, before, after))
    return {
      change: null,
      output: {
        status: "problems",
        message: `Nothing was changed: that would make ${after.length}, and it holds at most ${setting.most}. It holds ${JSON.stringify(before)}.`,
      },
    };
  if (after.length === before.length && after.every((x, i) => x === before[i]))
    return { change: null, output: { status: "unchanged", message: "The list is that way already.", holds: before } };
  return told({
    id,
    setting: setting.key,
    type: "list",
    add: toAdd.filter((x) => !before.includes(x)),
    remove: toRemove.filter((x) => before.includes(x)),
    before,
    after,
  });
}

/** The feed as the model reads it: who, when and what, each post's text cut short where it is long. */
function feedOutput(read: FeedRead) {
  if (!read.follows)
    return { status: "no-follows", message: "They follow no one yet, so their feed has nothing in it." };
  if (!read.notes.length)
    return {
      status: "empty",
      message: "Nobody they follow has posted in the last two days, as far as their relays say.",
    };
  return {
    status: "read",
    shown: "The person sees these posts as cards beside your reply.",
    posts: read.notes.map(({ event, author }) => ({
      author,
      posted: new Date(event.created_at * 1000).toISOString(),
      text: event.content.length > FEED_TEXT ? `${event.content.slice(0, FEED_TEXT)}…` : event.content,
    })),
  };
}

/** Of an earlier feed read, what the model keeps: who posted, when, and the start of each post. */
const FEED_TEXT_KEPT = 80;

/**
 * The conversation with each feed read before this turn cut down to who posted, when, and how each
 * post starts. A read is told whole to the turn that made it, and every later call would otherwise
 * carry it again (twenty posts of 600 characters a read), paid for on the reader's plan.
 */
export function withFeedsShort(history: AgentMessage[]): AgentMessage[] {
  return history.map((m) => {
    if (m.role !== "tool" || m.name !== READ_FEED) return m;
    const output = m.output as { status?: unknown; posts?: unknown; earlier?: unknown } | null;
    if (!Array.isArray(output?.posts) || output.earlier) return m;
    return {
      ...m,
      output: {
        status: output.status,
        earlier: "Read earlier, and shown to the person then. Read the feed again for what it says now.",
        posts: (output.posts as { author?: unknown; posted?: unknown; text?: unknown }[]).map((p) => ({
          author: p.author,
          posted: p.posted,
          starts:
            typeof p.text === "string" && p.text.length > FEED_TEXT_KEPT
              ? `${p.text.slice(0, FEED_TEXT_KEPT)}…`
              : p.text,
        })),
      },
    };
  });
}

/** The ids of the posts drafted earlier in the conversation, as the model was told them. */
function postsDrafted(history: AgentMessage[]): Set<string> {
  return new Set(
    history.flatMap((m) => {
      const output = m.role === "tool" && m.name === DRAFT_POST ? (m.output as { id?: unknown } | null) : null;
      return typeof output?.id === "string" ? [output.id] : [];
    }),
  );
}

/**
 * What the model is told: the rules, then the house dictionary's lists by the name each is said by
 * and what it holds, and which is on screen. What a list records isn't here: that is read from the
 * list's own definition when the model opens it (`open_list`), one list at a time, so what a turn
 * costs doesn't grow with the dictionary.
 */
export function addSystemPrompt(
  lists: { name: string; brief: ListBrief }[],
  here: string | null = null,
  also: {
    posting?: boolean;
    feed?: boolean;
    pages?: boolean;
    settings?: boolean;
    search?: boolean;
    relaysFor?: string;
  } = {},
): string {
  const index = Object.fromEntries(
    lists.map(({ name, brief }) => [
      name,
      { holds: brief.plural, ...(brief.description && { about: brief.description }) },
    ]),
  );
  const open = here ? lists.find((l) => l.brief.list === here) : null;
  // With no list to add to, the list rules would only promise what can't be done.
  const listing = lists.length
    ? [ITEM_RULES, `The house dictionary's lists you can add to, by name:\n${JSON.stringify(index, null, 2)}`]
    : [
        "You help someone on Brainstorm. There are no lists to add to just now: say so if they ask to add something to one.",
      ];
  return [
    ...listing,
    ...(also.posting ? [POST_RULES] : []),
    ...(also.feed ? [FEED_RULES] : []),
    ...(also.pages ? [PAGE_RULES] : []),
    ...(also.settings ? [SETTING_RULES] : []),
    ...(also.search ? [SEARCH_RULES] : []),
    ...(also.relaysFor ? [relayRules(also.relaysFor)] : []),
    GENERAL_RULES,
    ...(open && lists.length > 1
      ? [
          `The person has "${open.name}" open on their screen. A thing they name without saying where it goes is likelier meant for that list; one that plainly belongs on another goes there.`,
        ]
      : []),
  ].join("\n\n");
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
  turn: Pick<AddDeps<T>, "tail" | "doing">,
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
          message: `More than one thing matches. The choices are shown to the person as buttons to tap, so reply with one short question asking which they mean. When they say which, call draft_item again with its ${brief.sameBy}.`,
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

/** How a turn ended, said plainly: what the person reads when the model ends one without a word. */
function inPlainWords<T extends { tags: string[][] }>(
  outcomes: AddOutcome<T>[],
  lists: Named<T>[],
  {
    posts = [],
    feed = null,
    page = null,
    changes = [],
    shown = [],
  }: {
    posts?: PostDraft[];
    feed?: FeedRead | null;
    page?: { name: string } | null;
    changes?: SettingChange[];
    shown?: SearchShown[];
  } = {},
): string {
  if (!outcomes.length && !posts.length && !feed && !changes.length && shown.length) {
    const searched = shown.filter((s) => s.kind === "search");
    if (searched.length && searched.every((s) => !s.read.found.length)) return "Nothing matched that search.";
    if (shown.some((s) => s.kind === "chart")) return "Here's the chart of what the search found.";
    return "Here's what the search found.";
  }
  if (!outcomes.length && !posts.length && !feed && changes.length) {
    const waiting = changes.filter((c) => waitsForConfirm(settingOf(c.setting)!));
    return waiting.length
      ? "That change is yours to confirm on its card."
      : "Done. You can undo it beside this message.";
  }
  if (!outcomes.length && !posts.length && !feed && page) return `Here's ${page.name}.`;
  if (!outcomes.length && posts.length)
    return posts.length > 1
      ? `I've drafted ${posts.length} posts. They're yours to read over and publish.`
      : "I've drafted a post. It's yours to read over and publish.";
  if (!outcomes.length && feed)
    return !feed.follows
      ? "You don't follow anyone yet, so your feed is empty."
      : feed.notes.length
        ? "Here's the latest from the people you follow."
        : "Nobody you follow has posted in the last two days.";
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
  if (outcome.kind === "listed") {
    const list = lists.find((l) => l.brief.list === outcome.list)?.list ?? {};
    return `That's already on the list. You can ${backingOf(list)} from its card.`;
  }
  if (outcome.kind === "not-found") return outcome.why;
  if (outcome.kind === "which") return "There's more than one it could be. Which did you mean?";
  return `I've drafted ${outcome.draft.resolved?.title?.trim() || "it"}. It's yours to look over.`;
}

export async function addTurn<T extends { tags: string[][] }>(
  history: AgentMessage[],
  said: string,
  deps: AddDeps<T>,
): Promise<AddTurn<T>> {
  const messages: AgentMessage[] = [
    ...withFeedsShort(history).map((m) =>
      m.role === "tool" && RELAY_TOOLS.includes(m.name)
        ? { ...m, output: relayOutputShort(m.name, m.output) }
        : m.role === "tool" && m.name === SEARCH_RELAY
          ? { ...m, output: searchOutputShort(m.output) }
          : m,
    ),
    { role: "user", text: said },
  ];
  // Nothing is published inside a turn, so a list is the same list for every thing the turn drafts.
  const lists = named(deps.lists).map((one) => {
    let read: Promise<T[]> | null = null;
    return { ...one, list: { ...one.list, items: () => (read ??= one.list.items()) } };
  });
  const posting = !!deps.posting;
  const reading = deps.feed;
  const readSetting = deps.settings;
  const bench = deps.relays;
  const search = deps.search;
  if (!lists.length && !posting && !reading && !deps.pages && !readSetting && !bench && !search) {
    return {
      messages,
      reply: "This list's community list couldn't be found, so there's nowhere to add to.",
      outcomes: [],
      posts: [],
      feed: null,
      page: null,
      changes: [],
      searches: [],
      shown: [],
    };
  }
  const pages = !!deps.pages;
  const system = addSystemPrompt(lists, deps.here, {
    posting,
    feed: !!reading,
    pages,
    settings: !!readSetting,
    search: !!search,
    relaysFor: bench?.me,
  });
  const names = lists.map((l) => l.name);
  const tools = [
    ...(lists.length ? [openListTool(names), draftItemTool(names)] : []),
    ...(posting ? [draftPostTool()] : []),
    ...(reading ? [readFeedTool()] : []),
    ...(pages ? [openPageTool()] : []),
    ...(readSetting ? [readSettingTool(), changeSettingTool()] : []),
    ...(search ? [searchRelayTool(), chartSearchTool(), featureResultsTool()] : []),
    ...(bench ? relayTools() : []),
  ];
  const offered = tools.map((t) => t.name);
  // The posts drafted this turn, by key; a draft put right takes the place of the one it replaces.
  const posts: PostDraft[] = [];
  const draftedBefore = postsDrafted(history);
  let feed: FeedRead | null = null;
  let page: { path: string; name: string } | null = null;
  const changes: SettingChange[] = [];
  const searches: SearchRead[] = [];
  const showing: SearchShown[] = [];
  /** A search by its id: one of this turn's, or one an earlier turn ran, while it is in hand. */
  const searchOf = (id: unknown) => {
    const key = typeof id === "string" ? id.trim() : "";
    return searches.find((s) => s.id === key) ?? (key ? search?.recall?.(key) : undefined);
  };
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
    history.flatMap((m) => {
      const output = m.role === "tool" ? (m.output as { records?: unknown } | null) : null;
      return output?.records ? [JSON.stringify(output.records)] : [];
    }),
  );
  const shown = new Set(lists.filter((l) => read.has(JSON.stringify(l.brief))).map((l) => l.name));
  let outcomes: AddOutcome<T>[] = [];
  // A turn that ended on a list unread says nothing more: whatever its other lists were still
  // looking up comes back to a turn the person has already been told failed.
  let ended = false;
  const doing: AddDeps<T>["doing"] = (step) => {
    if (!ended) deps.doing?.(step);
  };
  // One outcome per thing: the same thing asked for again in the turn (a draft put right) takes its place.
  const settle = (
    outcomes: AddOutcome<T>[],
    outcome: AddOutcome<T>,
    { brief: { sameBy }, list }: Named<T>,
    /** What stood before this reply of the model's: only a draft from then can be one this puts right. */
    earlier: ReadonlySet<AddOutcome<T>>,
  ) => {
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
  };

  /** What a search_relay, chart_search or feature_results call comes to, as the model is told it. */
  const searchCall = async (call: ToolCall): Promise<unknown> => {
    if (call.name === SEARCH_RELAY) {
      const ask = searchAskOf(call.input);
      if ("problem" in ask) return { status: "error", message: `Nothing was searched: ${ask.problem}` };
      doing({ at: "search", query: ask.query });
      try {
        const { found, more } = await search!.run(ask);
        const read: SearchRead = {
          id: `search-${deps.tail()}`,
          ask,
          found: found.slice(0, ask.limit),
          more: more || found.length > ask.limit,
          href: searchHref(ask.query, ask.tab),
        };
        searches.push(read);
        showing.push({ kind: "search", read });
        return searchOutput(read);
      } catch (e) {
        return {
          status: "error",
          message: `The search couldn't be run just now (${e instanceof Error ? e.message : String(e)}). Say so, and that it can be asked for again.`,
        };
      }
    }
    const input = call.input as { search?: unknown } | null;
    const read = searchOf(input?.search);
    if (!read)
      return {
        status: "error",
        message:
          "There is no such search in hand: give the id search_relay reported, or search again (an earlier conversation's searches aren't kept).",
      };
    if (call.name === CHART_SEARCH) {
      const { chart, output } = chartOf(read, call.input);
      if (chart) showing.push({ kind: "chart", chart });
      return output;
    }
    if (call.name === FEATURE_RESULTS) {
      const { feature, output } = featureOf(read, call.input);
      if (feature) showing.push({ kind: "feature", feature });
      return output;
    }
    return { status: "error", message: `There is no ${call.name}.` };
  };

  let relayWork = false;
  // Only a turn that has started on relays gets the steps a check of them takes.
  const steps = () => MAX_STEPS + lists.length + (relayWork ? RELAY_STEPS : 0);
  for (let step = 0; step < steps(); step++) {
    doing({ at: "model" });
    // A check of relays can run long: its last step is the model's to report on, not a stop mid-way.
    const last = relayWork && step === steps() - 1;
    const reply = await deps.model({ system: last ? `${system}\n\n${LAST_STEP}` : system, messages, tools });
    if (last && reply.toolCalls.length) {
      const ending = reply.text?.trim() || RELAYS_STOPPED;
      messages.push({ role: "assistant", text: ending, toolCalls: [] });
      return { messages, reply: ending, outcomes, posts, feed, page, changes, searches, shown: showing };
    }
    if (!reply.toolCalls.length) {
      // What the person is shown is what the conversation holds: a model that ends without a word
      // would otherwise leave an empty message behind, which a provider refuses on every turn after.
      const ending =
        reply.text?.trim() || inPlainWords(outcomes, lists, { posts, feed, page, changes, shown: showing });
      messages.push({ role: "assistant", text: ending, toolCalls: [] });
      return { messages, reply: ending, outcomes, posts, feed, page, changes, searches, shown: showing };
    }
    messages.push({ role: "assistant", text: reply.text, toolCalls: reply.toolCalls });

    // Each list's service is asked for one thing at a time, and the lists at the same time: a slow
    // map doesn't hold up GitHub. However they come back, they are kept in the order asked.
    const before = outcomes;
    const earlier = new Set(before);
    // What the model had been shown when it wrote this reply: a draft sent beside the opening of
    // its list was written without the definition, as one sent before it.
    const shownBefore = new Set(shown);
    const reads = (list: Named<T>) => {
      shown.add(list.name);
      doing({ at: "dictionary", list: list.brief.list });
    };
    const calls = reply.toolCalls.map((call) => ({ call, list: listOf(call.input) }));
    const results: (Awaited<ReturnType<typeof draft<T>>> | undefined)[] = calls.map(() => undefined);
    const soFar = () => {
      const now = [...before];
      results.forEach((result, i) => {
        const list = calls[i].list;
        if (list && result?.outcome) settle(now, result.outcome, list, earlier);
      });
      return now;
    };
    const queues = new Map<string, Promise<void>>();
    calls.forEach(({ call, list }, i) => {
      if (!offered.includes(call.name)) {
        results[i] = {
          output: { status: "error", message: `There is no ${call.name}. You can ${offered.join(", ")}.` },
          outcome: null,
        };
      } else if (call.name === DRAFT_POST) {
        const input = call.input as { text?: unknown; replaces?: unknown } | null;
        const text = typeof input?.text === "string" ? input.text.trim() : "";
        const replaces = typeof input?.replaces === "string" ? input.replaces.trim() : "";
        if (!text) {
          results[i] = {
            output: { status: "problems", message: "Nothing was drafted: give the post's whole text as text." },
            outcome: null,
          };
        } else {
          // One put right keeps its key, so its card is the one that changes; any other is a new draft.
          const known = replaces && (draftedBefore.has(replaces) || posts.some((p) => p.key === replaces));
          const key = known ? replaces : `post-${deps.tail()}`;
          const at = posts.findIndex((p) => p.key === key);
          if (at >= 0) posts.splice(at, 1);
          posts.push({ key, text });
          results[i] = { output: { status: "drafted", id: key, published: false }, outcome: null };
        }
      } else if (call.name === OPEN_PAGE) {
        const input = call.input as { page?: unknown; about?: unknown; tab?: unknown } | null;
        const found = pageFor(
          typeof input?.page === "string" ? input.page.trim() : "",
          typeof input?.about === "string" ? input.about : undefined,
          typeof input?.tab === "string" ? input.tab.trim() : undefined,
        );
        if ("problem" in found) {
          results[i] = { output: { status: "error", message: `${found.problem} Nothing was opened.` }, outcome: null };
        } else {
          page = found;
          results[i] = {
            output: { status: "opened", page: found.name, message: "It opens beside the chat as your reply is shown." },
            outcome: null,
          };
        }
      } else if (call.name === READ_SETTING || call.name === CHANGE_SETTING) {
        // One at a time: a change is weighed against the setting as it stands, a change before it in the turn counted.
        queues.set(
          SETTINGS_QUEUE,
          (queues.get(SETTINGS_QUEUE) ?? Promise.resolve()).then(async () => {
            if (ended) return;
            doing({ at: "settings" });
            const key = (call.input as { setting?: unknown } | null)?.setting;
            try {
              if (call.name === READ_SETTING) {
                const setting = typeof key === "string" ? settingOf(key.trim()) : undefined;
                results[i] = {
                  output: setting
                    ? settingOutput(setting.key, await readSetting!(setting.key))
                    : {
                        status: "error",
                        message: `There is no such setting. They are: ${ASSISTANT_SETTINGS.map((s) => s.key).join(", ")}.`,
                      },
                  outcome: null,
                };
                return;
              }
              const made = await settingChange(call.input, readSetting!, `setting-${deps.tail()}`);
              if (made.change) {
                const at = changes.findIndex((c) => c.setting === made.change!.setting);
                if (at >= 0) changes.splice(at, 1);
                changes.push(made.change);
              }
              results[i] = { output: made.output, outcome: null };
            } catch (e) {
              results[i] = {
                output: {
                  status: "error",
                  message: `That setting couldn't be read just now (${e instanceof Error ? e.message : String(e)}). Nothing was changed: say so, and that it can be asked for again.`,
                },
                outcome: null,
              };
            }
          }),
        );
      } else if (SEARCH_TOOLS.includes(call.name)) {
        // In the order asked: a chart of a search asked beside it finds it run.
        queues.set(
          SEARCH_QUEUE,
          (queues.get(SEARCH_QUEUE) ?? Promise.resolve()).then(async () => {
            if (ended) return;
            results[i] = { output: await searchCall(call), outcome: null };
          }),
        );
      } else if (RELAY_TOOLS.includes(call.name)) {
        relayWork = true;
        // In the order asked: a case that reads what the call before it sent finds it sent.
        queues.set(
          RELAY_QUEUE,
          (queues.get(RELAY_QUEUE) ?? Promise.resolve()).then(async () => {
            if (ended) return;
            const nip = (call.input as { nip?: unknown } | null)?.nip;
            doing(call.name === READ_NIP ? { at: "nip", nip: String(nip ?? "") } : { at: "relays" });
            results[i] = { output: await runRelayTool(call.name, call.input, bench!), outcome: null };
          }),
        );
      } else if (call.name === READ_FEED) {
        const asked = (call.input as { limit?: unknown } | null)?.limit;
        const limit =
          typeof asked === "number" && Number.isFinite(asked)
            ? Math.min(FEED_MOST, Math.max(1, Math.round(asked)))
            : FEED_DEFAULT;
        // Under a key no list's name can be: a list's queue is its name.
        queues.set(
          FEED_QUEUE,
          (queues.get(FEED_QUEUE) ?? Promise.resolve()).then(async () => {
            if (ended) return;
            doing({ at: "feed" });
            try {
              feed = await reading!({ limit });
              results[i] = { output: feedOutput(feed), outcome: null };
            } catch (e) {
              results[i] = {
                output: {
                  status: "error",
                  message: `The feed couldn't be read just now (${e instanceof Error ? e.message : String(e)}). Say so, and that it can be asked for again.`,
                },
                outcome: null,
              };
            }
          }),
        );
      } else if (!list) {
        results[i] = {
          output: {
            status: "error",
            message: `Say which list, as "list": one of ${lists.map((l) => `"${l.name}"`).join(", ")}.`,
          },
          outcome: null,
        };
      } else if (call.name === OPEN_LIST) {
        // What the list records, from its own definition as the reader has it.
        reads(list);
        results[i] = { output: { status: "opened", name: list.name, records: list.brief }, outcome: null };
      } else if (!shownBefore.has(list.name)) {
        reads(list);
        results[i] = {
          output: {
            status: "not-opened",
            name: list.name,
            message:
              "Nothing was drafted: this list hadn't been opened. This is what an item of it records. Draft again from these fields as they are named.",
            records: list.brief,
          },
          outcome: null,
        };
      } else {
        queues.set(
          list.name,
          (queues.get(list.name) ?? Promise.resolve()).then(async () => {
            // A lookup that breaks is the model's to hear of, for this one thing: the others of the
            // turn, this list's next among them, go on. The list itself unread ends the turn.
            if (ended) return;
            results[i] = await draft(list, call.input, { tail: deps.tail, doing }).catch((e: unknown) => {
              if (e instanceof ListUnread) {
                ended = true;
                throw e.why;
              }
              return {
                output: {
                  status: "error",
                  message: `This couldn't be looked up just now (${e instanceof Error ? e.message : String(e)}). Nothing was drafted for it: say so, and that it can be asked for again.`,
                },
                outcome: null,
              };
            });
            if (!ended && results[i]?.outcome) deps.came?.(soFar());
          }),
        );
      }
    });
    await Promise.all(queues.values());
    outcomes = soFar();
    calls.forEach(({ call }, i) =>
      messages.push({ role: "tool", callId: call.id, name: call.name, output: results[i]!.output }),
    );
  }
  // Stopped, not finished: what the person is told is kept in the conversation here too.
  const ending = inPlainWords(outcomes, lists, { posts, feed, page, changes, shown: showing });
  messages.push({ role: "assistant", text: ending, toolCalls: [] });
  return { messages, reply: ending, outcomes, posts, feed, page, changes, searches, shown: showing };
}
