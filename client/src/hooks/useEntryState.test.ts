// @vitest-environment jsdom
/** How a list is looked at belongs to the history entry it is looked at on. */
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { __resetScrollRestore, trackScroll } from "@/lib/scrollRestore";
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

it("follows a page that stays mounted from one address to the next, and back", () => {
  const stop = trackScroll();
  const move = (how: "pushState" | "popstate", state: unknown, path: string) => {
    if (how === "pushState") window.history.pushState(state, "", path);
    else window.history.replaceState(state, "", path);
    window.dispatchEvent(new Event(how));
  };
  const one = open();
  const plain = window.history.state;
  move("pushState", null, "/t/a");
  one.rerender();
  act(() => one.result.current[1]("asc"));
  settle();
  const a = window.history.state;

  // The next one opens as the reader has it, and says so to whoever comes back to it.
  move("pushState", null, "/t/b");
  one.rerender();
  expect(one.result.current[0]).toBe("asc");
  settle();
  const other = open();
  expect(other.result.current[0]).toBe("asc");
  other.unmount();
  act(() => one.result.current[1]("desc"));
  settle();

  move("popstate", a, "/t/a");
  one.rerender();
  expect(one.result.current[0]).toBe("asc");
  // One left as it opened comes back so.
  move("popstate", plain, "/network");
  one.rerender();
  expect(one.result.current[0]).toBe("desc");
  stop();
  __resetScrollRestore();
});
