// @vitest-environment jsdom
/** How a list is looked at belongs to the history entry it is looked at on. */
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { trackHistoryEntry, historyDepth } from "@/lib/historyState";
import { useEntryState } from "./useEntryState";

const open = () => renderHook(() => useEntryState<"desc" | "asc">("order", () => "desc"));
const settle = () => act(() => void vi.advanceTimersByTime(200));

beforeEach(() => {
  vi.useFakeTimers();
  window.history.replaceState(null, "", "/network");
});
afterEach(() => vi.useRealTimers());

it("is found again by whoever comes back to the entry, and not on a new visit", () => {
  const first = open();
  act(() => first.result.current[1]("asc"));
  settle();
  first.unmount();
  const left = window.history.state;

  window.history.pushState(null, "", "/network");
  const anew = open();
  expect(anew.result.current[0]).toBe("desc");
  anew.unmount();

  window.history.replaceState(left, "", "/network");
  expect(open().result.current[0]).toBe("asc");
});

it("keeps what else is on the entry, and can go back to how it opened", () => {
  trackHistoryEntry();
  const { result } = open();
  act(() => result.current[1]("asc"));
  settle();
  act(() => result.current[1]("desc"));
  settle();
  expect(historyDepth()).toBe(0);
  expect(open().result.current[0]).toBe("desc");
});

it("writes once for a burst of changes, and nothing for a page left as it opened", () => {
  const written = vi.spyOn(window.history, "replaceState");
  const { result } = renderHook(() => useEntryState("find", () => ""));
  settle();
  expect(written).not.toHaveBeenCalled();
  for (const typed of ["l", "li", "lir", "lira"]) act(() => result.current[1](typed));
  settle();
  expect(written).toHaveBeenCalledOnce();
  written.mockRestore();
});

it("opens as new where the entry holds something else under its name", () => {
  window.history.replaceState({ bsPage: { order: 7 } }, "", "/network");
  expect(open().result.current[0]).toBe("desc");
});
