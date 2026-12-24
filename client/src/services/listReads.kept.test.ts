// @vitest-environment node
/**
 * A list the device keeps between visits (services/listReads `readKeptList`): shown from storage,
 * refreshed with what changed, read whole when there is no copy or it is a day old, and never kept
 * from a read a relay didn't finish. Deleted and overwritten items don't come back from storage.
 */
import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { finalizeEvent, generateSecretKey } from "nostr-tools/pure";
import type { NostrEvent } from "nostr-tools";

type F = Record<string, unknown>;
const relays = vi.hoisted(() => ({
  index: [] as unknown[],
  hub: [] as unknown[],
  answers: true,
  hubAnswers: false,
  gate: null as Promise<void> | null,
  asked: [] as Record<string, unknown>[][],
}));
/** As the real fetchers do: through the store. */
vi.mock("@/services/nostr", async () => {
  const { eventStore } = await import("@/lib/eventStore");
  const add = (events: unknown[]) => events.map((e) => eventStore.add(e as NostrEvent)).filter(Boolean);
  return {
    fetchFromSearchRelayByFilters: async (f: F[], _t: number, o?: { onAnswered?: () => void }) => {
      relays.asked.push(f);
      await relays.gate;
      if (relays.answers) o?.onAnswered?.();
      return add(relays.index);
    },
    fetchEventsByFilter: async () => add(relays.hub),
  };
});
/** Whether the hub finished its answer, for a read that has to know. */
vi.mock("@/lib/relayRequest", () => ({
  requestAllWithReach: async (asked: string[]) => ({
    events: relays.hub,
    reach: { asked, answered: relays.hubAnswers ? asked : [] },
  }),
}));
vi.mock("@/config/dictionary", () => ({ dictionaryRelays: () => ["wss://hub.example"] }));

import { eventStore } from "@/lib/eventStore";
import { MAX_LISTS, clearListCache, keepList, keptList } from "@/lib/listCache";
import { WHOLE_EVERY_MS, readKeptList } from "./listReads";

const key = generateSecretKey();
const LIST = "39998:aa:books";
const now = Math.floor(Date.now() / 1000);
const sign = (kind: number, tags: string[][], created_at: number) =>
  finalizeEvent({ kind, tags, content: "", created_at }, key) as NostrEvent;
const book = (d: string, created_at = now - 90 * 86400) =>
  sign(
    39999,
    [
      ["d", d],
      ["z", LIST],
      ["title", `Book ${d}`],
    ],
    created_at,
  );
const FILTERS = [{ kinds: [39999], "#z": [LIST], limit: 500 }];
const read = (first?: (e: NostrEvent[]) => void) => readKeptList(LIST, FILTERS, 1000, [], first);
const names = (events: NostrEvent[]) => events.map((e) => e.tags[0][1]).sort();
const settleWrite = () => new Promise((r) => setTimeout(r, 20));

/** A new visit: storage stays, the store in memory doesn't. */
function newVisit() {
  for (const e of [...eventStore.getByFilters([{ kinds: [39999] }])]) eventStore.remove(e);
  relays.index = [];
  relays.hub = [];
  relays.asked = [];
  relays.answers = true;
  relays.hubAnswers = false;
  relays.gate = null;
}

beforeEach(async () => {
  await clearListCache();
  newVisit();
});

