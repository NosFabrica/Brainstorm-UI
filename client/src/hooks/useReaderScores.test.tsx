// @vitest-environment jsdom
/** Whose scores sort the reader's notifications: their own, the house's until they have some. */
import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { markOwnScores } from "@/lib/ownScores";
import { accountChanged } from "@/lib/accountScoped";
import { __resetReaderScores, refreshReaderScores } from "@/services/readerScores";
import { useReaderScores } from "./useReaderScores";

const [ME, ANA, RUI, SPAM] = ["0", "a", "b", "c"].map((c) => c.repeat(64));
const h = vi.hoisted(() => ({
  mine: vi.fn(),
  house: vi.fn(),
  status: { hasScores: false, isLoading: false },
  session: true,
}));
vi.mock("@/hooks/useHasSession", () => ({ useHasSession: () => h.session }));
vi.mock("@/services/api", () => ({ apiClient: { getMyTrustSignals: h.mine, getTrustSignals: h.house } }));
vi.mock("@/hooks/useScoringStatus", () => ({ useScoringStatus: () => h.status }));

const scores = (people: string[]) =>
  renderHook(({ who }) => useReaderScores(ME, who), { initialProps: { who: people } });

beforeEach(() => {
  localStorage.clear();
  __resetReaderScores();
  h.session = true;
  h.status = { hasScores: false, isLoading: false };
  h.mine.mockReset().mockResolvedValue(new Map([[ANA, { influence: 0.3, flagged: false }]]));
  h.house.mockReset().mockResolvedValue(new Map([[ANA, { influence: 0.9, flagged: false }]]));
});

describe("useReaderScores", () => {
  it("reads their own scores once they have some, and an account theirs doesn't rate is unrated", async () => {
    markOwnScores(ME);
    const { result } = scores([RUI, ANA]);
    expect(result.current(ANA)).toBeUndefined();
    await waitFor(() => expect(result.current(ANA)).toBe(0.3));
    expect(result.current(RUI)).toBeNull();
    expect(h.house).not.toHaveBeenCalled();
  });

  it("reads the house's until then", async () => {
    const { result } = scores([ANA]);
    await waitFor(() => expect(result.current(ANA)).toBe(0.9));
    expect(h.mine).not.toHaveBeenCalled();
  });

  it("asks nobody before it is known which", async () => {
    h.status = { hasScores: false, isLoading: true };
    const { result, rerender } = scores([ANA]);
    expect(result.current(ANA)).toBeUndefined();
    expect(h.house).not.toHaveBeenCalled();
    h.status = { hasScores: true, isLoading: false };
    rerender({ who: [ANA] });
    await waitFor(() => expect(result.current(ANA)).toBe(0.3));
    expect(h.house).not.toHaveBeenCalled();
  });

  it("counts a flagged account's score for nothing", async () => {
    h.house.mockResolvedValue(new Map([[SPAM, { influence: 0.4, flagged: true }]]));
    const { result } = scores([SPAM]);
    await waitFor(() => expect(result.current(SPAM)).toBeNull());
  });

  it("leaves nobody waiting when the server can't be reached", async () => {
    h.house.mockResolvedValue(null);
    const { result } = scores([ANA]);
    await waitFor(() => expect(result.current(ANA)).toBeNull());
  });

  it("keeps those already placed while someone new is asked about", async () => {
    const { result, rerender } = scores([ANA]);
    await waitFor(() => expect(result.current(ANA)).toBe(0.9));
    h.house.mockReturnValue(new Promise(() => {}));
    rerender({ who: [ANA, RUI] });
    expect(result.current(ANA)).toBe(0.9);
    expect(result.current(RUI)).toBeUndefined();
  });

  it("doesn't unsettle those already placed when asking about someone new fails", async () => {
    const { result, rerender } = scores([ANA]);
    await waitFor(() => expect(result.current(ANA)).toBe(0.9));
    h.house.mockResolvedValue(null);
    rerender({ who: [ANA, RUI] });
    await waitFor(() => expect(result.current(RUI)).toBeNull());
    expect(result.current(ANA)).toBe(0.9);
  });

  it("asks only about whoever is new", async () => {
    const { result, rerender } = scores([ANA]);
    await waitFor(() => expect(result.current(ANA)).toBe(0.9));
    rerender({ who: [ANA, RUI] });
    await waitFor(() => expect(result.current(RUI)).toBeNull());
    expect(h.house.mock.calls.map(([who]) => who)).toEqual([[ANA], [RUI]]);
  });

  it("asks again a minute after a failure, everyone staying where they are until it answers", async () => {
    vi.useFakeTimers();
    try {
      h.house.mockResolvedValueOnce(null);
      const { result } = scores([ANA]);
      await act(() => vi.advanceTimersByTimeAsync(100));
      expect(result.current(ANA)).toBeNull();
      await act(() => vi.advanceTimersByTimeAsync(60_010));
      expect(result.current(ANA)).toBeNull();
      await act(() => vi.advanceTimersByTimeAsync(100));
      expect(result.current(ANA)).toBe(0.9);
    } finally {
      vi.useRealTimers();
    }
  });

  it("asks again after a calculation, the old scores standing meanwhile", async () => {
    markOwnScores(ME);
    const { result } = scores([ANA]);
    await waitFor(() => expect(result.current(ANA)).toBe(0.3));
    h.mine.mockResolvedValue(new Map([[ANA, { influence: 0.01, flagged: false }]]));
    act(() => refreshReaderScores());
    expect(result.current(ANA)).toBe(0.3);
    await waitFor(() => expect(result.current(ANA)).toBe(0.01));
  });

  it("keeps nothing of the last account's scores", async () => {
    markOwnScores(ME);
    const { result } = scores([ANA]);
    await waitFor(() => expect(result.current(ANA)).toBe(0.3));
    h.mine.mockResolvedValue(new Map([[ANA, { influence: 0.7, flagged: false }]]));
    act(() => accountChanged());
    expect(result.current(ANA)).toBeUndefined();
    await waitFor(() => expect(result.current(ANA)).toBe(0.7));
  });

  it("never takes the house's answer for theirs while there is no session", async () => {
    markOwnScores(ME);
    h.session = false;
    const { result, rerender } = scores([ANA]);
    await waitFor(() => expect(result.current(ANA)).toBe(0.9));
    expect(h.mine).not.toHaveBeenCalled();
    h.session = true;
    rerender({ who: [ANA] });
    await waitFor(() => expect(result.current(ANA)).toBe(0.3));
  });
});
