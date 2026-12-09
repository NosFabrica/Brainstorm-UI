// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TaskTags } from "@/lib/scheduledTasks";
import { emptyContext, type EditionContext } from "@/lib/frontPage/edition";
import { forgetHeldSchedules, holdSchedule } from "@/lib/frontPage/heldSchedule";

const engine = vi.hoisted(() => ({
  printFrontPage: vi.fn(),
}));

vi.mock("@/accounts/signing", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  activeAccount: () => ({ pubkey: "a".repeat(64) }),
}));
vi.mock("@/services/observerSchedule", () => ({ updateObserverSchedule: async () => ({ success: true }) }));
vi.mock("@/services/printEngine", async () => {
  const { emptyContext } = await import("@/lib/frontPage/edition");
  return {
    WriterError: class WriterError extends Error {},
    printFrontPage: engine.printFrontPage,
    loadEditionContext: async () => ({
      ...emptyContext(),
      paper: { masthead: "The Evening Relay", motto: null, sections: [] },
    }),
    rememberLocalPrint: () => {},
    leadHeadline: () => null,
    utcDay: () => "2026-12-09",
  };
});

import { resetPrintJob, startPrint } from "@/services/printJob";

const A = "a".repeat(64);
const B = "b".repeat(64);
const key = { key: "sk-test", url: "https://openrouter.ai/api/v1" };
const start = (pubkey: string) => startPrint({ pubkey, key, model: "m", readerName: "Reader", displayName: "Reader" });

const SCHEDULE: TaskTags = {
  public: [],
  private: [
    ["task", "observer"],
    ["masthead", "The Lisbon Morning"],
    ["teams", "Benfica"],
    ["topics", "Music", "AI Agents"],
  ],
};

/** What the engine was asked to print with, once the print has reached it. */
async function asked(): Promise<{ interests: unknown; context: EditionContext }> {
  await vi.waitFor(() => expect(engine.printFrontPage).toHaveBeenCalled());
  const args = engine.printFrontPage.mock.calls[0][0] as { interests: unknown; context: Promise<EditionContext> };
  return { interests: args.interests, context: await args.context };
}

describe("a print uses the paper's own name, topics and teams", () => {
  beforeEach(() => {
    localStorage.clear();
    forgetHeldSchedules();
    resetPrintJob();
    engine.printFrontPage.mockReset();
    engine.printFrontPage.mockResolvedValue({ status: "not-ready", reason: "projection-pending" });
  });
  afterEach(() => {
    resetPrintJob();
    forgetHeldSchedules();
  });

  it("reads them from the schedule this session has open", async () => {
    holdSchedule(A, 10, SCHEDULE);
    start(A);
    const { interests, context } = await asked();
    expect(interests).toEqual([
      { kind: "topic", name: "Music", words: "music" },
      { kind: "topic", name: "AI Agents", words: "ai agents" },
      { kind: "team", name: "Benfica", words: "benfica" },
    ]);
    expect(context.readerMasthead).toBe("The Lisbon Morning");
    // The standing paper is still gathered: it is what the paper goes back to if the name is removed.
    expect(context.paper.masthead).toBe("The Evening Relay");
  });

  it("prints as it always did when the schedule is locked, or holds none of them", async () => {
    start(A);
    const locked = await asked();
    expect(locked.interests).toEqual([]);
    expect(locked.context.readerMasthead ?? null).toBeNull();
    expect(locked.context).toEqual({ ...emptyContext(), paper: locked.context.paper });
  });

  it("never prints one account's paper with another's", async () => {
    holdSchedule(B, 10, SCHEDULE);
    start(A);
    const { interests, context } = await asked();
    expect(interests).toEqual([]);
    expect(context.readerMasthead ?? null).toBeNull();
  });
});
