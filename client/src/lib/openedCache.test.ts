// @vitest-environment jsdom
/** What the reader opened, against a real IndexedDB (fake-indexeddb) and the real EventStore. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { finalizeEvent, generateSecretKey, getPublicKey } from "nostr-tools";
import type { NostrEvent } from "nostr-tools";
import { addSeenRelay } from "applesauce-core/helpers/relays";

const ask = vi.hoisted(() => vi.fn(async (..._a: unknown[]): Promise<unknown[]> => []));
const askOwn = vi.hoisted(() => vi.fn(async (..._a: unknown[]): Promise<unknown[]> => []));
const plan = vi.hoisted(() => vi.fn(async (..._a: unknown[]) => ({ relays: [] as string[], outboxes: {} })));
vi.mock("./relayRequest", () => ({
  requestAll: ask,
  requestAllByRelay: askOwn,
  requestNewest: async () => undefined,
}));
vi.mock("./relayRouting", () => ({ planOutboxReads: plan, outboxRelays: async () => [] }));
vi.mock("./loaders", () => ({ loadReplaceable: async () => undefined }));

import {
  __resetEventCache,
  __useCacheStore,
  clearEventCache,
  device,
  hydrateEventStore,
  type StoredRow,
} from "./eventCache";
import { eventStore } from "./eventStore";
import {
  keepOpened,
  keepShownNotes,
  NOTE_MAX_AGE_MS,
  onlyOffDevice,
  OPENED_MAX_AGE_MS,
  showOpened,
  showRecentNotes,
  sweepOpened,
} from "./openedCache";

const ME = getPublicKey(generateSecretKey());
let key: Uint8Array;
let author: string;

/** As it comes off a socket: no marks from having been signed here. */
const signed = (kind: number, content = "", created_at = 1000, tags = [["d", "x"]], secret = key): NostrEvent =>
  JSON.parse(JSON.stringify(finalizeEvent({ kind, created_at, tags, content }, secret)));
const at = (kind: number) => `${kind}:${author}:x`;
const inStore = (kind: number) => eventStore.getReplaceable(kind, author, "x");
const onDevice = async (kind: number) => (await device()!.get([at(kind)]))[0]?.event;

/** Kept by an earlier visit: the store of this one knows nothing of it. */
async function visited(event: NostrEvent) {
  keepOpened([event]);
  await vi.advanceTimersByTimeAsync(2500);
  await vi.waitFor(async () => expect((await onDevice(event.kind))?.id).toBe(event.id));
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"], shouldAdvanceTime: true });
  globalThis.indexedDB = new IDBFactory();
  __useCacheStore(undefined);
  __resetEventCache();
  ask.mockClear();
  // A new author each time: the store is one for the file.
  key = generateSecretKey();
  author = getPublicKey(key);
  await hydrateEventStore(ME);
});
afterEach(() => vi.useRealTimers());

