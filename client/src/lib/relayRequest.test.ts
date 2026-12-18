// @vitest-environment node
/**
 * The fault these helpers exist to close: the old form raced
 * `firstValueFrom(pool.request(...))` against a bare `setTimeout`, and when the
 * timer won nothing unsubscribed the request — so the REQ stayed open against
 * every relay until EOSE, on a path taken on every page load.
 *
 * The pool is faked rather than mocked at the network layer, because what is
 * being asserted is subscription lifetime, and only the source can report that.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Observable, Subject, timeout } from "rxjs";
import type { NostrEvent } from "nostr-tools";

const request = vi.fn();
const req = vi.fn();
vi.mock("./relayPool", () => ({
  pool: {
    request: (...args: unknown[]) => request(...args),
    req: (...args: unknown[]) => req(...args),
  },
}));
const storeAdd = vi.fn((event: unknown) => event);
vi.mock("./eventStore", () => ({ eventStore: { add: (event: unknown) => storeAdd(event) } }));

import {
  requestAll,
  requestAllWithReach,
  requestNewest,
  requestNewestRaw,
  requestNewestWithReach,
  requestOne,
} from "./relayRequest";

const RELAYS = ["wss://one", "wss://two"];
/**
 * The same two, as `reach` reports them back. `requestNewestWithReach` puts
 * what it asked through `dedupeRelays`, so both halves of the answer come back
 * in the `normalizeURL` form the pool keys connections by — the point being
 * that a frame's `from` and the relay we asked compare equal however either was
 * spelled. Only the counts are load-bearing downstream.
 */
const REACHED = ["wss://one/", "wss://two/"];
const FILTER = { kinds: [0], authors: ["a".repeat(64)] };

function event(id: string, created_at = 0): NostrEvent {
  // By the filter's author, of its kind: what a relay that answers the REQ honestly sends.
  return { id, created_at, kind: 0, pubkey: "a".repeat(64), tags: [], content: "", sig: "s" } as NostrEvent;
}

/**
 * A relay stream under the test's control, that reports its own teardown.
 *
 * It applies `timeout({ first })` exactly as `RelayGroup.request` does, because
 * `requestOne` leans on the pool for its deadline — a fake that skipped it would
 * be gentler than reality and would let a hang pass as green.
 */
function controllable() {
  const subject = new Subject<NostrEvent>();
  const torndown = { count: 0 };
  const source = new Observable<NostrEvent>((subscriber) => {
    const inner = subject.subscribe(subscriber);
    return () => {
      torndown.count++;
      inner.unsubscribe();
    };
  });
  request.mockImplementation((_relays, _filter, opts) =>
    source.pipe(timeout({ first: (opts as { timeout?: number })?.timeout ?? 30_000 })),
  );
  return { subject, torndown };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
});
afterEach(() => vi.useRealTimers());

describe("a request that no relay answers", () => {
  it("tears the subscription down instead of leaving the REQ open", async () => {
    const { torndown } = controllable();

    const pending = requestOne(RELAYS, FILTER, 1000);
    await vi.advanceTimersByTimeAsync(2000);

    // the pool's own `timeout` errors the stream, which unsubscribes it
    await expect(pending).resolves.toBeUndefined();
    expect(torndown.count).toBe(1);
  });

  it("hands the pool the deadline and the store, rather than racing a timer", () => {
    controllable();

    void requestOne(RELAYS, FILTER, 1000);

    expect(request).toHaveBeenCalledWith(RELAYS, FILTER, expect.objectContaining({ timeout: 1000 }));
    expect(request.mock.calls[0][2]).toHaveProperty("eventStore");
  });
});

describe("asking for one event", () => {
  it("takes the first answer and closes the request", async () => {
    const { subject, torndown } = controllable();

    const pending = requestOne(RELAYS, FILTER, 1000);
    subject.next(event("first"));

    await expect(pending).resolves.toMatchObject({ id: "first" });
    expect(torndown.count).toBe(1);
  });
});

