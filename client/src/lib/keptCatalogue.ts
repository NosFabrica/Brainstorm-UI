/**
 * The tag catalogue, kept on this device between visits.
 *
 * Building it walks every tagging there is, scores the people behind them and
 * names the tags: ten seconds and more, for a list that barely moves in a week.
 * Held here it shows at once, and is the answer while it is recent; the walk runs
 * behind an older one (lib/catalogueReads).
 *
 * What is kept is the answer, never the events, by the rules of lib/queryPersist:
 *
 * - **One reader's, through one view.** Whose taggings count is the observer's
 *   to say, and a reader's own always count for them, so a copy is filed under
 *   both, and under the tag relays it was read from.
 * - **Dropped with the Account.** Clearing the query cache (sign-out, a switch,
 *   another tab's) drops every copy, and a read or a write begun before that
 *   does not land after it.
 * - **As old as its walk.** Never shown past a week, nor in another shape than
 *   this code writes.
 */
import { tagRelays } from "@/config/tagging";
import { openDb, transact } from "./idb";

const DB_NAME = "brainstorm-tags";
const STORE = "catalogues";

/** Raise when what a kept row holds changes shape or meaning (TagSummary, PickerTag). */
const SHAPE = 1;
export const KEPT_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

interface KeptRow {
  id: string;
  shape: number;
  savedAt: number;
  data: unknown;
}

/** What this module needs of the device's storage. */
export interface KeptStore {
  get: (id: string) => Promise<KeptRow | undefined>;
  put: (row: KeptRow) => Promise<void>;
  clear: () => Promise<void>;
}

async function open(): Promise<IDBDatabase> {
  return openDb(DB_NAME, 1, (db) => {
    if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: "id" });
  });
}

function indexedDbStore(): KeptStore | null {
  if (typeof indexedDB === "undefined") return null;
  // Opened per call: touched once a visit, not on every read as the event cache is.
  const run = async <T>(mode: IDBTransactionMode, work: (s: IDBObjectStore, keep: (v: T) => void) => void) => {
    const db = await open();
    try {
      return await transact<T>(db, STORE, mode, work);
    } finally {
      db.close();
    }
  };
  return {
    get: (id) =>
      run<KeptRow | undefined>("readonly", (s, keep) => {
        const req = s.get(id);
        req.onsuccess = () => keep(req.result as KeptRow | undefined);
      }),
    put: async (row) => {
      await run("readwrite", (s) => s.put(row));
    },
    clear: async () => {
      await run("readwrite", (s) => s.clear());
    },
  };
}

let store: KeptStore | null | undefined;
const storage = () => (store === undefined ? (store = indexedDbStore()) : store);

/** Bumped by every drop: what began before a sign-out must not land after it. */
let generation = 0;

/** Forget every copy: the query cache was just cleared (lib/queryClient). */
export function dropKeptCatalogues(): void {
  generation++;
  void storage()
    ?.clear()
    .catch(() => undefined);
}

/** Tests: a fake device, or null for none. */
export function __setKeptStore(next: KeptStore | null | undefined): void {
  store = next;
  generation++;
}

/**
 * The copy filed under `key` (a query key naming the reader and the observer),
 * and the way to replace it. Taken when a read begins: both do nothing once the
 * Account it began under is gone.
 */
export function keptCatalogue<T>(key: readonly unknown[]) {
  const startedAt = generation;
  const id = JSON.stringify([key, tagRelays()]);
  const held = async (): Promise<{ data: T; savedAt: number } | undefined> => {
    const row = await storage()
      ?.get(id)
      .catch(() => undefined);
    if (!row || generation !== startedAt) return undefined;
    if (row.shape !== SHAPE || Date.now() - row.savedAt > KEPT_MAX_AGE_MS) return undefined;
    return { data: row.data as T, savedAt: row.savedAt };
  };
  const keep = async (data: T, savedAt: number): Promise<void> => {
    const s = storage();
    if (!s || generation !== startedAt) return;
    await s.put({ id, shape: SHAPE, savedAt, data }).catch(() => undefined);
    // Dropped while this was on its way: the clear may have run first.
    if (generation !== startedAt) await s.clear().catch(() => undefined);
  };
  return {
    held,
    keep,
    /** Edit the copy there is, if any, and call it no younger than `atMost`. */
    async change(edit: (data: T) => T, atMost: number): Promise<void> {
      const row = await held();
      if (row) await keep(edit(row.data), Math.min(row.savedAt, atMost));
    },
  };
}
