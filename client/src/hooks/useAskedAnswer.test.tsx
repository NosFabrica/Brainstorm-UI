// @vitest-environment jsdom
/** A relay's answer kept for the way back: shown at once, asked for again only when its window passes. */
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { __resetAsks } from "@/lib/askOnce";
import { useAskedAnswer } from "./useAskedAnswer";

beforeEach(() => __resetAsks());
afterEach(() => vi.useRealTimers());

describe("useAskedAnswer", () => {
  it("has the answer on the first render of a return visit, and asks nothing", async () => {
    const ask = vi.fn(async () => new Map([["a", 1]]));
    const first = renderHook(() => useAskedAnswer("k", ask));
    expect(first.result.current).toBeUndefined();
    await waitFor(() => expect(first.result.current?.get("a")).toBe(1));
    first.unmount();
    const renders: unknown[] = [];
    renderHook(() => renders.push(useAskedAnswer("k", ask)?.get("a")));
    expect(renders[0]).toBe(1);
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it("asks again half a minute after an empty answer, and at once after a failed one", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const ask = vi.fn(async (): Promise<Map<string, number> | null> => new Map());
    const visit = async () => {
      const view = renderHook(() => useAskedAnswer("k", ask));
      await act(async () => {});
      expect(view.result.current).toBeUndefined();
      view.unmount();
    };
    await visit();
    await visit();
    expect(ask).toHaveBeenCalledTimes(1);
    vi.setSystemTime(Date.now() + 31_000);
    ask.mockRejectedValueOnce(new Error("relay down"));
    await visit();
    await visit();
    expect(ask).toHaveBeenCalledTimes(3);
  });

  it("answers only for the key asked", async () => {
    const { result, rerender } = renderHook(({ k }) => useAskedAnswer(k, async () => [k]), {
      initialProps: { k: "one" as string | null },
    });
    await waitFor(() => expect(result.current).toEqual(["one"]));
    rerender({ k: "two" });
    expect(result.current).toBeUndefined();
    await waitFor(() => expect(result.current).toEqual(["two"]));
    rerender({ k: null });
    expect(result.current).toBeUndefined();
  });
});
