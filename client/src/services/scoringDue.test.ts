// @vitest-environment jsdom
/** Scores a closed tab left unstarted after onboarding are started by the next visit, once. */
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  trigger: vi.fn(async (_pubkey: string): Promise<{ status: string }> => ({ status: "queued" })),
  ingest: vi.fn(async (_list: Record<string, unknown>) => true),
  active: vi.fn((): { pubkey: string } | null => null),
  result: vi.fn(async (): Promise<unknown> => ({ data: null })),
}));
vi.mock("@/accounts/signing", () => ({ activeAccount: h.active }));
vi.mock("@/services/trustAnchor", () => ({ triggerScoringAndAnchor: h.trigger }));
vi.mock("@/services/socialActions", () => ({ ingestFollowList: h.ingest }));
vi.mock("@/services/api", () => ({ apiClient: { getGrapeRankResult: h.result } }));

import { queryClient } from "@/lib/queryClient";
import { recordFollowList } from "@/lib/followStore";
import { resumeScoring, scoreOnceHeld, scoringDueSince } from "./scoringDue";

const ME = "a".repeat(64);
const list = { pubkey: ME, kind: 3, tags: [["p", "b".repeat(64)]], content: "", created_at: 1, id: "1", sig: "s" };
const never = new Promise<never>(() => {});
/** The row a closed tab leaves, without this tab still working on it. */
const leftBehind = (at = Date.now()) => localStorage.setItem(`brainstorm_scoring_due:${ME}`, String(at));

beforeEach(() => {
  localStorage.clear();
  queryClient.clear();
  vi.clearAllMocks();
  h.trigger.mockResolvedValue({ status: "queued" });
  h.ingest.mockResolvedValue(true);
  h.result.mockResolvedValue({ data: null });
  recordFollowList(ME, list, { authoritative: true });
});

describe("starting scores once the server holds the follows", () => {
  it("is written down until the run is queued", async () => {
    let take!: (d: "ingested") => void;
    const started = scoreOnceHeld(ME, new Promise((r) => (take = r)));
    expect(scoringDueSince(ME)).not.toBeNull();
    expect(h.trigger).not.toHaveBeenCalled();
    take("ingested");
    expect(await started).toEqual({ status: "queued" });
    expect(scoringDueSince(ME)).toBeNull();
  });

  it.each([
    ["notIngested", true],
    ["unchanged", false],
  ] as const)("%s starts nothing; still due: %s", async (delivery, due) => {
    expect(await scoreOnceHeld(ME, Promise.resolve(delivery))).toEqual({ status: "followsNotReady" });
    expect(h.trigger).not.toHaveBeenCalled();
    expect(scoringDueSince(ME) !== null).toBe(due);
  });

  it.each([
    ["failed", true],
    ["rateLimited", true],
    ["tooRecent", false],
    ["quotaReached", false],
  ])("a start that came to %s is still due: %s", async (status, due) => {
    h.trigger.mockResolvedValue({ status });
    await scoreOnceHeld(ME, Promise.resolve("ingested"));
    expect(scoringDueSince(ME) !== null).toBe(due);
  });
});

it("one still owed stays owed when the same follows are sent again", async () => {
  const at = Date.now() - 60_000;
  leftBehind(at);
  await scoreOnceHeld(ME, Promise.resolve("unchanged"));
  expect(scoringDueSince(ME)).toBe(at);
});

describe("the next visit", () => {
  it("leaves it for later when another account is signed in by the time the runs are read", async () => {
    leftBehind();
    h.active.mockReturnValue({ pubkey: "c".repeat(64) });
    expect(await resumeScoring(ME)).toBeNull();
    expect(h.ingest).not.toHaveBeenCalled();
    h.active.mockReturnValue(null);
    expect(await resumeScoring(ME)).toEqual({ status: "queued" });
  });

  it("sends the list again and starts the run, once", async () => {
    leftBehind();
    const [first, second] = await Promise.all([resumeScoring(ME), resumeScoring(ME)]);
    expect([first, second]).toEqual([{ status: "queued" }, null]);
    expect(h.ingest).toHaveBeenCalledWith(list);
    expect(h.trigger).toHaveBeenCalledTimes(1);
    expect(await resumeScoring(ME)).toBeNull();
  });

  it("does nothing when nothing was left", async () => {
    expect(await resumeScoring(ME)).toBeNull();
    expect(h.result).not.toHaveBeenCalled();
  });

  it("leaves a run that has begun since alone", async () => {
    leftBehind(Date.now() - 60_000);
    h.result.mockResolvedValue({ data: { created_at: new Date().toISOString() } });
    expect(await resumeScoring(ME)).toBeNull();
    expect(h.trigger).not.toHaveBeenCalled();
    expect(scoringDueSince(ME)).toBeNull();
  });

  it("starts it when the only run is older, or the runs can't be read", async () => {
    leftBehind();
    h.result.mockResolvedValue({ data: { created_at: "2020-01-01T00:00:00" } });
    expect(await resumeScoring(ME)).toEqual({ status: "queued" });
    leftBehind();
    queryClient.clear();
    h.result.mockRejectedValue(new Error("down"));
    expect(await resumeScoring(ME)).toEqual({ status: "queued" });
  });

  it("stays out of the way of a start under way in this tab", async () => {
    void scoreOnceHeld("c".repeat(64), never);
    expect(await resumeScoring("c".repeat(64))).toBeNull();
    expect(h.trigger).not.toHaveBeenCalled();
  });

  it("forgets one left over a week ago", async () => {
    leftBehind(Date.now() - 8 * 24 * 60 * 60_000);
    expect(await resumeScoring(ME)).toBeNull();
    expect(localStorage.getItem(`brainstorm_scoring_due:${ME}`)).toBeNull();
  });
});
