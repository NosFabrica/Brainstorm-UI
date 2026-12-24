/**
 * The Dictionary lists this device last read (Books, Places…), so a visit shows them at once and
 * asks the relays only for what changed (services/listReads `readKeptList`). A list is 1–2 MB; it
 * used to be read whole on every visit, whether or not anyone searched for anything on it.
 *
 * Advisory, like the event cache (docs/adr/0002): public events only, checked by the store like any
 * other on the way back in, and never an answer on their own. A database of their own, so a list of
 * five hundred never pushes out the profiles and relay lists every page waits on. Bounded
 * (MAX_LISTS, oldest-kept evicted), and dropped on sign-out with the rest.
 */
import type { NostrEvent } from "nostr-tools";
import { openDb, transact } from "./idb";

const DB_NAME = "brainstorm-lists";
const STORE = "lists";
export const MAX_LISTS = 12;

export interface KeptList {
  /** The headers the list is filed under. */
  key: string;
  events: NostrEvent[];
  /** When it was last read whole, in ms: what was removed since shows only then. */
  wholeAt: number;
  /** Last written, the eviction order. */
  at: number;
}

let db: Promise<IDBDatabase | null> | null = null;

function device(): Promise<IDBDatabase | null> {
  db ??=
    typeof indexedDB === "undefined"
      ? Promise.resolve(null)
      : openDb(DB_NAME, 1, (d) => {
          if (!d.objectStoreNames.contains(STORE)) {
            d.createObjectStore(STORE, { keyPath: "key" }).createIndex("at", "at");
          }
        }).catch(() => null);
  return db;
}

/** The list this device keeps under `key`, or null: none, or storage that can't be read. */
export async function keptList(key: string): Promise<KeptList | null> {
  const d = await device();
  if (!d) return null;
  try {
    const row = await transact<KeptList | undefined>(d, STORE, "readonly", (s, keep) => {
      const req = s.get(key);
      req.onsuccess = () => keep(req.result as KeptList | undefined);
    });
    return row && Array.isArray(row.events) && typeof row.wholeAt === "number" ? row : null;
  } catch {
    return null;
  }
}

export async function keepList(key: string, events: NostrEvent[], wholeAt: number): Promise<void> {
  const d = await device();
  if (!d) return;
  try {
    await transact(d, STORE, "readwrite", (s) => {
      s.put({ key, events, wholeAt, at: Date.now() } satisfies KeptList);
      const count = s.count();
      count.onsuccess = () => {
        let over = count.result - MAX_LISTS;
        if (over <= 0) return;
        const oldest = s.index("at").openCursor();
        oldest.onsuccess = () => {
          const cursor = oldest.result;
          if (!cursor || over-- <= 0) return;
          cursor.delete();
          cursor.continue();
        };
      };
    });
  } catch {
    /* no room, no storage: the next visit reads the list again */
  }
}

/** Drop everything. Called on sign-out: which lists were read here is a trail. */
export async function clearListCache(): Promise<void> {
  const d = await device();
  if (!d) return;
  await transact(d, STORE, "readwrite", (s) => {
    s.clear();
  }).catch(() => undefined);
}

/** Test seam: forget the open database. */
export function __resetListCache(): void {
  db = null;
}