describe("asking for the newest event", () => {
  it("waits out the window and picks the newest, not the fastest", async () => {
    const { subject } = controllable();

    const pending = requestNewest(RELAYS, FILTER, 1000);
    subject.next(event("stale", 100));
    subject.next(event("fresh", 200));
    subject.next(event("older", 150));
    await vi.advanceTimersByTimeAsync(1000);

    await expect(pending).resolves.toMatchObject({ id: "fresh" });
  });

  it("breaks a created_at tie the way NIP-01 does", async () => {
    const { subject } = controllable();

    const pending = requestNewest(RELAYS, FILTER, 1000);
    subject.next(event("bbbb", 100));
    subject.next(event("aaaa", 100));
    await vi.advanceTimersByTimeAsync(1000);

    await expect(pending).resolves.toMatchObject({ id: "aaaa" });
  });

  it("keeps what arrived when the window closes, rather than losing it", async () => {
    const { subject, torndown } = controllable();

    const pending = requestNewest(RELAYS, FILTER, 1000);
    subject.next(event("arrived", 100));
    await vi.advanceTimersByTimeAsync(5000); // relays never EOSE

    await expect(pending).resolves.toMatchObject({ id: "arrived" });
    expect(torndown.count).toBe(1);
  });

  it("is undefined when nothing answers", async () => {
    controllable();

    const pending = requestNewest(RELAYS, FILTER, 1000);
    await vi.advanceTimersByTimeAsync(2000);

    await expect(pending).resolves.toBeUndefined();
  });
});

/**
 * The untrusted variant exists for user-typed relays: nothing it receives may
 * enter the shared store unverified, and a connection failure must be
 * distinguishable from an empty result.
 */
describe("asking an untrusted relay for the newest event", () => {
  it("never hands the pool the shared event store", () => {
    const { subject } = controllable();

    // Settled deliberately: without `catchError`, an abandoned call would
    // reject later and leak an unhandled rejection into whichever test is
    // advancing the clock by then.
    void requestNewestRaw(RELAYS, FILTER, 1000).catch(() => {});
    subject.complete();

    expect(request.mock.calls[0][2]).not.toHaveProperty("eventStore");
  });

  it("rejects when the source errors, instead of reading it as not-found", async () => {
    const { subject } = controllable();

    const pending = requestNewestRaw(RELAYS, FILTER, 1000);
    // handler first, trigger second — a rejection must never sit unobserved
    const rejected = expect(pending).rejects.toThrow("connection refused");
    subject.error(new Error("connection refused"));

    await rejected;
  });

  it("still picks the newest, and tears down at the collection cap", async () => {
    const { subject, torndown } = controllable();

    const pending = requestNewestRaw(RELAYS, FILTER, 1000);
    subject.next(event("stale", 100));
    subject.next(event("fresh", 200));
    await vi.advanceTimersByTimeAsync(2000); // dribbling relay, never EOSEs — the cap closes it

    await expect(pending).resolves.toMatchObject({ id: "fresh" });
    expect(torndown.count).toBe(1);
  });

  it("reads a relay that never answers as a rejection, not as not-found", async () => {
    controllable();

    const pending = requestNewestRaw(RELAYS, FILTER, 1000);
    // handler attached BEFORE the clock moves, so the rejection is observed
    // the moment the pool's `timeout` fires — before the 2× collection cap
    const rejected = expect(pending).rejects.toThrow();
    await vi.advanceTimersByTimeAsync(1000);

    await rejected;
  });

  it("resolves undefined when the relay answers EOSE with nothing", async () => {
    const { subject } = controllable();

    const pending = requestNewestRaw(RELAYS, FILTER, 1000);
    subject.complete();

    await expect(pending).resolves.toBeUndefined();
  });
});

describe("asking for everything", () => {
  it("de-dupes by id across relays", async () => {
    const { subject } = controllable();

    const pending = requestAll(RELAYS, FILTER, 1000);
    subject.next(event("one"));
    subject.next(event("two"));
    subject.next(event("one")); // the second relay's copy
    await vi.advanceTimersByTimeAsync(1000);

    await expect(pending).resolves.toHaveLength(2);
  });

  it("stops early once the caller has what it asked for", async () => {
    const { subject, torndown } = controllable();

    const pending = requestAll(RELAYS, FILTER, 60_000, { enough: (c) => c.size >= 2 });
    subject.next(event("one"));
    subject.next(event("two"));

    // resolves without anyone advancing the clock to the deadline
    await expect(pending).resolves.toHaveLength(2);
    expect(torndown.count).toBe(1);
  });

  it("returns what it collected when the window closes", async () => {
    const { subject } = controllable();

    const pending = requestAll(RELAYS, FILTER, 1000, { enough: (c) => c.size >= 99 });
    subject.next(event("one"));
    await vi.advanceTimersByTimeAsync(1000);

    await expect(pending).resolves.toHaveLength(1);
  });

  // An event page's relay leg, once the search relay already had the event.
  it("stops when told to, keeping what arrived and closing the REQ", async () => {
    const { subject, torndown } = controllable();
    const stop = new Subject<void>();

    const pending = requestAll(RELAYS, FILTER, 60_000, { stop });
    subject.next(event("one"));
    stop.next();

    await expect(pending).resolves.toHaveLength(1);
    expect(torndown.count).toBe(1);
  });

  it("is empty when nothing answers", async () => {
    controllable();

    const pending = requestAll(RELAYS, FILTER, 1000);
    await vi.advanceTimersByTimeAsync(2000);

    await expect(pending).resolves.toEqual([]);
  });
});

