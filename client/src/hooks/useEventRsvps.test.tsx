import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import type { EventRsvps, fetchEventRsvps } from "@/services/search";

const fetchMock = vi.fn<typeof fetchEventRsvps>(
  async (addresses) => new Map(addresses.map((a) => [a, { going: 1, faces: [], people: [] }])),
);
vi.mock("@/services/search", () => ({ fetchEventRsvps: (addresses: string[]) => fetchMock(addresses) }));

import { __resetAsks } from "@/lib/askOnce";
import { RSVP_SETTLE_MS, useEventRsvps } from "./useEventRsvps";

describe("useEventRsvps", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    __resetAsks();
    fetchMock.mockClear();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("asks once for the list a burst of results settles on", async () => {
    const { result, rerender } = renderHook(({ addrs }) => useEventRsvps(addrs), {
      initialProps: { addrs: ["31923:a:1"] },
    });
    rerender({ addrs: ["31923:a:1", "31923:b:2"] });
    rerender({ addrs: ["31923:a:1", "31923:b:2", "31923:c:3"] });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(RSVP_SETTLE_MS);
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(["31923:a:1", "31923:b:2", "31923:c:3"]);
    expect(result.current.get("31923:c:3")?.going).toBe(1);
  });

  // A "More" page adds events: only they are asked, and the earlier answers stay.
  it("asks only for the events a new page adds, and keeps what it had", async () => {
    const { result, rerender } = renderHook(({ addrs }) => useEventRsvps(addrs), {
      initialProps: { addrs: ["31923:a:1", "31923:b:2"] },
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(RSVP_SETTLE_MS);
    });
    rerender({ addrs: ["31923:a:1", "31923:b:2", "31923:c:3"] });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(RSVP_SETTLE_MS);
    });
    expect(fetchMock.mock.calls.map((c) => c[0])).toEqual([["31923:a:1", "31923:b:2"], ["31923:c:3"]]);
    expect([...result.current.keys()].sort()).toEqual(["31923:a:1", "31923:b:2", "31923:c:3"]);
  });

  it("asks nothing for no events, and clears what it held", async () => {
    const { result, rerender } = renderHook(({ addrs }) => useEventRsvps(addrs), {
      initialProps: { addrs: ["31923:a:1"] },
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(RSVP_SETTLE_MS);
    });
    rerender({ addrs: [] });
    expect(result.current.size).toBe(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("drops an answer for a list it has moved on from", async () => {
    let resolveOld: (m: Map<string, EventRsvps>) => void = () => {};
    fetchMock.mockImplementationOnce(() => new Promise((r) => (resolveOld = r)));
    const { result, rerender } = renderHook(({ addrs }) => useEventRsvps(addrs), {
      initialProps: { addrs: ["31923:old:1"] },
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(RSVP_SETTLE_MS);
    });
    rerender({ addrs: [] });
    await act(async () => {
      resolveOld(new Map([["31923:old:1", { going: 9, faces: [], people: [] }]]));
    });
    expect(result.current.size).toBe(0);
  });

  it("shows what it found on the way back to the results, and asks only for the rest", async () => {
    const settle = () => act(() => vi.advanceTimersByTimeAsync(RSVP_SETTLE_MS));
    const first = renderHook(() => useEventRsvps(["31923:a:1", "31923:b:2"]));
    await settle();
    first.unmount();
    const { result } = renderHook(() => useEventRsvps(["31923:a:1", "31923:b:2", "31923:c:3"]));
    expect([...result.current.keys()]).toEqual(["31923:a:1", "31923:b:2"]);
    await settle();
    expect(fetchMock.mock.calls.map((c) => c[0])).toEqual([["31923:a:1", "31923:b:2"], ["31923:c:3"]]);
    expect(result.current.size).toBe(3);
  });

  it("asks again on the way back when nothing came the first time", async () => {
    fetchMock.mockResolvedValueOnce(new Map());
    const first = renderHook(() => useEventRsvps(["31923:a:1"]));
    await act(() => vi.advanceTimersByTimeAsync(RSVP_SETTLE_MS));
    first.unmount();
    await vi.advanceTimersByTimeAsync(31_000);
    const { result } = renderHook(() => useEventRsvps(["31923:a:1"]));
    await act(() => vi.advanceTimersByTimeAsync(RSVP_SETTLE_MS));
    expect(result.current.size).toBe(1);
  });
});
