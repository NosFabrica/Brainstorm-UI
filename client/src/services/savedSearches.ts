/**
 * The searches on a person's dashboard (lib/savedSearches): one list for all their devices, locked to
 * their own key and changed only where it was read (services/lockedList).
 *
 * This device keeps a copy of its own, so the dashboard shows them at once and no signer is asked for
 * it. An extension or a phone is asked when the person saves one or takes one off, or presses to open
 * what another device put there (`searchesLocked`). When each was last looked at stays on the device.
 */
import type { NostrEvent } from "nostr-tools";
import { activeAccount, canSignUnasked, signAs } from "@/accounts/signing";
import type { BrainstormAccount } from "@/accounts/metadata";
import { accountKey } from "@/lib/accountStorage";
import { createdAtPast } from "@/lib/replaceableDraft";
import {
  keyOf,
  listIn,
  listOut,
  sameSearch,
  SEARCHES_D,
  SEARCHES_KIND,
  withoutSearch,
  withSearch,
  type SavedSearch,
  type SearchWords,
} from "@/lib/savedSearches";
import {
  lockAs,
  newestOwn,
  sendList,
  Stopped,
  turns,
  unlockWith,
  whyNot,
  type KeepOutcome,
} from "@/services/lockedList";

const LIST = { kind: SEARCHES_KIND, d: SEARCHES_D };

export interface DashboardSearch extends SavedSearch {
  /** When its card was last looked at on this device, in seconds. */
  looked: number;
}

/** This device's copy: of which event, what was on it, and when each was looked at, by `keyOf`. */
interface Row {
  event: string | null;
  searches: SavedSearch[];
  looked: Record<string, number>;
}
const EMPTY: Row = { event: null, searches: [], looked: {} };
const now = () => Math.floor(Date.now() / 1000);

const rows = new Map<string, Row>();
const shown = new Map<string, DashboardSearch[]>();
/** The event each was read from this visit: what an edit is made to is never older. */
const events = new Map<string, NostrEvent>();
/** Whose list changed elsewhere and waits to be opened. */
const locked = new Set<string>();
/** What was pressed and isn't on the list yet: shown as done. */
const pending = new Map<string, boolean>();
const pendingKey = (me: string, search: SearchWords) => `${me}|${keyOf(search)}`;

const watchers = new Set<() => void>();
let version = 0;
const changed = () => {
  version++;
  watchers.forEach((w) => w());
};
export const watchSearches = (watcher: () => void): (() => void) => {
  watchers.add(watcher);
  return () => void watchers.delete(watcher);
};
export const searchesVersion = () => version;

function rowOf(me: string): Row {
  const had = rows.get(me);
  if (had) return had;
  let row = EMPTY;
  try {
    const raw = localStorage.getItem(accountKey("brainstorm_saved_searches", me));
    const read = raw ? (JSON.parse(raw) as Partial<Row>) : null;
    const searches = read && listIn(raw!);
    if (searches) row = { event: read.event ?? null, searches, looked: read.looked ?? {} };
  } catch {
    // Read as none.
  }
  rows.set(me, row);
  return row;
}

function keep(me: string, row: Row): void {
  rows.set(me, row);
  shown.delete(me);
  try {
    localStorage.setItem(accountKey("brainstorm_saved_searches", me), JSON.stringify(row));
  } catch {
    // No room: known for this visit.
  }
  changed();
}

/** The list as it now stands. One this device hasn't met counts what is new from now, not from years back. */
function hold(me: string, event: NostrEvent | null, searches: SavedSearch[]): void {
  const { looked } = rowOf(me);
  if (event) events.set(me, event);
  locked.delete(me);
  keep(me, {
    event: event?.id ?? null,
    searches,
    looked: Object.fromEntries(searches.map((s) => [keyOf(s), looked[keyOf(s)] ?? now()])),
  });
}