describe("what the reader opened", () => {
  it.each([30023, 30040, 39998, 30000])("shows kind %i from the device on the next visit", async (kind) => {
    const event = signed(kind);
    await visited(event);
    await showOpened([at(kind)]);
    expect(inStore(kind)?.id).toBe(event.id);
    expect(onlyOffDevice(event)).toBe(true);
  });

  it("gives way to the version a relay sends, and keeps that one", async () => {
    await visited(signed(30023, "old", 1000));
    await showOpened([at(30023)]);
    const newer = signed(30023, "new", 2000);
    addSeenRelay(newer, "wss://a.example");
    eventStore.add(newer);
    expect(inStore(30023)?.content).toBe("new");
    expect(onlyOffDevice(newer)).toBe(false);
    await visited(newer);
  });

  it("never replaces a newer copy the store already has", async () => {
    await visited(signed(30023, "old", 1000));
    eventStore.add(signed(30023, "new", 2000));
    await showOpened([at(30023)]);
    expect(inStore(30023)?.content).toBe("new");
  });

  it("asks whether what it showed was deleted; a deletion takes it off the page and the device", async () => {
    const event = signed(30023);
    await visited(event);
    ask.mockImplementationOnce(async () => {
      eventStore.add(signed(5, "", 2000, [["a", at(30023)]]));
      return [];
    });
    await showOpened([at(30023)]);
    expect(inStore(30023)?.id).toBe(event.id);
    await vi.advanceTimersByTimeAsync(400);
    expect(ask.mock.calls[0][1]).toEqual({ kinds: [5], authors: [author], "#a": [at(30023)] });
    expect(inStore(30023)).toBeUndefined();
    await vi.waitFor(async () => expect(await onDevice(30023)).toBeUndefined());
  });

  it.each([true, false])("a deletion that names only its id does so too (seen this visit: %s)", async (early) => {
    const event = signed(30023);
    await visited(event);
    const deletion = signed(5, "", 2000, [["e", event.id]]);
    if (early) eventStore.add(deletion);
    else
      ask.mockImplementation(
        async (_relays, filter) => ((filter as object)["#e" as never] && eventStore.add(deletion), []),
      );
    await showOpened([at(30023)]);
    await vi.advanceTimersByTimeAsync(400);
    ask.mockImplementation(async () => []);
    expect(inStore(30023)).toBeUndefined();
    await vi.waitFor(async () => expect(await onDevice(30023)).toBeUndefined());
    // A relay behind on deletions sends it once more: not kept again.
    keepOpened([event]);
    await vi.advanceTimersByTimeAsync(2500);
    expect(await onDevice(30023)).toBeUndefined();
  });

  it("asks where the read looks too: the relays named with it, and the author's own", async () => {
    const own = { relays: ["wss://own.example/", "wss://named.example/"], outboxes: {} };
    plan.mockResolvedValue(own);
    const event = signed(30023);
    await visited(event);
    const deletion = signed(5, "", 2000, [["a", at(30023)]]);
    askOwn.mockImplementation(async () => [eventStore.add(deletion)]);
    await showOpened([at(30023)], ["wss://named.example"]);
    await vi.waitFor(() => expect(inStore(30023)).toBeUndefined());
    expect(ask.mock.calls[0][0]).toContain("wss://named.example/");
    expect(plan).toHaveBeenCalledWith([author], []);
    // The relay named with the read has been asked already.
    expect(askOwn.mock.calls[0]).toEqual([
      { ...own, relays: ["wss://own.example/"] },
      { kinds: [5], "#a": [at(30023)] },
      6000,
    ]);
    askOwn.mockImplementation(async () => []);
    plan.mockResolvedValue({ relays: [], outboxes: {} });
  });

  it("isn't dropped for a deletion by someone else", async () => {
    const event = signed(30023);
    await visited(event);
    eventStore.add(signed(5, "", 2000, [["e", event.id]], generateSecretKey()));
    await vi.advanceTimersByTimeAsync(400);
    expect((await onDevice(30023))?.id).toBe(event.id);
  });

  it("leaves the device once too old to be shown, nobody having looked for it", async () => {
    const [article, note] = [signed(30023), signed(1, "read once", 1000, [])];
    const held = async (addr: string) => (await device()!.get([addr])).length;
    await visited(article);
    keepOpened([note]);
    await vi.advanceTimersByTimeAsync(2500);
    await vi.waitFor(async () => expect(await held(`e:${note.id}`)).toBe(1));
    const sweep = async (after: number) => {
      vi.setSystemTime(Date.now() + after);
      sweepOpened();
      await vi.advanceTimersByTimeAsync(2500);
    };
    await sweep(NOTE_MAX_AGE_MS + 1);
    await vi.waitFor(async () => expect(await held(`e:${note.id}`)).toBe(0));
    expect(await held(at(30023))).toBe(1);
    await sweep(OPENED_MAX_AGE_MS);
    await vi.waitFor(async () => expect(await held(at(30023))).toBe(0));
  });

  it("refuses a row whose signature doesn't check out, or that sits under another address", async () => {
    const forged = { ...signed(30023), content: "changed" };
    const row = { addr: at(30023), pubkey: author, kind: 30023, event: forged, at: Date.now() };
    await device()!.put([row]);
    await showOpened([at(30023)]);
    expect(inStore(30023)).toBeUndefined();
    await device()!.put([{ ...row, addr: at(30040), event: signed(30023) }]);
    await showOpened([at(30040)]);
    expect(inStore(30023)).toBeUndefined();
  });

  it("doesn't show a copy no relay has sent for a month", async () => {
    await visited(signed(30023));
    vi.setSystemTime(Date.now() + OPENED_MAX_AGE_MS + 1);
    await showOpened([at(30023)]);
    expect(inStore(30023)).toBeUndefined();
  });
});

