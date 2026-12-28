/** A tab's search started while its button is pointed at, and handed over when the tab opens. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SearchParams, SearchSnapshot } from "@/services/search";

interface Stream {
  params: SearchParams;
  say: (s: Partial<SearchSnapshot>) => void;
  stop: ReturnType<typeof vi.fn>;
}
const streams: Stream[] = [];
vi.mock("@/services/search", () => ({
  searchStream: (_q: string, params: SearchParams, cb: (s: SearchSnapshot) => void) => {
    const stop = vi.fn();
    streams.push({ params, say: (s) => cb({ hits: [], eose: false, timeMs: null, error: null, ...s }), stop });
    return stop;
  },
}));

import { KEPT_MS, dropAhead, startAhead, takeAhead } from "./ahead";

const LENS: SearchParams = { tab: "notes", pov: "nosfabrica" };
const hits = [{ event: { id: "n" } }] as never;

beforeEach(() => {
  vi.useFakeTimers();
  dropAhead();
  streams.length = 0;
});
afterEach(() => vi.useRealTimers());

describe("a tab's search, started ahead", () => {
  it("goes out beside the page's own, once, and hands over what came and what comes", () => {
    startAhead("k", "bitcoin", LENS);
    startAhead("k", "bitcoin", LENS);
    expect(streams).toHaveLength(1);
    expect(streams[0].params.beside).toBe(true);
    streams[0].say({ hits });
    const seen = vi.fn();
    expect(takeAhead("k", seen)).toBe(streams[0].stop);
    expect(seen).toHaveBeenCalledTimes(1);
    streams[0].say({ hits, eose: true });
    expect(seen).toHaveBeenLastCalledWith(expect.objectContaining({ eose: true }));
    vi.advanceTimersByTime(KEPT_MS);
    expect(streams[0].stop).not.toHaveBeenCalled();
  });

  it("says nothing on handover when it has found nothing yet", () => {
    startAhead("k", "bitcoin", LENS);
    streams[0].say({});
    const seen = vi.fn();
    takeAhead("k", seen);
    expect(seen).not.toHaveBeenCalled();
  });

  it("is one at a time, and let go for another, for a different search, a failure, or left unopened", () => {
    startAhead("a", "bitcoin", LENS);
    startAhead("b", "bitcoin", LENS);
    expect(streams[0].stop).toHaveBeenCalledTimes(1);
    expect(takeAhead("c", vi.fn())).toBeNull();
    expect(streams[1].stop).toHaveBeenCalledTimes(1);

    startAhead("d", "bitcoin", LENS);
    streams[2].say({ error: "no" });
    expect(takeAhead("d", vi.fn())).toBeNull();

    startAhead("e", "bitcoin", LENS);
    vi.advanceTimersByTime(KEPT_MS);
    expect(streams[3].stop).toHaveBeenCalledTimes(1);
    expect(takeAhead("e", vi.fn())).toBeNull();
  });
});
