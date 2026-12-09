// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { emptyContext } from "@/lib/frontPage/edition";
import { forgetHeldSchedules } from "@/lib/frontPage/heldSchedule";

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
    loadEditionContext: async () => emptyContext(),
    rememberLocalPrint: () => {},
    leadHeadline: () => null,
    utcDay: () => "2026-12-09",
  };
});

import { MAX_PICKUPS, cancelPrint, getPrintJob, resetPrintJob, startPrint } from "@/services/printJob";

const A = "a".repeat(64);
const key = { key: "sk-test", url: "https://openrouter.ai/api/v1" };
const start = () => startPrint({ pubkey: A, key, model: "m", readerName: "Reader", displayName: "Reader" });

const PRINTED = {
  status: "printed",
  html: "<html><body><h1>The Nostr Observer</h1></body></html>",
  corpus: { code: "4F2A9C", desks: { notes: [{}] } },
  changes: [],
  quotes: 1,
  usage: null,
  rounds: 1,
};
/** What a run had done when it was cut off: the posts read, and the plan. */
const KEPT = { context: emptyContext(), corpus: { code: "4F2A9C", desks: {} }, planned: { plan: null, usage: null } };

type Asked = { resume?: unknown; onCheckpoint?: (kept: unknown) => void };
const asked = (call: number) => engine.printFrontPage.mock.calls[call][0] as Asked;
const calls = () => engine.printFrontPage.mock.calls.length;

/** The app leaves the screen (another app, the lock screen), or comes back to it. */
function screenIs(state: "hidden" | "visible") {
  Object.defineProperty(document, "visibilityState", { value: state, configurable: true });
  document.dispatchEvent(new Event("visibilitychange"));
}

/** A run that keeps what it did, then waits to be cut off. */
function cutOffRun(kept: unknown = KEPT) {
  let cut: (err: unknown) => void = () => {};
  engine.printFrontPage.mockImplementationOnce(
    (opts: Asked) =>
      new Promise((_, reject) => {
        if (kept) opts.onCheckpoint?.(kept);
        cut = reject;
      }),
  );
  // What a browser says of a connection its phone closed.
  return () => cut(new TypeError("Load failed"));
}

const settled = () => new Promise((resolve) => setTimeout(resolve, 20));

describe("a print cut off because the app left the screen", () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    // Publishing is not what these test.
    localStorage.setItem(`frontPage:publish:${A}`, "off");
    forgetHeldSchedules();
    resetPrintJob();
    engine.printFrontPage.mockReset();
    screenIs("visible");
  });
  afterEach(() => {
    resetPrintJob();
    screenIs("visible");
  });

  it("picks up from what it had done once the app is back, and prints", async () => {
    const cut = cutOffRun();
    engine.printFrontPage.mockResolvedValueOnce(PRINTED);
    start();
    await vi.waitFor(() => expect(calls()).toBe(1));
    expect(asked(0).resume).toBeUndefined();

    screenIs("hidden");
    cut();
    await settled();
    // Off the screen it is not called a failure, and nothing is asked of the model.
    expect(getPrintJob()?.run.state).toBe("running");
    expect(calls()).toBe(1);

    screenIs("visible");
    await vi.waitFor(() => expect(calls()).toBe(2));
    expect(asked(1).resume).toBe(KEPT);
    await vi.waitFor(() => expect(getPrintJob()?.outcome).toBe("printed"));
    expect(getPrintJob()?.paper?.html).toContain("The Nostr Observer");
    // The details say what happened.
    const log = getPrintJob()!.progress.log.map((line) => line.text);
    expect(log).toContain("Brainstorm left the screen, and the print stopped");
    expect(log).toContain("Back on screen: picking up where it stopped");
  });

  it("a failure with the app on screen the whole time is a failure, said as it was", async () => {
    const cut = cutOffRun();
    start();
    await vi.waitFor(() => expect(calls()).toBe(1));
    cut();
    await vi.waitFor(() => expect(getPrintJob()?.run.state).toBe("error"));
    expect(getPrintJob()?.run).toMatchObject({ message: "Something went wrong while printing. Try again." });
    expect(calls()).toBe(1);
  });

  it("a print cut off before the posts were read starts over, having nothing to pick up", async () => {
    const cut = cutOffRun(null);
    engine.printFrontPage.mockResolvedValueOnce(PRINTED);
    start();
    await vi.waitFor(() => expect(calls()).toBe(1));
    screenIs("hidden");
    cut();
    await settled();
    screenIs("visible");
    await vi.waitFor(() => expect(calls()).toBe(2));
    expect(asked(1).resume).toBeUndefined();
    await vi.waitFor(() => expect(getPrintJob()?.outcome).toBe("printed"));
  });

  it("stops picking up after a few times, and says to keep the app on screen", async () => {
    start();
    for (let run = 1; run <= MAX_PICKUPS + 1; run++) {
      const cut = cutOffRun();
      // (The first run is queued before the engine loads; the rest as each one is asked for.)
      await vi.waitFor(() => expect(calls()).toBe(run));
      screenIs("hidden");
      cut();
      await settled();
      screenIs("visible");
    }
    await vi.waitFor(() => expect(getPrintJob()?.run.state).toBe("error"));
    expect(getPrintJob()?.run).toMatchObject({
      message:
        "The print kept stopping because Brainstorm left the screen. Keep it open on screen until the paper is ready, then try again.",
    });
    expect(calls()).toBe(MAX_PICKUPS + 1);
  });

  it("cancelled while it waits off screen, it is over: nothing is picked up", async () => {
    const cut = cutOffRun();
    start();
    await vi.waitFor(() => expect(calls()).toBe(1));
    screenIs("hidden");
    cut();
    await settled();
    cancelPrint();
    screenIs("visible");
    await settled();
    expect(calls()).toBe(1);
    expect(getPrintJob()?.run.state).not.toBe("running");
    expect(getPrintJob()?.run.state).not.toBe("error");
  });
});
