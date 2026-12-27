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
} from "./blockedAccounts";
import { readEmbeddedEvent } from "./embeddedEvent";
import { eventStore } from "./eventStore";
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
    expect(showable(ANYONE)).toBe(true);
    expect(showableNow(BLOCKED)).toBe(false);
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
    await vi.advanceTimersByTimeAsync(30_000);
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

    class Socket {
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
        for (const frame of [
          ["EVENT", id, note()],
          ["EVENT", id, theirs],
          ["EOSE", id],
        ])
          setTimeout(() => this.onmessage?.({ data: JSON.stringify(frame) }), 0);
      }
      close() {}
    }
    const pool = createPool({ WebSocket: Socket as never });
    const events = await firstValueFrom(pool.request(["wss://relay.test.invalid"], { kinds: [1] }).pipe(toArray()));
    expect(events.map((e) => e.content)).toEqual(["hello"]);
  });
});
