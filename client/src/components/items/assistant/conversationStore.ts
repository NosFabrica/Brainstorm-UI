/**
 * The conversations an Account has with its Brainstorm Assistant, kept in this
 * browser so a reload doesn't lose one and an earlier one can be gone back to:
 * what was said, what the model was told, the drafts that wait (items and
 * posts), the feed as it was read, the settings changes asked for, and what was published. They are the Account's, whatever lists they added to
 * (lib/accountStorage: they go when the Account signs out), and nowhere but
 * here: nothing of them is sent to a server. The model's key is no part of
 * them.
 *
 * Each conversation is a row of its own, and one more row lists them: which
 * there are, what each is called, and when it was last written.
 */
import type { NostrEvent } from "nostr-tools";
import { bytesToHex, hexToBytes } from "@noble/hashes/utils.js";
import type { AgentMessage } from "@/lib/assistant";
import { settingOf, type SettingChange } from "@/lib/assistant/settings/catalog";
import { accountKey } from "@/lib/accountStorage";
import type { ItemValues } from "@/lib/listItem";
import type { DictionaryItem } from "@/services/dictionary";
import type { LabAction } from "@/services/assistant/relayLab";
import { RELAY_TOOLS, relayOutputShort } from "@/lib/assistant/relays/tools";
import { SEARCH_RELAY, searchOutputShort, type SearchChart } from "@/lib/assistant/search/search";

/** The conversation, in order: what was said, and what came of each request. */
export type Entry =
  | { kind: "you"; text: string }
  | { kind: "assistant"; text: string }
  | {
      kind: "results";
      /** The list these were for (its coordinate): a turn that added to two lists left two of these. */
      list: string;
      drafts: string[];
      listed: DictionaryItem[];
      /** More than one thing it could have been, each as it is said and as its values: one is picked by a tap. */
      choices?: { label: string; values: ItemValues }[];
    }
  /** A post drafted, by its key: shown in the last turn that drafted it. */
  | { kind: "post"; key: string }
  /**
   * The feed as a turn read it: its posts, newest first, as they were then. Only the latest reads of
   * a conversation keep their posts; an earlier one keeps which they were (`ids`).
   */
  | { kind: "feed"; notes: NostrEvent[]; ids?: string[] }
  /** A page of Brainstorm a turn took the person to (lib/assistant/pages/catalog): its path and its name. */
  | { kind: "page"; path: string; name: string }
  /** A settings change a turn asked for, by its id: its card stands where it was asked. */
  | { kind: "setting"; id: string }
  /** What a turn did on relays itself (services/assistant/relayLab), in the order done: shown, so it's seen. */
  | { kind: "relays"; actions: LabAction[] }
  /**
   * A search a turn ran on Brainstorm's relay (lib/assistant/search/search): what was asked, how many came
   * back, and the first of them. Only the latest searches of a conversation keep their results.
   */
  | {
      kind: "search";
      query: string;
      tab: string;
      href: string;
      count: number;
      more: boolean;
      events: NostrEvent[];
    }
  /** A chart a turn drew of a search's results, as it was counted then. */
  | { kind: "chart"; chart: SearchChart }
  /** Results a turn picked to show, under its heading. */
  | { kind: "featured"; title: string; query: string; href: string; events: NostrEvent[] };

/** How a settings change stands: waiting for the person, made, or not. */
export type ChangeState = "waiting" | "applied" | "declined" | "undone" | "failed";

/**
 * A settings change as it is held: how it stands, and how the model last heard it stood. One that
 * stands otherwise than the model heard is told it with the next thing said.
 */
export type HeldChange = SettingChange & { state: ChangeState; heard: ChangeState; error?: string };

/** A post as it is held, until it is published or thrown away. */
export interface HeldPost {
  key: string;
  text: string;
}

/** A draft as it is held: what it says, and what its address was made with. The item is written from these. */
export interface HeldDraft {
  /** Which thing it is, for telling drafts apart. */
  key: string;
  /** The list it is for (its coordinate). */
  list: string;
  values: ItemValues;
  tail: string;
  /** What the person should know of how it was drafted (lib/assistant `Resolved` `note`). */
  note?: string;
}

