/**
 * Saving things for later, on the person's own bookmarks list (lib/saves): read, changed and
 * published whole, as a replaceable list is. New ones go in its locked part, which only their key
 * opens.
 *
 * It is one list for every app they use, so an edit is made only to a list that was read: most of
 * their relays answered, and the locked part opened. Anything less and nothing is saved, and they are
 * told: publishing over a list we couldn't read would wipe it.
 *
 * Whether something is saved is known here without asking the signer: from the list once it is open,
 * else from marks this device keeps (`markOf`). An extension or a phone is asked only when the person
 * saves, or opens what they saved.
 */
import type { NostrEvent } from "nostr-tools";
import { activeAccount, canSignUnasked, signAs } from "@/accounts/signing";
import type { BrainstormAccount } from "@/accounts/metadata";
import { accountKey } from "@/lib/accountStorage";
import type { MinimalEvent } from "@/lib/noteRefs";
import { createdAtPast } from "@/lib/replaceableDraft";
import { relayHintFor } from "@/lib/relayRouting";
import {
  holds,
  markOf,
  savedOf,
  SAVES_KIND,
  tagsIn,
  targetOf,
  withSaved,
  without,
  type Saved,
  type Tags,
} from "@/lib/saves";
import {
  lockAs,
  newestOwn,
  sendList,
  Stopped,
  turns,
  unlockWith,
  whyNot,
  type Failed,
  type KeepOutcome,
  type NotKept,
} from "@/services/lockedList";

export type NotSaved = NotKept;
export type SaveOutcome = KeepOutcome;

const LIST = { kind: SAVES_KIND };

/** The list as it was last read or written here. `locked` is null until it has been opened. */
interface Held {
  event: NostrEvent | null;
  locked: Tags | null;
}
const lists = new Map<string, Held>();
/** What was pressed and isn't on the list yet, by target: shown as done. */
const pending = new Map<string, boolean>();
const pendingKey = (me: string, target: string) => `${me}|${target}`;

const watchers = new Set<() => void>();
let version = 0;
const changed = () => {
  version++;
  watchers.forEach((w) => w());
};
export const watchSaves = (watcher: () => void): (() => void) => {
  watchers.add(watcher);
  return () => void watchers.delete(watcher);
};
export const savesVersion = () => version;

/** The locked things this device knows of. */
let marks: { me: string; all: ReadonlySet<string> } | null = null;
function marksOf(me: string): ReadonlySet<string> {
  if (marks?.me === me) return marks.all;
  let all: unknown = [];
  try {
    all = JSON.parse(localStorage.getItem(accountKey("brainstorm_saved", me)) ?? "[]");
  } catch {
    // Read as none.
  }
  marks = { me, all: new Set(Array.isArray(all) ? (all as string[]) : []) };
  return marks.all;
}

function hold(me: string, held: Held): void {
  lists.set(me, held);
  if (held.locked) {
    const all = savedOf([], held.locked).map((s) => markOf(me, s.target));
    marks = { me, all: new Set(all) };
    try {
      localStorage.setItem(accountKey("brainstorm_saved", me), JSON.stringify(all));
    } catch {
      // No room: known for this visit.
    }
  }
  changed();
}

export const isSaved = (me: string, event: MinimalEvent): boolean => isSavedAt(me, targetOf(event));
export function isSavedAt(me: string, target: string): boolean {
  const soon = pending.get(pendingKey(me, target));
  if (soon !== undefined) return soon;
  const held = lists.get(me);
  if (held?.event && holds(held.event.tags, target)) return true;
  return held?.locked ? holds(held.locked, target) : marksOf(me).has(markOf(me, target));
}

/** Whether they have saved anything on this device before. */
export const hasSavedHere = (me: string): boolean => marksOf(me).size > 0;

async function open(account: BrainstormAccount, event: NostrEvent | null): Promise<Tags> {
  if (!event?.content) return [];
  const held = lists.get(account.pubkey);
  if (held?.locked && held.event?.id === event.id) return held.locked;
  return unlockWith(account, event.content, tagsIn);
}

const newest = (me: string) => newestOwn(me, LIST, lists.get(me)?.event);
const inTurn = turns();

/** Saves it, or takes it back. Shown at once, and undone where it fails. */
export async function setSaved(event: MinimalEvent, on: boolean): Promise<SaveOutcome> {
  const account = activeAccount();
  if (!account) return { success: false, why: "signer" };
  const me = account.pubkey;
  const target = targetOf(event);
  const key = pendingKey(me, target);
  pending.set(key, on);
  changed();
  try {
    return await inTurn(async () => {
      const { event: base, sure } = await newest(me);
      if (!sure) throw new Stopped("unread");
      const locked = await open(account, base);
      const tags = base?.tags ?? [];
      if ((holds(tags, target) || holds(locked, target)) === on) {
        hold(me, { event: base, locked });
        return { success: true };
      }
      const next = on ? withSaved(locked, event, relayHintFor(event.pubkey)) : without(locked, target);
      const signed = (await signAs(account, {
        kind: SAVES_KIND,
        tags: on ? tags : without(tags, target),
        content: next.length ? await lockAs(account, JSON.stringify(next), base?.content ?? "") : "",
        created_at: createdAtPast(base),
      })) as NostrEvent;
      await sendList(signed);
      hold(me, { event: signed, locked: next });
      return { success: true };
    });
  } catch (error) {
    return whyNot(error, account);
  } finally {
    pending.delete(key);
    changed();
  }
}

const looked = new Map<string, Promise<void>>();
/** What is saved, so it can be shown where they read: once a visit, and no signer is asked. */
export function lookAtSaves(me: string): Promise<void> {
  const already = looked.get(me);
  if (already) return already;
  const look = inTurn(async () => {
    const { event } = await newest(me);
    const account = activeAccount();
    if (!event || account?.pubkey !== me) return;
    const alone = await canSignUnasked(account);
    hold(me, { event, locked: alone || !event.content ? await open(account, event).catch(() => null) : null });
  }).catch(() => {});
  looked.set(me, look);
  return look;
}

/**
 * What they saved, as this visit last opened it, to show while `openSaves` reads the relays again.
 * Null where it hasn't been opened, or was opened with nothing in it: "nothing saved" is only ever
 * said after a fresh read. To show, never to edit from: an edit reads the list again (`setSaved`).
 */
export function heldSaves(me: string): Saved[] | null {
  const held = lists.get(me);
  if (!held?.locked || activeAccount()?.pubkey !== me) return null;
  const saved = savedOf(held.event?.tags ?? [], held.locked);
  return saved.length ? saved : null;
}

/** All they saved, the newest first. The person asked for it: their signer may ask them to open it. */
export async function openSaves(me: string): Promise<{ success: true; saved: Saved[] } | Failed> {
  const account = activeAccount();
  if (account?.pubkey !== me) return { success: false, why: "signer" };
  try {
    return await inTurn(async () => {
      const { event, sure } = await newest(me);
      if (!event && !sure) throw new Stopped("unread");
      const locked = await open(account, event);
      hold(me, { event, locked });
      return { success: true, saved: savedOf(event?.tags ?? [], locked) };
    });
  } catch (error) {
    return whyNot(error, account);
  }
}

/** Test seam: a page loaded anew. */
export function __forgetSaves(): void {
  lists.clear();
  pending.clear();
  looked.clear();
  marks = null;
}