describe("notes", () => {
  const note = (created_at = 1000, content = "hello") => signed(1, content, created_at, []);
  const heldRow = async (event: NostrEvent) => (await device()!.get([`e:${event.id}`]))[0]?.event;
  async function read(events: NostrEvent[]) {
    keepOpened(events);
    await vi.advanceTimersByTimeAsync(2500);
    for (const e of events) await vi.waitFor(async () => expect(await heldRow(e)).toBeDefined());
  }

  it("are kept one by one, not one per author, and shown by id", async () => {
    const [a, b] = [note(1000), note(2000)];
    await read([a, b]);
    await showOpened([`e:${a.id}`]);
    expect(eventStore.getEvent(a.id)?.content).toBe("hello");
    expect(eventStore.getEvent(b.id)).toBeUndefined();
  });

  it("open a feed: only its own authors', only since when it asks for", async () => {
    const [old, recent] = [note(1000), note(5000)];
    const stranger = signed(1, "", 5000, [], generateSecretKey());
    await read([old, recent, stranger]);
    await showRecentNotes(new Set([author]), 4000);
    expect(eventStore.getEvent(recent.id)).toBeDefined();
    expect(eventStore.getEvent(old.id)).toBeUndefined();
    expect(eventStore.getEvent(stranger.id)).toBeUndefined();
  });

  it("shown in a feed ask no author's own relays for their deletion; opened, they do", async () => {
    const event = note(5000);
    await read([event]);
    plan.mockClear();
    await showRecentNotes(new Set([author]), 4000);
    await vi.advanceTimersByTimeAsync(400);
    expect(ask).toHaveBeenCalled();
    expect(plan).not.toHaveBeenCalled();
    await showOpened([`e:${event.id}`]);
    await vi.advanceTimersByTimeAsync(400);
    await vi.waitFor(() => expect(plan).toHaveBeenCalledWith([author], []));
  });

  it("go when their author deletes them, found by asking for it", async () => {
    const event = note();
    await read([event]);
    ask.mockImplementationOnce(async () => {
      eventStore.add(signed(5, "", 2000, [["e", event.id]]));
      return [];
    });
    await showOpened([`e:${event.id}`]);
    await vi.advanceTimersByTimeAsync(400);
    expect(ask.mock.calls[0][1]).toEqual({ kinds: [5], authors: [author], "#e": [event.id] });
    expect(eventStore.getEvent(event.id)).toBeUndefined();
    await vi.waitFor(async () => expect(await heldRow(event)).toBeUndefined());
    // …and the copy doesn't come back with a later read of the device.
    await showOpened([`e:${event.id}`]);
    expect(eventStore.getEvent(event.id)).toBeUndefined();
  });

  it("are shown for a week, and the feed's own showing doesn't renew that", async () => {
    const event = note();
    await read([event]);
    vi.setSystemTime(Date.now() + NOTE_MAX_AGE_MS - 60_000);
    await showOpened([`e:${event.id}`]);
    keepShownNotes([eventStore.getEvent(event.id)!]);
    await vi.advanceTimersByTimeAsync(3000);
    eventStore.remove(event.id);
    vi.setSystemTime(Date.now() + 120_000);
    await showOpened([`e:${event.id}`]);
    expect(eventStore.getEvent(event.id)).toBeUndefined();
  });

  it("nor does showing one again that a relay sent days ago", async () => {
    const event = note();
    addSeenRelay(event, "wss://a.example");
    eventStore.add(event);
    const learned = async () => ((await device()!.get([`e:${event.id}`]))[0] as StoredRow | undefined)?.learned;
    keepShownNotes([event]);
    await vi.advanceTimersByTimeAsync(2500);
    await vi.waitFor(async () => expect(await learned()).toBeDefined());
    const first = await learned();
    vi.setSystemTime(Date.now() + 5 * 24 * 3600_000);
    keepShownNotes([event]);
    // Written in the same go, so it being there says the other was dealt with.
    const other = note();
    addSeenRelay(other, "wss://a.example");
    keepShownNotes([other]);
    await vi.advanceTimersByTimeAsync(2500);
    await vi.waitFor(async () => expect(await device()!.get([`e:${other.id}`])).toHaveLength(1));
    expect(await learned()).toBe(first);
  });

  it("never hold a private message, and are wiped at sign-out", async () => {
    const event = note();
    await read([event]);
    const dm = signed(4, "ciphertext", 1000, [["p", ME]]);
    const wrap = signed(1059, "ciphertext", 1000, [["p", ME]]);
    keepOpened([dm, wrap]);
    await vi.advanceTimersByTimeAsync(2500);
    expect(await heldRow(dm)).toBeUndefined();
    expect(await heldRow(wrap)).toBeUndefined();
    await clearEventCache();
    expect(await heldRow(event)).toBeUndefined();
    expect(await device()!.newest(1, 10)).toEqual([]);
  });
});

describe("what is never kept", () => {
  const settle = () => vi.advanceTimersByTimeAsync(2500);

  it("a list with a private part, and the public copy held of one made private since", async () => {
    await visited(signed(30000, "", 1000));
    keepOpened([signed(30000, "ciphertext", 2000)]);
    await settle();
    await vi.waitFor(async () => expect(await onDevice(30000)).toBeUndefined());
  });

  it("the account's own events, kinds not opened as pages, and app data", async () => {
    await signInAs(author);
    keepOpened([signed(30023), signed(30078, "ciphertext"), signed(30402)]);
    await settle();
    for (const kind of [30023, 30078, 30402]) expect(await onDevice(kind)).toBeUndefined();
  });

  it("the account's own events held from another account's visit are not shown to it", async () => {
    await visited(signed(30023));
    await signInAs(author);
    await showOpened([at(30023)]);
    expect(inStore(30023)).toBeUndefined();
  });

  it("anything while signed out, or gathered before sign-out", async () => {
    keepOpened([signed(30023)]);
    await clearEventCache();
    keepOpened([signed(30040)]);
    await settle();
    expect(await onDevice(30023)).toBeUndefined();
    expect(await onDevice(30040)).toBeUndefined();
  });

  it("anything on a device with no storage: the page just waits for its relays", async () => {
    __useCacheStore(null);
    keepOpened([signed(30023)]);
    await expect(showOpened([at(30023)])).resolves.toBeUndefined();
  });
});

const signInAs = (pubkey: string) => hydrateEventStore(pubkey);
