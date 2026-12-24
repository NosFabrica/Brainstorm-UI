// @vitest-environment jsdom
/**
 * `/user/graperankResult` is polled by the status pill alone, and only while
 * there is something to wait for. A reader who never calculated used to be
 * asked every 20 s forever; a run that finished, every 60 s for 25 minutes.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { QueryClient } from "@tanstack/react-query";
import { accountKey } from "@/lib/accountStorage";

vi.mock("@/services/api", () => ({ apiClient: {} }));
vi.mock("@/accounts/signing", () => ({ activeAccount: () => undefined }));

import {
  AWAITING_RUN_POLL_MS,
  IN_FLIGHT_POLL_MS,
  LATE_STAGE_POLL_MS,
  TRIGGER_WINDOW_MS,
  GRAPERANK_RESULT_KEY,
  grapeRankPollMs,
  grapeRankQueued,
  invalidateOwnScoreReads,
  settledAfterTrigger,
} from "./graperank";

const NOW = Date.parse("2026-11-23T12:00:00Z");
const envelope = (data: unknown) => ({ code: 200, message: "ok", data });
const finished = (at: string) => ({
  status: "success",
  internal_publication_status: "success",
  ta_status: "success",
  created_at: at,
  updated_at: at,
});

afterEach(() => localStorage.clear());

describe("grapeRankPollMs", () => {
  it("asks nothing when there is no run and none was asked for", () => {
    expect(grapeRankPollMs(envelope(null), 0, NOW)).toBe(false);
    expect(grapeRankPollMs(undefined, 0, NOW)).toBe(false);
  });

  it("asks nothing about a run that finished", () => {
    expect(grapeRankPollMs(envelope(finished("2026-11-23T11:00:00")), 0, NOW)).toBe(false);
  });

  it("asks every 15 s while a run is in flight, with no word of when it last moved included", () => {
    expect(grapeRankPollMs(envelope({ status: "ongoing", internal_publication_status: "waiting" }), 0, NOW)).toBe(
      IN_FLIGHT_POLL_MS,
    );
    expect(
      grapeRankPollMs(
        envelope({ status: "success", internal_publication_status: "success", ta_status: "ongoing" }),
        0,
        NOW,
      ),
    ).toBe(IN_FLIGHT_POLL_MS);
  });

  it("asks every 3 s once calculated, while the scores are written and published", () => {
    const at = "2026-11-23T11:59:30";
    const late = { status: "success", created_at: at, updated_at: at };
    for (const stage of [
      { internal_publication_status: "waiting", ta_status: "waiting" },
      { internal_publication_status: "ongoing", ta_status: "success" },
      { internal_publication_status: "success", ta_status: "ongoing" },
    ])
      expect(grapeRankPollMs(envelope({ ...late, ...stage }), 0, NOW)).toBe(LATE_STAGE_POLL_MS);
    // A stage stuck for long is not asked about twenty times a minute.
    const stuck = { ...late, internal_publication_status: "waiting", updated_at: "2026-11-23T11:30:00" };
    expect(grapeRankPollMs(envelope(stuck), 0, NOW)).toBe(IN_FLIGHT_POLL_MS);
  });

  it("stops at a failure, at either step", () => {
    expect(grapeRankPollMs(envelope({ status: "failure" }), 0, NOW)).toBe(false);
    expect(
      grapeRankPollMs(
        envelope({ status: "success", internal_publication_status: "success", ta_status: "failure" }),
        0,
        NOW,
      ),
    ).toBe(false);
  });

  it("after a trigger, keeps asking until a run newer than it shows up — for half an hour at most", () => {
    const triggeredAt = NOW - 60_000;
    // No record yet: the run hasn't been created.
    expect(grapeRankPollMs(envelope(null), triggeredAt, NOW)).toBe(AWAITING_RUN_POLL_MS);
    // The previous, finished run is all the server has.
    expect(grapeRankPollMs(envelope(finished("2026-11-22T09:00:00")), triggeredAt, NOW)).toBe(AWAITING_RUN_POLL_MS);
    // The new one, finished: done.
    expect(grapeRankPollMs(envelope(finished("2026-11-23T11:59:30")), triggeredAt, NOW)).toBe(false);
    // Long ago: given up.
    expect(grapeRankPollMs(envelope(null), NOW - TRIGGER_WINDOW_MS, NOW)).toBe(false);
  });
});

describe("settledAfterTrigger", () => {
  it("a run finished after a recent trigger is news", () => {
    expect(settledAfterTrigger(envelope(finished("2026-11-23T12:00:30")), NOW, NOW + 60_000)).toBe(true);
  });

  it("a run finished before the trigger, a trigger outside its window, or no trigger, is not", () => {
    expect(settledAfterTrigger(envelope(finished("2026-11-23T11:00:00")), NOW, NOW + 60_000)).toBe(false);
    expect(settledAfterTrigger(envelope(finished("2026-11-23T12:00:30")), NOW, NOW + TRIGGER_WINDOW_MS)).toBe(false);
    expect(settledAfterTrigger(envelope(finished("2026-11-23T12:00:30")), 0, NOW + 60_000)).toBe(false);
  });

  it("a run still in flight, or none, is not", () => {
    expect(settledAfterTrigger(envelope({ status: "waiting" }), NOW, NOW + 60_000)).toBe(false);
    expect(settledAfterTrigger(envelope(null), NOW, NOW + 60_000)).toBe(false);
  });
});

describe("grapeRankQueued", () => {
  const ME = "a".repeat(64);
  const OTHER = "c".repeat(64);
  const marker = (pk: string) => Number(localStorage.getItem(accountKey("brainstorm_calc_triggered_at", pk)) || 0);

  it("marks the trigger on the account that asked, takes the trigger's run, and asks again", () => {
    const qc = new QueryClient();
    const answer = envelope({ status: "waiting", internal_publication_status: "waiting" });

    grapeRankQueued(qc, ME, answer);

    expect(grapeRankPollMs(envelope(null), marker(ME))).toBe(AWAITING_RUN_POLL_MS);
    expect(qc.getQueryData(GRAPERANK_RESULT_KEY)).toEqual(answer);
    expect(qc.getQueryState(GRAPERANK_RESULT_KEY)?.isInvalidated).toBe(true);
  });

  it("another account's poll stays off after a switch", () => {
    grapeRankQueued(new QueryClient(), ME);

    expect(grapeRankPollMs(envelope(null), marker(OTHER))).toBe(false);
  });

  it("an answer without a run leaves the cached one", () => {
    const qc = new QueryClient();
    const cached = envelope(finished("2026-11-23T11:00:00"));
    qc.setQueryData(GRAPERANK_RESULT_KEY, cached);

    grapeRankQueued(qc, ME, { code: 200, data: null });

    expect(qc.getQueryData(GRAPERANK_RESULT_KEY)).toEqual(cached);
  });
});

describe("invalidateOwnScoreReads", () => {
  const ME = "a".repeat(64);
  const THEM = "b".repeat(64);

  it("refetches the reader's own reads, and leaves everyone else's alone", () => {
    const qc = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
    const mine = [
      ["/user/overview", ME, "viewer"],
      ["/user/overview", ME, "house"],
      ["/user/stats", ME, "viewer"],
      ["/user/history", ME],
      ["/networkAlerts", ME, 100],
    ];
    const theirs = [
      ["/user/overview", THEM, "viewer"],
      ["/user/stats", THEM, "house"],
    ];
    for (const key of [...mine, ...theirs]) qc.setQueryData(key, { seeded: true });

    invalidateOwnScoreReads(qc, ME);

    for (const key of mine) expect(qc.getQueryState(key)?.isInvalidated).toBe(true);
    for (const key of theirs) expect(qc.getQueryState(key)?.isInvalidated).toBe(false);
  });
});