export interface SavedConversation {
  entries: Entry[];
  /** What the model has been told and has said, to carry into the next turn. */
  messages: AgentMessage[];
  drafts: HeldDraft[];
  /** The posts that wait to be published: none, where it has none (kept by a version that drafted none). */
  posts?: HeldPost[];
  /** The settings changes asked for in it: none, where it has none. */
  changes?: HeldChange[];
  /** What was published, by the draft it was: an item, or a post. */
  added: Record<string, NostrEvent>;
  /**
   * What was said that no model answered: the turn failed, and it wasn't tried again. It stands in
   * the conversation, so it is told with the next thing said (`aside`: what went to the model beside it).
   */
  unheard?: { text: string; aside?: string };
}

export const EMPTY: SavedConversation = { entries: [], messages: [], drafts: [], added: {} };

/** A conversation as it is listed among the others. */
export interface ChatSummary {
  id: string;
  /** What it is called: the first thing said in it. */
  title: string;
  /** When it was last written, in milliseconds. */
  at: number;
  /** How many drafts wait in it, items and posts. */
  drafts: number;
}

/** A conversation this long has outgrown what's worth keeping whole: the oldest of it is let go. */
const MAX_ENTRIES = 200;
/** This many conversations are kept. Past it the oldest goes, unless a draft waits in it. */
const MAX_CHATS = 30;
const TITLE_LENGTH = 60;

/** The one conversation an older version kept for the Account: brought along as the first of them (`listChats`). */
const oldRow = (pubkey: string) => accountKey("brainstorm_assistant_chat", pubkey);
const listRow = (pubkey: string) => `${oldRow(pubkey)}:chats`;
const rowOf = (pubkey: string, id: string) => `${oldRow(pubkey)}:chat:${id}`;

/** A conversation's test keys (services/assistant/relayLab): kept beside it, and gone with it or at sign-out. */
const keysRow = (pubkey: string, id: string) => `${oldRow(pubkey)}:testkeys:${id}`;

const TEST_KEYS = new Map<string, Map<string, Uint8Array>>();

/**
 * The throwaway keys a conversation's relay checks sign with, by name: the same keys after a
 * reload, so a later turn's `test:bob` is the key an earlier turn wrapped for. They are no
 * account's and sign nothing of the person's; kept as the conversation is, under the Account.
 */
export function testKeysFor(pubkey: string, id: string): Map<string, Uint8Array> {
  const row = keysRow(pubkey, id);
  const held = TEST_KEYS.get(row);
  if (held) return held;
  const keys = new KeptKeys(row);
  TEST_KEYS.set(row, keys);
  return keys;
}

class KeptKeys extends Map<string, Uint8Array> {
  constructor(private row: string) {
    super();
    try {
      const kept = JSON.parse(localStorage.getItem(row) ?? "{}") as Record<string, unknown>;
      for (const [name, hex] of Object.entries(kept))
        if (typeof hex === "string" && /^[0-9a-f]{64}$/.test(hex)) super.set(name, hexToBytes(hex));
    } catch {
      // None kept, or kept by something else: these start afresh.
    }
  }
  override set(name: string, key: Uint8Array): this {
    super.set(name, key);
    try {
      localStorage.setItem(
        this.row,
        JSON.stringify(Object.fromEntries([...this.entries()].map(([n, k]) => [n, bytesToHex(k)]))),
      );
    } catch {
      // A browser that keeps nothing: they last as long as the page.
    }
    return this;
  }
}

/** An id for a conversation that is about to start. */
export const newChatId = (): string => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

/** Whoever shows something kept here, to be told when it was written from elsewhere. By the row it is kept in. */
const watching = new Map<string, Set<() => void>>();
const tell = (row: string) => watching.get(row)?.forEach((changed) => changed());

