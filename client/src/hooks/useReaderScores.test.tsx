// @vitest-environment jsdom
/** Whose scores sort the reader's notifications: their own, the house's until they have some. */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { markOwnScores } from "@/lib/ownScores";
import { useReaderScores } from "./useReaderScores";

const [ME, ANA, RUI, SPAM] = ["0", "a", "b", "c"].map((c) => c.repeat(64));
const h = vi.hoisted(() => ({ mine: vi.fn(), house: vi.fn(), status: { isReady: false, isLoading: false } }));
vi.mock("@/services/api", () => ({ apiClient: { getMyTrustSignals: h.mine, getTrustSignals: h.house } }));
vi.mock("@/hooks/useScoringStatus", () => ({ useScoringStatus: () => h.status }));

const scores = (people: string[]) => {
  const client = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return renderHook(({ who }) => useReaderScores(ME, who), { wrapper, initialProps: { who: people } });
};

beforeEach(() => {
  localStorage.clear();
  h.status = { isReady: false, isLoading: false };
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
    h.status = { isReady: false, isLoading: true };
    const { result, rerender } = scores([ANA]);
    expect(result.current(ANA)).toBeUndefined();
    expect(h.house).not.toHaveBeenCalled();
    h.status = { isReady: true, isLoading: false };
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
});