/**
 * The fourth shape, and the reason it exists: every other read here treats a
 * relay that never answered and a relay that answered with nothing as the same
 * empty result. For "does this key have a follow list?" those are opposite
 * answers — one is "we don't know", the other is proof (issue #72).
 *
 * Only the pool's message stream carries the difference: EOSE says a relay
 * answered, ERROR says it couldn't be reached.
 */
function messages() {
  const subject = new Subject<{ type: string; from: string; [k: string]: unknown }>();
  const torndown = { count: 0 };
  const source = new Observable<{ type: string; from: string }>((subscriber) => {
    const inner = subject.subscribe(subscriber);
    return () => {
      torndown.count++;
      inner.unsubscribe();
    };
  });
  req.mockImplementation(() => source);
  return { subject, torndown };
}

const eose = (from: string) => ({ type: "EOSE", from });
const failed = (from: string) => ({ type: "ERROR", from });
const arrived = (from: string, ev: NostrEvent) => ({ type: "EVENT", from, id: "sub", event: ev });

describe("asking the newest, and who answered", () => {
  it("counts the relays that answered, and leaves out the ones that couldn't", async () => {
    const { subject } = messages();

    const pending = requestNewestWithReach(RELAYS, FILTER, 1000);
    subject.next(eose("wss://one"));
    subject.next(failed("wss://two"));
    await vi.advanceTimersByTimeAsync(0);

    await expect(pending).resolves.toMatchObject({
      reach: { answered: [REACHED[0]], asked: REACHED },
    });
  });

  it("is the same relay however it is spelled", async () => {
    const { subject } = messages();

    const pending = requestNewestWithReach(["wss://One/"], FILTER, 1000);
    subject.next(eose("wss://one"));
    await vi.advanceTimersByTimeAsync(0);

    const { reach } = await pending;
    expect(reach.answered).toHaveLength(1);
  });

  it("nobody answering is not the same as nobody having it", async () => {
    const { subject } = messages();

    const pending = requestNewestWithReach(RELAYS, FILTER, 1000);
    subject.next(failed("wss://one"));
    subject.next(failed("wss://two"));
    await vi.advanceTimersByTimeAsync(0);

    await expect(pending).resolves.toMatchObject({ newest: undefined, reach: { answered: [] } });
  });

  it("still picks the newest across the answers", async () => {
    const { subject } = messages();

    const pending = requestNewestWithReach(RELAYS, FILTER, 1000);
    subject.next(arrived("wss://one", event("older", 10)));
    subject.next(arrived("wss://two", event("newer", 20)));
    subject.next(eose("wss://one"));
    subject.next(eose("wss://two"));
    await vi.advanceTimersByTimeAsync(0);

    const { newest } = await pending;
    expect(newest?.id).toBe("newer");
  });

  it("a copy the store refuses (a bad signature) never wins, however new it claims to be", async () => {
    const { subject } = messages();
    // EventStore.add answers null for an event whose signature fails.
    storeAdd.mockImplementation((e: unknown) => ((e as NostrEvent).sig === "forged" ? null : e) as never);

    const pending = requestNewestWithReach(RELAYS, FILTER, 1000);
    subject.next(arrived("wss://one", event("real", 10)));
    subject.next(arrived("wss://two", { ...event("forged", 99), sig: "forged" }));
    subject.next(eose("wss://one"));
    subject.next(eose("wss://two"));
    await vi.advanceTimersByTimeAsync(0);

    const { newest, sentBy } = await pending;
    expect(newest?.id).toBe("real");
    expect(sentBy).not.toHaveProperty("forged");
    storeAdd.mockImplementation((e: unknown) => e);
  });

  it("a validly signed event the filter didn't ask for never wins: another author, another kind", async () => {
    const { subject } = messages();

    const pending = requestNewestWithReach(RELAYS, FILTER, 1000);
    subject.next(arrived("wss://one", event("real", 10)));
    // A relay that answers with someone else's newer event, or another kind of the author's.
    subject.next(arrived("wss://two", { ...event("stranger", 99), pubkey: "b".repeat(64) }));
    subject.next(arrived("wss://two", { ...event("other-kind", 98), kind: 3 }));
    subject.next(eose("wss://one"));
    subject.next(eose("wss://two"));
    await vi.advanceTimersByTimeAsync(0);

    const { newest, sentBy } = await pending;
    expect(newest?.id).toBe("real");
    expect(sentBy).not.toHaveProperty("stranger");
    expect(sentBy).not.toHaveProperty("other-kind");
  });

  // The store said no (a bad signature, a deleted event): the read must not
  // take the relay's copy anyway. It used to fall back to it.
  it("never takes an event the store refused as the newest", async () => {
    const { subject } = messages();
    storeAdd.mockImplementationOnce(() => null as never);

    const pending = requestNewestWithReach(RELAYS, FILTER, 1000);
    subject.next(arrived("wss://one", event("forged", 99)));
    subject.next(arrived("wss://two", event("genuine", 20)));
    subject.next(eose("wss://one"));
    subject.next(eose("wss://two"));
    await vi.advanceTimersByTimeAsync(0);

    const { newest } = await pending;
    expect(newest?.id).toBe("genuine");
  });

  it("answers as soon as every relay is accounted for, without waiting out the window", async () => {
    const { subject, torndown } = messages();

    const pending = requestNewestWithReach(RELAYS, FILTER, 60_000);
    subject.next(eose("wss://one"));
    subject.next(eose("wss://two"));
    await vi.advanceTimersByTimeAsync(0);

    await expect(pending).resolves.toMatchObject({ reach: { answered: REACHED } });
    expect(torndown.count).toBe(1);
  });

  it("gives up at the deadline, closing the REQ behind it", async () => {
    const { torndown } = messages();

    const pending = requestNewestWithReach(RELAYS, FILTER, 1000);
    await vi.advanceTimersByTimeAsync(1000);

    await expect(pending).resolves.toMatchObject({ reach: { answered: [] } });
    expect(torndown.count).toBe(1);
  });

  describe("settled by the author's own relays", () => {
    const OWN = "wss://own";
    const FLOOR = "wss://floor";

    it("answers once the author's relays are done, while a fallback relay is still silent", async () => {
      const { subject, torndown } = messages();

      let settled = false;
      const pending = requestNewestWithReach([OWN, FLOOR], FILTER, 60_000, { settleOn: [OWN] }).then((r) => {
        settled = true;
        return r;
      });
      subject.next(eose(OWN));
      await vi.advanceTimersByTimeAsync(0);

      expect(settled).toBe(true);
      await expect(pending).resolves.toMatchObject({ newest: undefined, reach: { answered: ["wss://own/"] } });
      // The fallback is still being asked.
      expect(torndown.count).toBe(0);
    });

    it("keeps the fallback's late copy coming: it lands in the store, then the REQ closes", async () => {
      const { subject, torndown } = messages();

      const pending = requestNewestWithReach([OWN, FLOOR], FILTER, 60_000, { settleOn: [OWN] });
      subject.next(eose(OWN));
      await vi.advanceTimersByTimeAsync(0);
      await pending;

      storeAdd.mockClear();
      const late = event("late", 30);
      subject.next(arrived(FLOOR, late));
      subject.next(eose(FLOOR));
      await vi.advanceTimersByTimeAsync(0);

      expect(storeAdd).toHaveBeenCalledWith(late);
      expect(torndown.count).toBe(1);
    });

    it("still waits for an author's relay that hasn't answered", async () => {
      const { subject } = messages();

      let settled = false;
      void requestNewestWithReach([OWN, FLOOR], FILTER, 60_000, { settleOn: [OWN] }).then(() => {
        settled = true;
      });
      subject.next(eose(FLOOR));
      await vi.advanceTimersByTimeAsync(0);

      expect(settled).toBe(false);
      subject.next(failed(OWN));
      await vi.advanceTimersByTimeAsync(0);
      expect(settled).toBe(true);
    });

    it("with none of the author's relays asked, every relay decides as before", async () => {
      const { subject } = messages();

      let settled = false;
      void requestNewestWithReach([OWN, FLOOR], FILTER, 60_000, { settleOn: [] }).then(() => {
        settled = true;
      });
      subject.next(eose(OWN));
      await vi.advanceTimersByTimeAsync(0);
      expect(settled).toBe(false);
      subject.next(eose(FLOOR));
      await vi.advanceTimersByTimeAsync(0);
      expect(settled).toBe(true);
    });
  });

  describe("settled once enough relays answered", () => {
    const FOUR = ["wss://one", "wss://two", "wss://three", "wss://four"];

    it("waits the grace for the rest once enough answered, then answers without the silent one", async () => {
      const { subject, torndown } = messages();

      let settled = false;
      const pending = requestNewestWithReach(FOUR, FILTER, 60_000, { enough: 2, graceMs: 1000 }).then((r) => {
        settled = true;
        return r;
      });
      subject.next(eose("wss://one"));
      subject.next(eose("wss://two"));
      await vi.advanceTimersByTimeAsync(999);
      expect(settled).toBe(false);
      await vi.advanceTimersByTimeAsync(1);

      expect(settled).toBe(true);
      await expect(pending).resolves.toMatchObject({ reach: { answered: ["wss://one/", "wss://two/"] } });
      // The two still out are asked on, in the background.
      expect(torndown.count).toBe(0);
    });

    it("takes a relay that answers within the grace, and settles as soon as every one is done", async () => {
      const { subject } = messages();

      let settled = false;
      const pending = requestNewestWithReach(FOUR, FILTER, 60_000, { enough: 2, graceMs: 1000 }).then((r) => {
        settled = true;
        return r;
      });
      subject.next(eose("wss://one"));
      subject.next(eose("wss://two"));
      await vi.advanceTimersByTimeAsync(300);
      subject.next(arrived("wss://three", event("newer", 9)));
      subject.next(eose("wss://three"));
      subject.next(failed("wss://four"));
      await vi.advanceTimersByTimeAsync(0);

      expect(settled).toBe(true);
      await expect(pending).resolves.toMatchObject({
        newest: { id: "newer" },
        reach: { answered: ["wss://one/", "wss://two/", "wss://three/"] },
      });
    });

    it("doesn't start the grace on relays that failed: only answers count", async () => {
      const { subject } = messages();

      let settled = false;
      void requestNewestWithReach(FOUR, FILTER, 60_000, { enough: 2, graceMs: 1000 }).then(() => {
        settled = true;
      });
      subject.next(eose("wss://one"));
      subject.next(failed("wss://two"));
      await vi.advanceTimersByTimeAsync(5000);
      expect(settled).toBe(false);
    });
  });

  it("feeds the shared store like every other read", async () => {
    const { subject } = messages();

    const pending = requestNewestWithReach(RELAYS, FILTER, 1000);
    subject.next(arrived("wss://one", event("kept", 5)));
    subject.next(eose("wss://one"));
    subject.next(eose("wss://two"));
    await vi.advanceTimersByTimeAsync(0);
    await pending;

    expect(storeAdd).toHaveBeenCalledWith(expect.objectContaining({ id: "kept" }));
  });
});

