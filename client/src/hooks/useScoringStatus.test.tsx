/**
 * The status pill is the one poller of the reader's latest run, and the one
 * place a finished run refetches their own numbers. A run already finished
 * when the page loaded is not news: treating it as a transition refetched the
 * dashboard's reads on every visit.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement, type ReactNode } from "react";

const ME = "a".repeat(64);
const run = vi.fn<() => Promise<unknown>>();
const overview = vi.fn(async (..._a: unknown[]) => ({ data: { influence: 1 } }));

vi.mock("@/hooks/useActiveAccountDisplay", () => ({ useActiveAccountDisplay: () => ({ pubkey: ME }) }));
vi.mock("@/hooks/useHasSession", () => ({ useHasSession: () => true }));
vi.mock("@/accounts/signing", () => ({ activeAccount: () => ({ pubkey: ME }) }));
vi.mock("@/services/api", () => ({
  apiClient: {
    getGrapeRankResult: () => run(),
    getUserOverview: (...a: unknown[]) => overview(...a),
  },
}));

import { __resetScoringTransitions, useScoringStatus } from "./useScoringStatus";
import { grapeRankQueued } from "@/services/queries/graperank";
import { accountKey } from "@/lib/accountStorage";
import { hasOwnScores } from "@/lib/ownScores";

const envelope = (internal: string, ta = "waiting") => ({
  code: 200,
  data: { status: "success", internal_publication_status: internal, ta_status: ta },
});

const finishedNow = () => {
  const at = new Date().toISOString();
  return {
    code: 200,
    data: { ...envelope("success", "success").data, created_at: at, updated_at: at },
  };
};

let qc: QueryClient;
const wrapper = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client: qc }, children);

beforeEach(() => {
  __resetScoringTransitions();
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  run.mockReset();
  overview.mockClear();
  localStorage.clear();
});
afterEach(() => vi.useRealTimers());

describe("useScoringStatus", () => {
  it("asks for nothing more when there is no run and none was asked for", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    run.mockResolvedValue({ code: 200, data: null });
    renderHook(() => useScoringStatus(), { wrapper });
    await waitFor(() => expect(run).toHaveBeenCalledTimes(1));
    await act(() => vi.advanceTimersByTimeAsync(5 * 60_000));
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("a run already finished on load is not a transition: nothing of the reader's refetches", async () => {
    run.mockResolvedValue(envelope("success", "success"));
    qc.setQueryData(["/user/history", ME], { seeded: true });
    const { result } = renderHook(() => useScoringStatus(), { wrapper });
    await waitFor(() => expect(result.current.status).toBe("ready"));
    expect(qc.getQueryState(["/user/history", ME])?.isInvalidated).toBe(false);
  });

  it("a run finishing under the poll refetches the reader's own reads, once for every pill on screen", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    run.mockResolvedValue(envelope("waiting"));
    qc.setQueryData(["/user/history", ME], { seeded: true });
    qc.setQueryData(["/user/overview", "b".repeat(64), "viewer"], { seeded: true });
    const first = renderHook(() => useScoringStatus(), { wrapper });
    renderHook(() => useScoringStatus(), { wrapper });
    await waitFor(() => expect(first.result.current.status).toBe("calculating"));

    const invalidate = vi.spyOn(qc, "invalidateQueries");
    run.mockResolvedValue(envelope("success", "success"));
    await act(() => vi.advanceTimersByTimeAsync(15_000));
    await waitFor(() => expect(first.result.current.status).toBe("ready"));

    expect(qc.getQueryState(["/user/history", ME])?.isInvalidated).toBe(true);
    expect(qc.getQueryState(["/user/overview", "b".repeat(64), "viewer"])?.isInvalidated).toBe(false);
    const historyCalls = invalidate.mock.calls.filter(
      ([f]) => JSON.stringify(f?.queryKey) === `["/user/history","${ME}"]`,
    );
    expect(historyCalls).toHaveLength(1);
  });

  it("a first run queued after a 'no run' answer and finished at once refetches the reader's own overview", async () => {
    run.mockResolvedValue({ code: 200, data: null });
    qc.setQueryData(["/user/overview", ME, "viewer"], { counts: { following: 0 } });
    renderHook(() => useScoringStatus(), { wrapper });
    await waitFor(() => expect(run).toHaveBeenCalledTimes(1));

    run.mockResolvedValue(finishedNow());
    act(() => grapeRankQueued(qc, ME));

    await waitFor(() => expect(qc.getQueryState(["/user/overview", ME, "viewer"])?.isInvalidated).toBe(true));
  });

  it("a run that finished after the trigger is news even as the pill's first answer", async () => {
    localStorage.setItem(accountKey("brainstorm_calc_triggered_at", ME), String(Date.now()));
    run.mockResolvedValue(finishedNow());
    qc.setQueryData(["/user/overview", ME, "viewer"], { counts: { following: 0 } });
    renderHook(() => useScoringStatus(), { wrapper });

    await waitFor(() => expect(qc.getQueryState(["/user/overview", ME, "viewer"])?.isInvalidated).toBe(true));
  });

  it("starts the reader's own overview at once, before any page asks", async () => {
    run.mockResolvedValue({ code: 200, data: null });
    renderHook(() => useScoringStatus(), { wrapper });
    await waitFor(() => expect(overview).toHaveBeenCalledWith(ME, { house: false }));
  });

  it("their scores are theirs once written: 'ready' still waits for the publication", async () => {
    run.mockResolvedValue(envelope("ongoing", "ongoing"));
    const { result } = renderHook(() => useScoringStatus(), { wrapper });
    await waitFor(() => expect(result.current.status).toBe("calculating"));
    expect(result.current.hasScores).toBe(false);
    expect(hasOwnScores(ME)).toBe(false);

    run.mockResolvedValue(envelope("success", "ongoing"));
    act(() => grapeRankQueued(qc, ME));
    await waitFor(() => expect(result.current.hasScores).toBe(true));
    expect(hasOwnScores(ME)).toBe(true);
    expect(result.current).toMatchObject({ status: "publishing", isCalculating: true, isReady: false });
  });

  it("scores still being written, or a failed calculation, are not theirs yet", async () => {
    run.mockResolvedValue({ code: 200, data: { status: "failure", internal_publication_status: "failure" } });
    const { result } = renderHook(() => useScoringStatus(), { wrapper });
    await waitFor(() => expect(result.current.status).toBe("failed"));
    expect(result.current.hasScores).toBe(false);
    expect(hasOwnScores(ME)).toBe(false);
  });
});