/** Hears of one row written in this tab (when told) or in another. Returns how to stop. */
function watch(row: string, changed: () => void): () => void {
  const heard = watching.get(row) ?? new Set();
  watching.set(row, heard.add(changed));
  const fromAnotherTab = (e: StorageEvent) => {
    if (e.key === row || e.key === null) changed();
  };
  window.addEventListener("storage", fromAnotherTab);
  return () => {
    window.removeEventListener("storage", fromAnotherTab);
    heard.delete(changed);
    if (!heard.size) watching.delete(row);
  };
}

/**
 * Hears of a conversation written from elsewhere: by a turn that finished off screen
 * (`saveConversation` with `tell`), or by the same conversation open in another tab. Returns how
 * to stop. Without the second, a tab left open keeps an older copy, and the next thing it writes
 * puts that copy over what the other tab did: a draft published there is a draft again.
 */
export const watchConversation = (pubkey: string, id: string, changed: () => void): (() => void) =>
  watch(rowOf(pubkey, id), changed);

/**
 * The conversations a turn is working in, by the row each is kept in, and whoever shows one, to be
 * told when that changes. Kept here and not by whoever sent the turn: the assistant may be drawn
 * anew while a turn works (a Session renewed), and what is drawn then still has to show it working.
 */
const working = new Map<string, number>();
const workWatched = new Map<string, Set<() => void>>();

/**
 * Says a turn is working in a conversation, though nobody may be showing it. Until the returned is
 * called, it isn't let go as the oldest (`writeList`), so what the turn comes to has somewhere to
 * be kept, and it reads as working (`isWorking`) to whoever shows it.
 */
export function holdConversation(pubkey: string, id: string): () => void {
  const row = rowOf(pubkey, id);
  const told = () => workWatched.get(row)?.forEach((changed) => changed());
  working.set(row, (working.get(row) ?? 0) + 1);
  told();
  let done = false;
  return () => {
    if (done) return;
    done = true;
    const left = (working.get(row) ?? 1) - 1;
    if (left > 0) working.set(row, left);
    else working.delete(row);
    told();
  };
}

/** The draft whose signing is asked for in a conversation, by the row it is kept in. Here for the reason `working` is. */
const signing = new Map<string, string>();

/**
 * Says a draft's signing is asked for in a conversation. One at a time in each: null where one is
 * asked for already. Until the returned is called it reads as being signed (`signingIn`) to
 * whoever shows the conversation, so it isn't offered for signing a second time.
 */
export function holdSigning(pubkey: string, id: string, draft: string): (() => void) | null {
  const row = rowOf(pubkey, id);
  if (signing.has(row)) return null;
  const told = () => workWatched.get(row)?.forEach((changed) => changed());
  signing.set(row, draft);
  told();
  return () => {
    if (signing.get(row) !== draft) return;
    signing.delete(row);
    told();
  };
}

/** The draft whose signing is asked for in this conversation, or null. */
export const signingIn = (pubkey: string, id: string): string | null => signing.get(rowOf(pubkey, id)) ?? null;

/** Whether a turn is working in this conversation, whoever sent it. */
export const isWorking = (pubkey: string, id: string): boolean => working.has(rowOf(pubkey, id));

/** Hears of a turn, or a signing, starting or ending in a conversation. Returns how to stop. */
export function watchWorking(pubkey: string, id: string, changed: () => void): () => void {
  const row = rowOf(pubkey, id);
  const heard = workWatched.get(row) ?? new Set();
  workWatched.set(row, heard.add(changed));
  return () => {
    heard.delete(changed);
    if (!heard.size) workWatched.delete(row);
  };
}

/** Hears of the Account's conversations changing: one written, named or let go, here or in another tab. */
export const watchChats = (pubkey: string, changed: () => void): (() => void) => watch(listRow(pubkey), changed);

const parsed = (row: string): unknown => {
  try {
    return JSON.parse(localStorage.getItem(row) ?? "null");
  } catch {
    return null;
  }
};

