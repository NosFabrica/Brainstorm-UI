/**
 * A conversation with the Brainstorm Assistant, kept in this browser so a
 * reload doesn't lose it: what was said, what the model was told, the drafts
 * that wait, and what was published. One per Account, whatever lists it
 * added to (lib/accountStorage: it goes when the Account signs out), and
 * nowhere but here: nothing of it is sent to a server. The model's key is no
 * part of it.
 */
import type { NostrEvent } from "nostr-tools";
import type { AgentMessage } from "@/lib/addAgent";
import { accountKey } from "@/lib/accountStorage";
import type { ItemValues } from "@/lib/listItem";
import type { DictionaryItem } from "@/services/dictionary";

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
    };

/** A draft as it is held: what it says, and what its address was made with. The item is written from these. */
export interface HeldDraft {
  /** Which thing it is, for telling drafts apart. */
  key: string;
  /** The list it is for (its coordinate). */
  list: string;
  values: ItemValues;
  tail: string;
  /** What the person should know of how it was drafted (lib/addAgent `Resolved` `note`). */
  note?: string;
}

export interface SavedConversation {
  entries: Entry[];
  /** What the model has been told and has said, to carry into the next turn. */
  messages: AgentMessage[];
  drafts: HeldDraft[];
  /** What was published, by the draft it was. */
  added: Record<string, NostrEvent>;
}

export const EMPTY: SavedConversation = { entries: [], messages: [], drafts: [], added: {} };

/** A conversation this long has outgrown what's worth keeping whole: the oldest of it is let go. */
const MAX_ENTRIES = 200;

const rowOf = (pubkey: string) => accountKey("brainstorm_assistant_chat", pubkey);

/** Whoever shows a conversation, to be told when it was written by someone else: a turn that finished off screen. */
const watching = new Map<string, Set<() => void>>();

/**
 * Hears of a conversation written from elsewhere: by a turn that finished off screen
 * (`saveConversation` with `tell`), or by the same conversation open in another tab. Returns how
 * to stop. Without the second, a tab left open keeps an older copy, and the next thing it writes
 * puts that copy over what the other tab did: a draft published there is a draft again.
 */
export function watchConversation(pubkey: string, changed: () => void): () => void {
  const row = rowOf(pubkey);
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

/** Whether anything is kept of this conversation: nothing is, once its account signed out or it was started over. */
export function hasConversation(pubkey: string): boolean {
  try {
    return localStorage.getItem(rowOf(pubkey)) !== null;
  } catch {
    return false;
  }
}

export function loadConversation(pubkey: string): SavedConversation {
  try {
    const kept = JSON.parse(localStorage.getItem(rowOf(pubkey)) ?? "null") as Partial<SavedConversation> | null;
    if (!kept || !Array.isArray(kept.entries) || !Array.isArray(kept.messages) || !Array.isArray(kept.drafts)) {
      return EMPTY;
    }
    return { entries: kept.entries, messages: kept.messages, drafts: kept.drafts, added: kept.added ?? {} };
  } catch {
    return EMPTY;
  }
}

export function saveConversation(
  pubkey: string,
  conversation: SavedConversation,
  /** Written from outside whoever shows it now: they are told, and read it again. */
  tell = false,
): void {
  try {
    if (!conversation.entries.length && !conversation.drafts.length) {
      localStorage.removeItem(rowOf(pubkey));
      return;
    }
    const long = conversation.entries.length > MAX_ENTRIES;
    localStorage.setItem(
      rowOf(pubkey),
      JSON.stringify({
        ...conversation,
        entries: conversation.entries.slice(-MAX_ENTRIES),
        // The model's own record can't be cut mid-exchange, so past the limit it starts again.
        messages: long ? [] : conversation.messages,
      }),
    );
  } catch {
    // A browser that keeps nothing, or is full: the conversation lasts as long as the page.
  }
  if (tell) watching.get(rowOf(pubkey))?.forEach((changed) => changed());
}
