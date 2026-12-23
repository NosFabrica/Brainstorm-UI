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
import { activeAccount, canSignUnasked, hasExternalSigner, signAs, signerFailure } from "@/accounts/signing";
import { identityHas } from "@/accounts/display";
import type { BrainstormAccount } from "@/accounts/metadata";
import { accountKey } from "@/lib/accountStorage";
import { eventStore } from "@/lib/eventStore";
import type { MinimalEvent } from "@/lib/noteRefs";
import { createdAtPast, newestVersion } from "@/lib/replaceableDraft";
import { requestNewestWithReach } from "@/lib/relayRequest";
import { outboxRelays, relayHintFor, relayListFromDb } from "@/lib/relayRouting";
import { PROFILE_RELAYS } from "@/lib/relays";
import {
  holds,
  isOldLock,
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
import { searchOnce } from "@/lib/searchOnce";
import { publishToRelays } from "@/services/nostr";

export type NotSaved =
  /** Too few relays answered to know what is on it. */
  | "unread"
  /** Its locked part didn't open, or holds no list. */
  | "sealed"
  /** No relay took it. */
  | "unsent"
  /** More than one list can hold. */
  | "full"
  /** They said no to their signer, or closed the unlock. */
  | "declined"
  /** The signer didn't answer, or answered as someone else. */
  | "signer";
type Failed = { success: false; why: NotSaved };
export type SaveOutcome = { success: true } | Failed;

const READ_MS = 6000;
const INDEX_MS = 3000;
/** The most NIP-44 locks at once, in bytes. */
const MOST_BYTES = 65_535;
const ENOUGH = { need: 2, timeoutMs: 8000 };

class Stopped extends Error {
  constructor(readonly why: NotSaved) {
    super(why);
  }
}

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

/** The newest copy anywhere, and whether enough answered to say it is that, or that there is none. */
async function newest(me: string): Promise<{ event: NostrEvent | null; sure: boolean }> {
  const filter = { kinds: [SAVES_KIND], authors: [me], limit: 5 };
  const relays = await outboxRelays(me, PROFILE_RELAYS);
  const [own, index] = await Promise.all([
    requestNewestWithReach(relays, filter, READ_MS, { enough: Math.floor(relays.length / 2) + 1 }),
    searchOnce({ ...filter, search: "include:spam" }, { timeoutMs: INDEX_MS }),
  ]);
  const event = newestVersion(
    [own.newest, ...index.events, lists.get(me)?.event, eventStore.getReplaceable(SAVES_KIND, me) as NostrEvent],
    SAVES_KIND,
    me,
  );
  const most = own.reach.answered.length * 2 > own.reach.asked.length;
  // None on the relays we asked is none at all only where those are known to be theirs, or the index has none either.
  const ours = !!event || !!relayListFromDb(me) || index.answered || identityHas(me, "createdInApp");
  return { event, sure: most && ours };
}

async function open(account: BrainstormAccount, event: NostrEvent | null): Promise<Tags> {
  if (!event?.content) return [];
  const held = lists.get(account.pubkey);
  if (held?.locked && held.event?.id === event.id) return held.locked;
  const cipher = isOldLock(event.content) ? account.nip04 : account.nip44;
  if (!cipher) throw new Stopped("sealed");
  const tags = tagsIn(await cipher.decrypt(account.pubkey, event.content));
  if (!tags) throw new Stopped("sealed");
  return tags;
}

async function lock(account: BrainstormAccount, locked: Tags, was: string): Promise<string> {
  if (!locked.length) return "";
  const plain = JSON.stringify(locked);
  if (new TextEncoder().encode(plain).length > MOST_BYTES) throw new Stopped("full");
  // As it was locked before: the app that wrote it may open no other.
  const cipher = isOldLock(was) ? account.nip04 : account.nip44;
  const content = await cipher?.encrypt(account.pubkey, plain);
  if (!content) throw new Stopped("sealed");
  return content;
}

function whyNot(error: unknown, account: BrainstormAccount): Failed {
  if (error instanceof Stopped) return { success: false, why: error.why };
  const failure = signerFailure(error, { heldHere: !hasExternalSigner(account) });
  const why =
    failure === "cancelled" || failure === "refused"
      ? "declined"
      : failure === "broken" || failure === "failed"
        ? "sealed"
        : "signer";
  return { success: false, why };
}

/** Edits and openings, one at a time: each starts from the list the one before it left. */
let queue: Promise<unknown> = Promise.resolve();
function inTurn<T>(task: () => Promise<T>): Promise<T> {
  const run = queue.then(task);
  queue = run.catch(() => {});
  return run;
}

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
        content: await lock(account, next, base?.content ?? ""),
        created_at: createdAtPast(base),
      })) as NostrEvent;
      if (!(await publishToRelays(signed, [], ENOUGH)).success) throw new Stopped("unsent");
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