describe("readKeptList", () => {
  it("reads whole the first time, and the next visit shows the kept list and asks only for what changed", async () => {
    const [a, b, c] = [book("a"), book("b"), book("c", now)];
    relays.index = [a];
    relays.hub = [a, b];
    expect(names(await read())).toEqual(["a", "b"]);
    expect(relays.asked[0]).toEqual(FILTERS);
    await settleWrite();

    newVisit();
    relays.hub = [c];
    const first = vi.fn();
    expect(names(await read(first))).toEqual(["a", "b", "c"]);
    expect(names(first.mock.calls[0][0])).toEqual(["a", "b"]);
    const asked = relays.asked[0] as { since: number; kinds: number[]; authors?: string[] }[];
    expect(asked.every((f) => f.since < now - 6 * 86400 && f.since > now - 8 * 86400)).toBe(true);
    expect(asked[1]).toMatchObject({ kinds: [5, 39999], authors: [a.pubkey] });
    await settleWrite();
    expect(names((await keptList(LIST))!.events)).toEqual(["a", "b", "c"]);
  });

  it("drops an item deleted or blanked since", async () => {
    const [a, b, c] = [book("da"), book("db"), book("dc")];
    await keepList(LIST, [a, b, c], Date.now());
    relays.hub = [sign(5, [["e", a.id]], now), sign(39999, [["d", "db"]], now)];
    expect(names(await read())).toEqual(["dc"]);
    await settleWrite();
    expect(names((await keptList(LIST))!.events)).toEqual(["dc"]);
  });

  it("reads whole again after a day, and what is gone leaves the store too", async () => {
    const [a, b] = [book("wa"), book("wb")];
    await keepList(LIST, [a, b], Date.now() - WHOLE_EVERY_MS - 1);
    relays.index = [a];
    relays.hub = [a];
    expect(names(await read())).toEqual(["wa"]);
    expect(relays.asked[0]).toEqual(FILTERS);
    expect(eventStore.hasEvent(b.id)).toBe(false);
  });

  it("keeps the held list when the relays fail, and doesn't store a partial read", async () => {
    const [a, b] = [book("pa"), book("pb")];
    relays.answers = false;
    relays.hub = [a];
    await read();
    await settleWrite();
    expect(await keptList(LIST)).toBeNull();

    await keepList(LIST, [a, b], Date.now() - WHOLE_EVERY_MS - 1);
    expect(names(await read())).toEqual(["pa", "pb"]);
    await settleWrite();
    expect((await keptList(LIST))!.events).toHaveLength(2);
  });

  it.each([true, false])("keeps one the hub has none of, only when the hub said so (%s)", async (said) => {
    relays.index = [book("ia")];
    relays.hubAnswers = said;
    expect(names(await readKeptList(LIST, FILTERS, 1000, ["wss://hub.example"]))).toEqual(["ia"]);
    await settleWrite();
    expect((await keptList(LIST))?.events.length).toBe(said ? 1 : undefined);
  });

  it("isn't kept when the reader signs out while it is read", async () => {
    let answer = () => {};
    relays.gate = new Promise((resolve) => (answer = resolve));
    relays.index = relays.hub = [book("sa")];
    const reading = read();
    await vi.waitFor(() => expect(relays.asked).toHaveLength(1));
    await clearListCache();
    answer();
    await reading;
    await settleWrite();
    expect(await keptList(LIST)).toBeNull();
  });

  it("is kept, and cleared, though the browser closed the database under it", async () => {
    const opened: IDBDatabase[] = [];
    const transaction = vi.spyOn(IDBDatabase.prototype, "transaction");
    await keepList(LIST, [book("ca")], 1);
    opened.push(...(transaction.mock.contexts as IDBDatabase[]));
    transaction.mockRestore();
    opened.forEach((db) => db.close());
    await keepList(LIST, [book("cb")], 1);
    expect(names((await keptList(LIST))!.events)).toEqual(["cb"]);
    opened.forEach((db) => db.close());
    await clearListCache();
    expect(await keptList(LIST)).toBeNull();
  });

  it("shows nothing from storage whose signature doesn't hold", async () => {
    const forged = { ...book("fa"), tags: [["d", "fa"], ["z", LIST], ["title", "Forged"]] }; // prettier-ignore
    await keepList(LIST, [forged], Date.now());
    expect(await read()).toEqual([]);
  });

  it("keeps a bounded number of lists, the oldest let go", async () => {
    for (let i = 0; i <= MAX_LISTS; i++) {
      await keepList(`l${i}`, [], 1);
      await new Promise((r) => setTimeout(r, 2));
    }
    expect(await keptList("l0")).toBeNull();
    expect(await keptList(`l${MAX_LISTS}`)).not.toBeNull();
  });
});
