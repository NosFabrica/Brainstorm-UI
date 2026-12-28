// @vitest-environment jsdom
/**
 * Names and avatars kept on the device, so a reload doesn't ask the relay for
 * people it already knows. Driven against a real IndexedDB (fake-indexeddb):
 * the transactions, the index cursor and the eviction are the risky half.
 *
 * Was `profileCache.test.ts`. Profiles and the routing kinds share one store
 * now (lib/eventCache), so these run against it — the two-age behaviour they
 * pin is kind 0's, and it survived the move.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import type { NostrEvent } from "nostr-tools";
import {
  cachedEventsForFilters,
  readProfileRows,
  writeEvents,
  startEventCacheSync,
  __useCacheStore,
  __resetEventCache,
  quotaOf,
  PROFILE_FRESH_MS,
} from "./eventCache";
import { addSeenRelay } from "applesauce-core/helpers/relays";
import { eventStore } from "./eventStore";

// A stale copy is refreshed from the relays behind the answer; no relays here.
vi.mock("./loaders", () => ({ loadReplaceable: async () => undefined }));

const profile = (pubkey: string, created_at = 1): NostrEvent =>
  ({
    id: `id-${pubkey}`,
    kind: 0,
    pubkey,
    tags: [],
    content: JSON.stringify({ name: pubkey }),
    created_at,
    sig: "s",
  }) as NostrEvent;

/** Kind-0 rows young enough to answer alone — what `cacheRequest` hands back. */
const readProfiles = async (pubkeys: string[]) => {
  const events = await cachedEventsForFilters([{ kinds: [0], authors: pubkeys }]);
  return new Map(events.map((event) => [event.pubkey, event]));
};

beforeEach(() => {
  // A fresh device each time.
  globalThis.indexedDB = new IDBFactory();
  __useCacheStore(undefined);
  __resetEventCache();
});

describe("profiles in the shared cache", () => {
  it("gives back what it was given", async () => {
    await writeEvents([profile("a"), profile("b")]);
    const held = await readProfiles(["a", "b", "c"]);
    expect([...held.keys()].sort()).toEqual(["a", "b"]);
    expect(held.get("a")?.content).toContain("a");
  });

  it("keeps the newer of two copies, whichever order they arrive in", async () => {
    await writeEvents([profile("a", 200)]);
    await writeEvents([profile("a", 100)]);
    expect((await readProfiles(["a"])).get("a")?.created_at).toBe(200);
  });

  // Past the freshness window a copy still answers — the relays are asked
  // after it (eventCache.test.ts pins the refresh), so a changed name can't stick.
  it("still answers once a copy is old enough to have changed", async () => {
    await writeEvents([profile("a")]);
    vi.setSystemTime(Date.now() + PROFILE_FRESH_MS + 1);
    expect((await readProfileRows(["a"])).has("a")).toBe(true);
    expect((await readProfiles(["a"])).has("a")).toBe(true);
    vi.useRealTimers();
  });

  // A copy is shown however old it is (Vitor, 2026-09-24): any name beats a
  // spinner, and the relay is asked after it all the same.
  it("still shows a profile learned long ago", async () => {
    await writeEvents([profile("a")]);
    vi.setSystemTime(Date.now() + 365 * 24 * 60 * 60 * 1000);
    expect((await readProfileRows(["a"])).has("a")).toBe(true);
    vi.useRealTimers();
  });

  it("stays bounded — the least recently learned go first", async () => {
    await writeEvents(Array.from({ length: quotaOf(0) }, (_, i) => profile(`p${i}`)));
    vi.setSystemTime(Date.now() + 1000);
    await writeEvents([profile("newcomer")]);
    vi.useRealTimers();
    const held = await readProfileRows(["p0", "newcomer"]);
    expect(held.has("newcomer")).toBe(true);
    expect(held.has("p0")).toBe(false);
  });

  it("keeps the people it is asked for over newer strangers", async () => {
    await writeEvents([profile("friend")]);
    vi.setSystemTime(Date.now() + 2 * 60 * 60_000);
    await writeEvents(Array.from({ length: quotaOf(0) - 1 }, (_, i) => profile(`p${i}`)));
    vi.setSystemTime(Date.now() + 2 * 60 * 60_000);
    // Seen again today: read off the device, which is told of the use a little later.
    expect((await readProfileRows(["friend"])).has("friend")).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 2300));
    await writeEvents([profile("newcomer")]);
    vi.useRealTimers();
    const held = await readProfileRows(["friend", "p0", "newcomer"]);
    expect([...held.keys()].sort()).toEqual(["friend", "newcomer"]);
  });

  // A use is not a confirmation: the copy is no younger for having been read.
  it("does not make a copy look fresh by reading it", async () => {
    await writeEvents([profile("a")]);
    const learned = (await readProfileRows(["a"])).get("a")!.at;
    vi.setSystemTime(Date.now() + 2 * 60 * 60_000);
    await readProfileRows(["a"]);
    vi.useRealTimers();
    await new Promise((resolve) => setTimeout(resolve, 2300));
    expect((await readProfileRows(["a"])).get("a")!.at).toBe(learned);
  });

  it("never drops a profile to make room for relay lists", async () => {
    await writeEvents([profile("friend")]);
    vi.setSystemTime(Date.now() + 1000);
    const lists = Array.from({ length: quotaOf(10002) + 50 }, (_, i) => ({ ...profile(`r${i}`), kind: 10002 }));
    await writeEvents(lists as NostrEvent[]);
    vi.useRealTimers();
    expect((await readProfileRows(["friend"])).has("friend")).toBe(true);
  });

  // The schema every device has before this build: no per-kind index, one time per row.
  it("steps an existing device forward with its rows", async () => {
    const at = Date.now() - 1000;
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.open("brainstorm-events", 1);
      request.onupgradeneeded = () => {
        const events = request.result.createObjectStore("events", { keyPath: "addr" });
        events.createIndex("at", "at");
        events.createIndex("pubkey", "pubkey");
        events.put({ addr: "0:a:", pubkey: "a", kind: 0, event: profile("a"), at });
      };
      request.onsuccess = () => {
        request.result.close();
        resolve();
      };
      request.onerror = () => reject(request.error);
    });
    expect((await readProfileRows(["a"])).get("a")).toMatchObject({ at });
    // …and evicts by kind from then on, the old row first.
    await writeEvents(Array.from({ length: quotaOf(0) }, (_, i) => profile(`p${i}`)));
    const held = await readProfileRows(["a", "p1"]);
    expect([...held.keys()]).toEqual(["p1"]);
  });

  it("keeps out anything that is not a profile", async () => {
    await writeEvents([{ ...profile("a"), kind: 30078 } as NostrEvent]);
    expect(await readProfileRows(["a"])).toEqual(new Map());
  });

  it("is quiet on a device with no storage at all", async () => {
    __useCacheStore(null);
    await expect(writeEvents([profile("a")])).resolves.toBeUndefined();
    await expect(readProfiles(["a"])).resolves.toEqual(new Map());
  });
});