/** Those on their dashboard, the last saved first. The same list until it changes. */
export function savedSearches(me: string): DashboardSearch[] {
  const had = shown.get(me);
  if (had) return had;
  const { searches, looked } = rowOf(me);
  const all = searches.map((s) => ({ ...s, looked: looked[keyOf(s)] ?? s.at }));
  shown.set(me, all);
  return all;
}

export const isSearchSaved = (me: string, search: SearchWords): boolean =>
  pending.get(pendingKey(me, search)) ?? rowOf(me).searches.some((s) => sameSearch(s, search));

export const searchesLocked = (me: string): boolean => locked.has(me);

/** Its card was looked at. Never moves back. */
export function markLooked(me: string, search: SearchWords, at: number): void {
  const row = rowOf(me);
  const key = keyOf(search);
  if (!row.searches.some((s) => sameSearch(s, search)) || (row.looked[key] ?? 0) >= at) return;
  keep(me, { ...row, looked: { ...row.looked, [key]: at } });
}

async function open(account: BrainstormAccount, event: NostrEvent | null): Promise<SavedSearch[]> {
  if (!event?.content) return [];
  const row = rowOf(account.pubkey);
  if (row.event === event.id) return row.searches;
  return unlockWith(account, event.content, listIn);
}

const newest = (me: string) => newestOwn(me, LIST, events.get(me));
const inTurn = turns();

/** Saves a search, or takes it off. Shown at once, and undone where it fails. */
export async function setSearchSaved(search: SearchWords, on: boolean): Promise<KeepOutcome> {
  const account = activeAccount();
  if (!account) return { success: false, why: "signer" };
  const me = account.pubkey;
  const key = pendingKey(me, search);
  pending.set(key, on);
  changed();
  try {
    return await inTurn(async () => {
      const { event: base, sure } = await newest(me);
      if (!sure) throw new Stopped("unread");
      const had = await open(account, base);
      if (had.some((s) => sameSearch(s, search)) === on) {
        hold(me, base, had);
        return { success: true };
      }
      const next = on ? withSearch(had, { ...search, at: now() }) : withoutSearch(had, search);
      if (!next) throw new Stopped("full");
      const signed = (await signAs(account, {
        kind: SEARCHES_KIND,
        tags: base?.tags ?? [["d", SEARCHES_D]],
        content: await lockAs(account, listOut(next), base?.content ?? ""),
        created_at: createdAtPast(base),
      })) as NostrEvent;
      await sendList(signed);
      hold(me, signed, next);
      return { success: true };
    });
  } catch (error) {
    return whyNot(error, account);
  } finally {
    pending.delete(key);
    changed();
  }
}

const looks = new Map<string, Promise<void>>();
/** What another device changed, once a visit. No signer is asked: where one would be, there is something to open. */
export function lookAtSearches(me: string): Promise<void> {
  const already = looks.get(me);
  if (already) return already;
  const look = inTurn(async () => {
    const { event } = await newest(me);
    const account = activeAccount();
    if (!event || account?.pubkey !== me || rowOf(me).event === event.id) return;
    if (await canSignUnasked(account)) return hold(me, event, await open(account, event));
    locked.add(me);
    changed();
  }).catch(() => {});
  looks.set(me, look);
  return look;
}

/** Opens what another device put there. The person asked for it: their signer may ask them too. */
export async function openSearches(me: string): Promise<KeepOutcome> {
  const account = activeAccount();
  if (account?.pubkey !== me) return { success: false, why: "signer" };
  try {
    return await inTurn(async () => {
      const { event, sure } = await newest(me);
      if (!event && !sure) throw new Stopped("unread");
      hold(me, event, await open(account, event));
      return { success: true };
    });
  } catch (error) {
    return whyNot(error, account);
  }
}

/** Test seam: a page loaded anew. */
export function __forgetSearches(): void {
  rows.clear();
  shown.clear();
  events.clear();
  locked.clear();
  pending.clear();
  looks.clear();
}
