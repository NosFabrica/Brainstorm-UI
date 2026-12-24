/** The side socket as a search's own, and the search's own socket when the side one can't answer. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Subject } from "rxjs";
import { RelayClosedError, type RelayReqMessage } from "applesauce-relay";

const release = vi.fn();
const socket = () => ({ connected: true, lastMessageAt: 0, asks: [] as Subject<RelayReqMessage>[] });
let side: ReturnType<typeof socket> | null;
const main = socket();
const req = (s: ReturnType<typeof socket>) => () => {
  const subject = new Subject<RelayReqMessage>();
  s.asks.push(subject);
  return subject;
};
vi.mock("@/lib/searchRelay", () => ({
  leaseSideSearchRelay: () => side && { relay: Object.assign(side, { req: req(side) }), release },
}));

import { SIDE_PATIENCE_MS, besideSearch } from "./sideSocket";

const event = (id: string) => ({ type: "EVENT", from: "x", id: "s", event: { id } }) as unknown as RelayReqMessage;
const got: string[] = [];
const errors: unknown[] = [];
const ask = () =>
  besideSearch(Object.assign(main, { req: req(main) }))
    .req({ kinds: [1] })
    .subscribe({
      next: (m) => got.push(m.type === "EVENT" ? m.event.id : m.type),
      error: (e: unknown) => errors.push(e),
    });

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  side = socket();
  main.asks.length = 0;
  got.length = 0;
  errors.length = 0;
});
afterEach(() => vi.useRealTimers());

describe("besideSearch", () => {
  it("asks the side socket alone while it answers, and gives the lease back at the end", () => {
    const sub = ask();
    side!.asks[0].next(event("a"));
    vi.advanceTimersByTime(SIDE_PATIENCE_MS * 2);
    expect(got).toEqual(["a"]);
    expect(main.asks).toHaveLength(0);
    expect(release).not.toHaveBeenCalled();
    sub.unsubscribe();
    expect(release).toHaveBeenCalledTimes(1);
  });

  it("asks the search's own socket when the side one stays silent", () => {
    ask();
    vi.advanceTimersByTime(SIDE_PATIENCE_MS);
    expect(main.asks).toHaveLength(1);
    expect(release).toHaveBeenCalledTimes(1);
    main.asks[0].next(event("b"));
    side!.asks[0].next(event("late"));
    expect(got).toEqual(["b"]);
  });

  it("waits on a side socket that is talking: its answer is only queued", () => {
    ask();
    vi.advanceTimersByTime(1000);
    side!.lastMessageAt = Date.now();
    vi.advanceTimersByTime(SIDE_PATIENCE_MS);
    expect(main.asks).toHaveLength(0);
  });

  it("asks the search's own socket when the side one refuses, or drops after answering", () => {
    ask();
    side!.asks[0].error(new RelayClosedError("s", "rate-limited: slow down"));
    expect(main.asks).toHaveLength(1);
    ask();
    side!.asks[1].next(event("a"));
    side!.asks[1].error(new Error("socket gone"));
    expect(main.asks).toHaveLength(2);
    expect(errors).toEqual([]);
  });

  it("passes on what the search's own socket says of a failure", () => {
    side = null;
    ask();
    main.asks[0].error(new Error("socket gone"));
    expect(errors).toHaveLength(1);
  });
});
