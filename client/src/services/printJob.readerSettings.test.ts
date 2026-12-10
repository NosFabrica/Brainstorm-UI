// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TaskTags } from "@/lib/scheduledTasks";
import { emptyContext, type EditionContext } from "@/lib/frontPage/edition";
import { forgetHeldSchedules, holdSchedule } from "@/lib/frontPage/heldSchedule";

const engine = vi.hoisted(() => ({
  printFrontPage: vi.fn(),
  publishToObserver: vi.fn(),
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
    publishToObserver: engine.publishToObserver,
    PublishError: class PublishError extends Error {},
    loadEditionContext: async () => ({
      ...emptyContext(),
      paper: { masthead: "The Evening Relay", motto: null, sections: [] },
    }),
    rememberLocalPrint: () => {},
    leadHeadline: () => null,
    utcDay: () => "2026-12-09",
  };
});

import { confirmPublish, offerPublish, readWhole, resetPrintJob, startPrint, type Printed } from "@/services/printJob";

const A = "a".repeat(64);
const B = "b".repeat(64);
const key = { key: "sk-test", url: "https://openrouter.ai/api/v1" };
const start = (pubkey: string) => startPrint({ pubkey, key, model: "m", readerName: "Reader", displayName: "Reader" });

const SCHEDULE: TaskTags = {
  public: [],
  private: [
    ["task", "observer"],
    ["masthead", "The Lisbon Morning"],
    ["motto", "News from the people I trust"],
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
    expect(context.readerMotto).toBe("News from the people I trust");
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

describe("what a reader keeps private stays out of the paper they publish", () => {
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>The Lisbon Morning</title></head><body>
<header class="masthead"><h1>The Lisbon Morning</h1></header>
<section class="lead"><h2>The relay held</h2><p>All night.</p></section>
<section class="band" data-personal="topics"><h2>Your topics</h2><p>A quartet played until two.</p></section>
<div class="box" data-personal="teams"><p class="box-head">Your teams</p><p>Benfica drew at home.</p></div>
</body></html>`;
  const paper: Printed = { html, code: "ABC123", printedAt: 1_786_900_000_000, rounds: 1, usage: null, changes: [] };
  const withPrivate = (...sections: string[]): TaskTags => ({
    public: [],
    private: [...SCHEDULE.private, ["private", ...sections]],
  });
  /** The page that went to the reader's Observer, once the reader has said yes to a public site. */
  async function published(): Promise<string> {
    offerPublish(A, paper, "Reader");
    confirmPublish(A, "Reader");
    await vi.waitFor(() => expect(engine.publishToObserver).toHaveBeenCalled());
    return (engine.publishToObserver.mock.calls[0][0] as { html: string }).html;
  }

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    forgetHeldSchedules();
    resetPrintJob();
    engine.publishToObserver.mockReset().mockResolvedValue({ editions: [], servers: [] });
  });
  afterEach(() => forgetHeldSchedules());

  it("the copy that is published leaves their private sections out, and this device keeps the whole paper", async () => {
    holdSchedule(A, 100, withPrivate("teams"));

    const sent = await published();

    expect(sent).not.toContain("Benfica");
    expect(sent).toContain("A quartet played until two.");
    expect(sent).toContain("The relay held");
    // The reader's own copy, here, is every word of it: kept past this tab.
    await vi.waitFor(() => expect(readWhole(A).map((p) => p.printedAt)).toEqual([paper.printedAt]));
    expect(readWhole(A)[0].html).toContain("Benfica drew at home.");
  });

  it("with nothing private in it the paper is published as it is, and no second copy is kept", async () => {
    holdSchedule(A, 100, withPrivate());

    expect(await published()).toBe(html);
    expect(readWhole(A)).toEqual([]);
  });

  it("while their choice can't be read, everything of theirs is left out: none of it goes out on a guess", async () => {
    const sent = await published();

    expect(sent).not.toContain("Benfica");
    expect(sent).not.toContain("quartet");
    expect(sent).toContain("The relay held");
  });
});
