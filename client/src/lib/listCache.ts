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
import { onOneConnection, openDb } from "./idb";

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

type Run = ReturnType<typeof onOneConnection>;
let run: Run | null | undefined;

function device(): Run | null {
  if (run === undefined)
    run =
      typeof indexedDB === "undefined"
        ? null
        : onOneConnection(
            () =>
              openDb(DB_NAME, 1, (d) => {
                if (!d.objectStoreNames.contains(STORE)) {
                  d.createObjectStore(STORE, { keyPath: "key" }).createIndex("at", "at");
                }
              }),
            STORE,
          );
  return run;
}

/** Bumped by every clear: a list whose read began before a sign-out must not be kept after it. */
let generation = 0;
/** Taken as a read begins, and handed back to `keepList` with what it found. */
export const listCacheGeneration = (): number => generation;

/** The list this device keeps under `key`, or null: none, or storage that can't be read. */
export async function keptList(key: string): Promise<KeptList | null> {
  try {
    const row = await device()?.<KeptList | undefined>("readonly", (s, keep) => {
      const req = s.get(key);
      req.onsuccess = () => keep(req.result as KeptList | undefined);
    });
    return row && Array.isArray(row.events) && typeof row.wholeAt === "number" ? row : null;
  } catch {
    return null;
  }
}

export async function keepList(
  key: string,
  events: NostrEvent[],
  wholeAt: number,
  began: number = generation,
): Promise<void> {
  const run = device();
  if (!run || began !== generation) return;
  try {
    await run("readwrite", (s) => {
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
    // Signed out while this was on its way: the clear may have run first.
    if (began !== generation) await run("readwrite", (s) => s.delete(key));
  } catch {
    /* no room, no storage: the next visit reads the list again */
  }
}

/** Drop everything. Called on sign-out: which lists were read here is a trail. */
export async function clearListCache(): Promise<void> {
  generation++;
  await device()?.("readwrite", (s) => s.clear()).catch(() => undefined);
}

/** Test seam: forget the open database. */
export function __resetListCache(): void {
  run = undefined;
}
