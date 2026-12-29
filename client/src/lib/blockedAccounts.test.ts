// @vitest-environment jsdom
/**
 * Accounts we don't show: nobody else waits or is asked about, the blocked account
 * is never let through on the way to the answer, and an outage hides no one new.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { finalizeEvent, generateSecretKey, getPublicKey } from "nostr-tools/pure";
import { firstValueFrom, toArray } from "rxjs";
import {
  __resetBlockedAccounts,
  blocked$,
  shownState,
  showable,
  showableNow,
  startBlockedAccounts,
  subscribeBlocked,
} from "./blockedAccounts";
import { readEmbeddedEvent } from "./embeddedEvent";
import { eventStore } from "./eventStore";
import { setReadersOwnPubkeys } from "./localNetwork";
import { getRecentItems, pushRecentProfile } from "./recentSearches";
import { createPool } from "./relayPool";
import { blockedServer } from "@/test/blockedServer";

const BLOCKED = "abc" + "0".repeat(61);
const NEIGHBOUR = "abc" + "1".repeat(61); // same start, innocent
const ANYONE = "def" + "0".repeat(61);

beforeEach(() => {
  localStorage.clear();
  __resetBlockedAccounts();
});
afterEach(() => {
  __resetBlockedAccounts();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("who may be shown", () => {
  it("shows everyone, and asks nothing, until it is started", () => {
    expect(showable(BLOCKED)).toBe(true);
  });

  it("asks only about accounts whose start matches, gathered into one ask", async () => {
    const server = blockedServer([BLOCKED]);
    startBlockedAccounts();
    expect(await showable(ANYONE)).toBe(true);

    expect(showable(ANYONE)).toBe(true); // now without waiting
    const answers = await Promise.all([showable(BLOCKED), showable(NEIGHBOUR), showable(BLOCKED)]);

    expect(answers).toEqual([false, true, false]);
    expect(server.checked).toEqual([[BLOCKED, NEIGHBOUR]]);
    // Settled: no more asking.
    expect([showable(BLOCKED), showable(NEIGHBOUR.toUpperCase())]).toEqual([false, true]);
  });

  it("holds a blocked account back while the server is being asked", async () => {
    blockedServer([BLOCKED]);
    startBlockedAccounts();
    await showable(ANYONE);
    expect(showableNow(BLOCKED)).toBe(false);
    expect(shownState(BLOCKED)).toBeUndefined();
    await showable(BLOCKED);
    expect(shownState(BLOCKED)).toBe(false);
  });

  it("works from the last visit's prefixes at once, before the server answers", async () => {
    blockedServer([BLOCKED]);
    startBlockedAccounts();
    await showable(ANYONE);
    __resetBlockedAccounts();

    startBlockedAccounts();
    expect(showableNow(ANYONE)).toBe(true);
    expect(showableNow(BLOCKED)).toBe(false);
  });

  it("knows of someone blocked since the last visit before a relay's answer shows", async () => {
    const server = blockedServer([]);
    startBlockedAccounts();
    await showable(ANYONE);
    __resetBlockedAccounts();

    server.blocked.add(BLOCKED);
    startBlockedAccounts();
    expect(await showable(BLOCKED)).toBe(false);
  });

  it("holds a later visit half a second at most", async () => {
    vi.useFakeTimers();
    const server = blockedServer([BLOCKED]);
    startBlockedAccounts();
    await vi.advanceTimersByTimeAsync(10);
    __resetBlockedAccounts();
    server.down = true;
    vi.stubGlobal(
      "fetch",
      vi.fn(() => new Promise(() => {})),
    );
    startBlockedAccounts();
    const read = vi.fn();
    void Promise.resolve(showable(ANYONE)).then(read);
    await vi.advanceTimersByTimeAsync(490);
    expect(read).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(20);
    expect(read).toHaveBeenCalledWith(true);
  });

  it("never stores a whole key on the device", async () => {
    blockedServer([BLOCKED]);
    startBlockedAccounts();
    await showable(ANYONE);
    await showable(BLOCKED);
    expect(JSON.stringify({ ...localStorage })).not.toContain(BLOCKED);
  });

  it("shows everyone when a first visit can't reach the server, and tries again", async () => {
    vi.useFakeTimers();
    const server = blockedServer([BLOCKED]);
    server.down = true;
    startBlockedAccounts();
    await vi.advanceTimersByTimeAsync(1500);
    expect(showable(BLOCKED)).toBe(true);

    server.down = false;
    await vi.advanceTimersByTimeAsync(3000);
    expect(server.prefixAsks).toBe(2);
    expect(showableNow(BLOCKED)).toBe(false);
  });

  it("keeps a matching account hidden when the check fails, and asks again later", async () => {
    vi.useFakeTimers();
    const server = blockedServer([BLOCKED]);
    startBlockedAccounts();
    await vi.advanceTimersByTimeAsync(10);
    server.down = true;
    const first = showable(NEIGHBOUR);
    await vi.advanceTimersByTimeAsync(100);
    expect(await first).toBe(false);
    expect(showable(NEIGHBOUR)).toBe(false); // not asked in a loop

    server.down = false;
    await vi.advanceTimersByTimeAsync(30_000);
    const second = showable(NEIGHBOUR);
    await vi.advanceTimersByTimeAsync(100);
    expect(await second).toBe(true);
  });

  it("brings back by itself a page hidden while the server was down", async () => {
    vi.useFakeTimers();
    const server = blockedServer([BLOCKED]);
    startBlockedAccounts();
    await vi.advanceTimersByTimeAsync(10);
    server.down = true;
    let seen = shownState(NEIGHBOUR);
    const stop = subscribeBlocked(() => (seen = shownState(NEIGHBOUR)));
    await vi.advanceTimersByTimeAsync(100);
    expect(seen).toBe(false);
    server.down = false;
    await vi.advanceTimersByTimeAsync(31_000);
    stop();
    expect(seen).toBe(true);
  });

  it("hears of a block and an unblock in a tab left in front, taking no innocent page down to ask", async () => {
    vi.useFakeTimers();
    const later = "abc" + "2".repeat(61);
    const server = blockedServer([BLOCKED]);
    startBlockedAccounts();
    await vi.advanceTimersByTimeAsync(10);
    for (const pubkey of [BLOCKED, NEIGHBOUR, later]) void showable(pubkey);
    await vi.advanceTimersByTimeAsync(100);

    const innocent: unknown[] = [];
    const stop = subscribeBlocked(() => innocent.push(shownState(NEIGHBOUR)));
    server.blocked.delete(BLOCKED);
    server.blocked.add(later);
    await vi.advanceTimersByTimeAsync(10 * 60_000 + 100);
    stop();
    expect([showable(BLOCKED), showable(later)]).toEqual([true, false]);
    expect(new Set(innocent)).toEqual(new Set([true]));
  });

  it("doesn't let a pubkey that isn't one spoil the ask for the accounts beside it", async () => {
    const server = blockedServer([BLOCKED]);
    startBlockedAccounts();
    await showable(ANYONE);
    const answers = await Promise.all([showable("abc-junk"), showable("abc" + "z".repeat(61)), showable(NEIGHBOUR)]);
    expect(answers).toEqual([false, false, true]);
    expect(server.checked).toEqual([[NEIGHBOUR]]);
    expect(() => showable(undefined as never)).not.toThrow();
  });

  it("takes a saved recent search of theirs, name and picture, off the search box", async () => {
    blockedServer([BLOCKED]);
    startBlockedAccounts();
    await showable(ANYONE);
    for (const pubkey of [BLOCKED, ANYONE])
      pushRecentProfile({ pubkey, npub: "npub1x", label: "Name", picture: "https://example.com/a.png" });
    expect(getRecentItems().map((item) => item.type === "profile" && item.pubkey)).toEqual([ANYONE]);
  });

  it("hides no one on a server that has no such list", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("", { status: 404 })),
    );
    startBlockedAccounts();
    expect(await showable(BLOCKED)).toBe(true);
  });
});

describe("what they published", () => {
  const secret = generateSecretKey();
  const author = getPublicKey(secret);
  const note = (content = "a post", at = 1_700_000_000) =>
    finalizeEvent({ kind: 1, created_at: at, tags: [], content }, secret);

  it("is refused by the store", async () => {
    blockedServer([author]);
    startBlockedAccounts();
    await showable(ANYONE);
    await showable(author);
    const event = note();
    expect(eventStore.add(event)).toBeNull();
    expect(eventStore.hasEvent(event.id)).toBe(false);
  });

  it("is dropped when the store held it before the prefixes were known", async () => {
    blockedServer([author]);
    const event = note("early");
    expect(eventStore.add(event)).toBeTruthy();
    const found = firstValueFrom(blocked$);
    startBlockedAccounts();
    expect(await found).toBe(author);
    expect(eventStore.hasEvent(event.id)).toBe(false);
  });

  it("is not read out of someone else's repost", async () => {
    blockedServer([author]);
    const text = JSON.stringify(note("reposted"));
    expect(readEmbeddedEvent(text)?.content).toBe("reposted");
    startBlockedAccounts();
    await showable(ANYONE);
    await showable(author);
    expect(readEmbeddedEvent(text)).toBeNull();
  });

  /** One relay that answers any REQ with `events`, then EOSE. */
  const relayWith = (events: unknown[]) =>
    class {
      static OPEN = 1;
      readyState = 0;
      onopen: ((e: unknown) => void) | null = null;
      onclose: ((e: unknown) => void) | null = null;
      onerror: ((e: unknown) => void) | null = null;
      onmessage: ((e: { data: string }) => void) | null = null;
      constructor(readonly url: string) {
        setTimeout(() => {
          this.readyState = 1;
          this.onopen?.({});
        }, 0);
      }
      send(raw: string) {
        const [type, id] = JSON.parse(raw) as [string, string];
        if (type !== "REQ") return;
        for (const frame of [...events.map((event) => ["EVENT", id, event]), ["EOSE", id]])
          setTimeout(() => this.onmessage?.({ data: JSON.stringify(frame) }), 0);
      }
      close() {}
    } as never;
  const read = (events: unknown[], kind: number) =>
    firstValueFrom(
      createPool({ WebSocket: relayWith(events) })
        .request(["wss://relay.test.invalid"], { kinds: [kind] })
        .pipe(toArray()),
    );

  it("keeps the reader's own lists when the check fails: an edit would publish over them as empty", async () => {
    // The reader is innocent; their key only starts like a blocked one.
    const server = blockedServer([author.slice(0, 3) + "0".repeat(61)]);
    setReadersOwnPubkeys([author]);
    startBlockedAccounts();
    await showable(ANYONE);
    server.down = true;
    const follows = finalizeEvent({ kind: 3, created_at: 1_700_000_000, tags: [["p", ANYONE]], content: "" }, secret);
    expect(await read([follows], 3)).toHaveLength(1);
    expect(eventStore.add(follows)).toBeTruthy();
    // Someone else's list is left out like the rest.
    setReadersOwnPubkeys([]);
    expect(await read([follows], 3)).toHaveLength(0);
  });

  it("never comes out of the pool, and everyone else's does, in order, before the read ends", async () => {
    // Every key matches, so the innocent author has to be asked about as well.
    const innocent = generateSecretKey();
    const theirs = finalizeEvent({ kind: 1, created_at: 1_700_000_001, tags: [], content: "hello" }, innocent);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url.endsWith("/prefixes"))
          return Response.json({ data: { prefix_length: 1, prefixes: [..."0123456789abcdef"] } });
        const { pubkeys } = JSON.parse(String(init?.body)) as { pubkeys: string[] };
        return Response.json({ data: { results: pubkeys.map((pubkey) => ({ pubkey, blocked: pubkey === author })) } });
      }),
    );
    startBlockedAccounts();

    const events = await read([note(), theirs], 1);
    expect(events.map((e) => e.content)).toEqual(["hello"]);
  });
});