const conversationOf = (kept: unknown): SavedConversation | null => {
  const c = kept as Partial<SavedConversation> | null;
  return c && Array.isArray(c.entries) && Array.isArray(c.messages) && Array.isArray(c.drafts)
    ? {
        entries: c.entries,
        messages: c.messages,
        drafts: c.drafts,
        ...(Array.isArray(c.posts) && {
          posts: c.posts.filter((p) => typeof p?.key === "string" && typeof p.text === "string"),
        }),
        ...(Array.isArray(c.changes) && {
          // Only a setting there still is: one a later version took out is no change to make.
          changes: c.changes.filter((h) => typeof h?.id === "string" && !!settingOf(h.setting)),
        }),
        added: c.added ?? {},
        ...(typeof c.unheard?.text === "string" && { unheard: c.unheard }),
      }
    : null;
};

const titleOf = (conversation: SavedConversation): string => {
  const first = conversation.entries.find((entry) => entry.kind === "you");
  const said = (first?.kind === "you" ? first.text : "").replace(/\s+/g, " ").trim();
  if (!said) return "New chat";
  return said.length > TITLE_LENGTH ? `${said.slice(0, TITLE_LENGTH).trimEnd()}…` : said;
};

const summaryOf = (id: string, conversation: SavedConversation): ChatSummary => ({
  id,
  title: titleOf(conversation),
  at: Date.now(),
  drafts:
    conversation.drafts.length +
    (conversation.posts?.length ?? 0) +
    (conversation.changes?.filter((c) => c.state === "waiting").length ?? 0),
});

function listed(pubkey: string): ChatSummary[] {
  const kept = parsed(listRow(pubkey));
  return Array.isArray(kept)
    ? kept.filter(
        (chat): chat is ChatSummary =>
          !!chat && typeof chat.id === "string" && typeof chat.title === "string" && typeof chat.at === "number",
      )
    : [];
}

function writeList(pubkey: string, chats: ChatSummary[], writing?: string) {
  // Past the number kept, the oldest go: never one a draft waits in, the one being written, or one
  // somebody is in (shown, or with a turn working in it).
  const inUse = (id: string) => id === writing || watching.has(rowOf(pubkey, id)) || working.has(rowOf(pubkey, id));
  const newestFirst = [...chats].sort((a, b) => b.at - a.at);
  const over = newestFirst.length - MAX_CHATS;
  const gone =
    over > 0
      ? newestFirst
          .filter((chat) => !chat.drafts && !inUse(chat.id))
          .slice(-over)
          .map((chat) => chat.id)
      : [];
  const kept = newestFirst.filter((chat) => !gone.includes(chat.id));
  try {
    gone.forEach((id) => {
      localStorage.removeItem(rowOf(pubkey, id));
      localStorage.removeItem(keysRow(pubkey, id));
    });
    if (kept.length) localStorage.setItem(listRow(pubkey), JSON.stringify(kept));
    else localStorage.removeItem(listRow(pubkey));
  } catch {
    // A browser that keeps nothing, or is full: the conversations last as long as the page.
  }
  tell(listRow(pubkey));
}

/** The Account's conversations, the last one written first. */
export function listChats(pubkey: string): ChatSummary[] {
  try {
    // What an older version kept, one conversation an Account, is brought along once.
    const old = conversationOf(parsed(oldRow(pubkey)));
    if (localStorage.getItem(oldRow(pubkey)) !== null) {
      localStorage.removeItem(oldRow(pubkey));
      if (old && (old.entries.length || old.drafts.length || old.posts?.length || old.changes?.length)) {
        const id = newChatId();
        localStorage.setItem(rowOf(pubkey, id), JSON.stringify(old));
        writeList(pubkey, [...listed(pubkey), summaryOf(id, old)]);
      }
    }
  } catch {
    // Nothing to bring along from a browser that keeps nothing.
  }
  return listed(pubkey).sort((a, b) => b.at - a.at);
}

/** Whether anything is kept of this conversation: nothing is, once its account signed out or it was let go. */
export function hasConversation(pubkey: string, id: string): boolean {
  try {
    return localStorage.getItem(rowOf(pubkey, id)) !== null;
  } catch {
    return false;
  }
}

export function loadConversation(pubkey: string, id: string): SavedConversation {
  return conversationOf(parsed(rowOf(pubkey, id))) ?? EMPTY;
}