describe("asking for everything, and who answered", () => {
  it("gathers every event once, and counts the relays that answered", async () => {
    const { subject } = messages();
    const pending = requestAllWithReach(RELAYS, FILTER, 1000);
    subject.next(arrived("wss://one", event("x")));
    subject.next(arrived("wss://two", event("x")));
    subject.next(arrived("wss://two", event("y")));
    subject.next(eose("wss://one"));
    subject.next(eose("wss://two"));
    await vi.advanceTimersByTimeAsync(0);
    const { events, reach } = await pending;
    expect(events.map((e) => e.id).sort()).toEqual(["x", "y"]);
    expect(reach).toEqual({ asked: REACHED, answered: REACHED });
  });

  it("nobody answering is an empty read with no one answered, not proof of none", async () => {
    const { subject } = messages();
    const pending = requestAllWithReach(RELAYS, FILTER, 1000);
    subject.next(failed("wss://one"));
    await vi.advanceTimersByTimeAsync(1000);
    await expect(pending).resolves.toEqual({ events: [], reach: { asked: REACHED, answered: [] } });
  });

  it("keeps only what the filter asked for and the store took", async () => {
    const { subject } = messages();
    storeAdd.mockImplementationOnce(() => null);
    const pending = requestAllWithReach(["wss://one"], FILTER, 1000);
    subject.next(arrived("wss://one", event("refused")));
    subject.next(arrived("wss://one", { ...event("other"), kind: 1 }));
    subject.next(arrived("wss://one", event("kept")));
    subject.next(eose("wss://one"));
    await vi.advanceTimersByTimeAsync(0);
    expect((await pending).events.map((e) => e.id)).toEqual(["kept"]);
  });
});