describe("keeping up with what the app learns", () => {
  it("writes through whatever reaches the store — the User's own edit included", async () => {
    const stop = startEventCacheSync();
    // The store verifies signatures, so push the insert directly.
    eventStore.insert$.next(profile("mine", 500));
    await vi.waitFor(async () => expect((await readProfiles(["mine"])).size).toBe(1), { timeout: 3000 });
    stop();
  });

  describe("the age of a copy that hasn't changed", () => {
    const pk = "c".repeat(64);
    const copy = () => ({ ...profile(pk), id: "d".repeat(64) }) as NostrEvent;
    /** …as the pool hands it on: marked with who sent it. */
    const fromRelay = (event: NostrEvent) => {
      addSeenRelay(event, "wss://relay.example/");
      return event;
    };
    const verify = eventStore.verifyEvent;
    let stop: () => void;
    beforeEach(() => {
      eventStore.verifyEvent = undefined;
      eventStore.remove("d".repeat(64));
      stop = startEventCacheSync();
    });
    afterEach(() => {
      stop();
      eventStore.verifyEvent = verify;
      vi.useRealTimers();
    });
    const ageAfter = async (act: () => void) => {
      await writeEvents([copy()]);
      vi.setSystemTime(Date.now() + 3 * PROFILE_FRESH_MS);
      eventStore.add((await readProfileRows([pk])).get(pk)!.event); // the device's own, back through the store
      act();
      await new Promise((resolve) => setTimeout(resolve, 2300));
      __resetEventCache(); // the next visit: only what the device says
      return Date.now() - (await readProfileRows([pk])).get(pk)!.at;
    };

    it("starts again when a relay sends the same copy", async () => {
      expect(await ageAfter(() => eventStore.add(fromRelay(copy())))).toBeLessThan(PROFILE_FRESH_MS);
    });

    it("does not when only the device's copy came through the store", async () => {
      expect(await ageAfter(() => eventStore.add(copy()))).toBeGreaterThan(2 * PROFILE_FRESH_MS);
    });

    it("does not when a relay sends an older version", async () => {
      const older = { ...copy(), id: "e".repeat(64), created_at: 0 } as NostrEvent;
      expect(await ageAfter(() => eventStore.add(fromRelay(older)))).toBeGreaterThan(2 * PROFILE_FRESH_MS);
    });
  });
});