/** Lets a conversation go, with whatever waits in it. */
export function deleteChat(pubkey: string, id: string): void {
  try {
    localStorage.removeItem(rowOf(pubkey, id));
    localStorage.removeItem(keysRow(pubkey, id));
    TEST_KEYS.delete(keysRow(pubkey, id));
  } catch {
    // Nothing was kept to let go of.
  }
  writeList(
    pubkey,
    listed(pubkey).filter((chat) => chat.id !== id),
  );
  tell(rowOf(pubkey, id));
}

/** A relay tool's answer as it is kept (lib/assistant/relays/tools `relayOutputShort`). */
const relaysShort = (m: AgentMessage): AgentMessage =>
  m.role === "tool" && RELAY_TOOLS.includes(m.name)
    ? { ...m, output: relayOutputShort(m.name, m.output) }
    : m.role === "tool" && m.name === SEARCH_RELAY
      ? { ...m, output: searchOutputShort(m.output) }
      : m;

/** This many feed reads of a conversation keep their posts. Each is up to twenty, and the browser's room is small. */
const FEEDS_KEPT = 3;
/** And this many searches keep their results, each as many as its list shows. */
const SEARCHES_KEPT = 3;
export const SEARCH_EVENTS_KEPT = 20;

const unsigned = (events: NostrEvent[]) => events.map((n) => (n.sig ? { ...n, sig: "" } : n));

/**
 * The entries as they are kept: the latest feed reads with their posts, less the signatures nothing
 * here checks again; an earlier one with only which posts it showed.
 */
function feedsKept(entries: Entry[]): Entry[] {
  let seen = 0;
  let searched = 0;
  return entries
    .slice()
    .reverse()
    .map((entry): Entry => {
      if (entry.kind === "search" && entry.events.length) {
        searched++;
        return {
          ...entry,
          events: searched > SEARCHES_KEPT ? [] : unsigned(entry.events.slice(0, SEARCH_EVENTS_KEPT)),
        };
      }
      if (entry.kind === "featured") return { ...entry, events: unsigned(entry.events) };
      if (entry.kind !== "feed" || !entry.notes.length) return entry;
      seen++;
      if (seen > FEEDS_KEPT) return { kind: "feed", notes: [], ids: entry.notes.map((n) => n.id) };
      return { kind: "feed", notes: unsigned(entry.notes) };
    })
    .reverse();
}

export function saveConversation(
  pubkey: string,
  id: string,
  conversation: SavedConversation,
  /** Written from outside whoever shows it now: they are told, and read it again. */
  elsewhere = false,
): void {
  const row = rowOf(pubkey, id);
  try {
    if (
      !conversation.entries.length &&
      !conversation.drafts.length &&
      !conversation.posts?.length &&
      !conversation.changes?.length
    ) {
      // Nothing in it is nothing to go back to.
      if (localStorage.getItem(row) !== null || listed(pubkey).some((chat) => chat.id === id)) {
        localStorage.removeItem(row);
        writeList(
          pubkey,
          listed(pubkey).filter((chat) => chat.id !== id),
        );
      }
    } else {
      const long = conversation.entries.length > MAX_ENTRIES;
      const kept: SavedConversation = {
        ...conversation,
        entries: feedsKept(conversation.entries.slice(-MAX_ENTRIES)),
        // The model's own record can't be cut mid-exchange, so past the limit it starts again. A
        // NIP's text and a relay's events are kept as the next turn would send them: without.
        messages: long ? [] : conversation.messages.map(relaysShort),
      };
      const written = JSON.stringify(kept);
      // Saved as it already was (opened, and nothing said): it isn't the last one written for that.
      if (localStorage.getItem(row) !== written) {
        localStorage.setItem(row, written);
        writeList(pubkey, [...listed(pubkey).filter((chat) => chat.id !== id), summaryOf(id, kept)], id);
      }
    }
  } catch {
    // A browser that keeps nothing, or is full: the conversation lasts as long as the page.
  }
  if (elsewhere) tell(row);
}
