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

/** A run that keeps what it did, then waits to be cut off (or to fail with `err`). */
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
  return (err: unknown = new TypeError("Load failed")) => cut(err);
}

/** The reader comes back, and stays long enough for a print to be picked up. */
async function comesBack() {
  screenIs("visible");
  await settled(2_000);
}

/** A run the test steers: it keeps what the test hands it, when it does, and fails when cut. */
function steeredRun() {
  let keep: (kept: unknown) => void = () => {};
  let cut: (err: unknown) => void = () => {};
  engine.printFrontPage.mockImplementationOnce(
    (opts: Asked) =>
      new Promise((_, reject) => {
        keep = (kept) => opts.onCheckpoint?.(kept);
        cut = reject;
      }),
  );
  return { keep: (kept: unknown) => keep(kept), cut: () => cut(new TypeError("Load failed")) };
}

const POSTS = { context: KEPT.context, corpus: KEPT.corpus };
const PLAN = { plan: { lead: null, stories: [], full: [], art: [], motto: null }, usage: null };

/** Time passes (the clock is the test's own): long enough for anything waiting to have moved. */
const settled = (ms = 5_000) => vi.advanceTimersByTimeAsync(ms);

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
    vi.useFakeTimers();
  });
  afterEach(() => {
    resetPrintJob();
    screenIs("visible");
    vi.useRealTimers();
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

    await comesBack();
    await vi.waitFor(() => expect(calls()).toBe(2));
    expect(asked(1).resume).toBe(KEPT);
    await vi.waitFor(() => expect(getPrintJob()?.outcome).toBe("printed"));
    expect(getPrintJob()?.paper?.html).toContain("The Nostr Observer");
    // The details say what happened.
    const log = getPrintJob()!.progress.log.map((line) => line.text);
    expect(log).toContain("The print stopped because Brainstorm wasn't on screen");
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
    await comesBack();
    await vi.waitFor(() => expect(calls()).toBe(2));
    expect(asked(1).resume).toBeUndefined();
    await vi.waitFor(() => expect(getPrintJob()?.outcome).toBe("printed"));
  });

  it("stops picking up after a few times, and says to keep the app on screen", async () => {
    // Every run is cut off: the first, and each pick-up.
    const cuts = Array.from({ length: MAX_PICKUPS + 1 }, () => cutOffRun());
    start();
    for (const [i, cut] of cuts.entries()) {
      await vi.waitFor(() => expect(calls()).toBe(i + 1));
      screenIs("hidden");
      cut();
      await settled();
      await comesBack();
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
    await comesBack();
    await settled();
    expect(calls()).toBe(1);
    expect(getPrintJob()?.run.state).not.toBe("running");
    expect(getPrintJob()?.run.state).not.toBe("error");
  });

  it("an answer from the provider is the print's own failure, even after the app left the screen", async () => {
    // A key refused, a balance spent, a charge withheld: asking again would not help, and may pay twice.
    const { WriterError } = (await import("@/services/printEngine")) as unknown as {
      WriterError: new (message: string) => Error;
    };
    const fail = cutOffRun();
    start();
    await vi.waitFor(() => expect(calls()).toBe(1));
    screenIs("hidden");
    fail(new WriterError("Your AI provider says the balance is spent."));
    // Said at once, not held until the reader is back.
    await vi.waitFor(() => expect(getPrintJob()?.run.state).toBe("error"));
    expect(getPrintJob()?.run).toMatchObject({ message: "Your AI provider says the balance is spent." });
    await comesBack();
    await settled();
    expect(calls()).toBe(1);
  });

  it("keeps a plan paid for off screen, though a post was taken out of the day before it", async () => {
    const run = steeredRun();
    engine.printFrontPage.mockResolvedValueOnce(PRINTED);
    start();
    await vi.waitFor(() => expect(calls()).toBe(1));
    run.keep(POSTS);
    screenIs("hidden");
    const planned = {
      ...POSTS,
      corpus: { ...KEPT.corpus },
      losses: { ids: [], own: [], usage: null },
      planned: PLAN,
    };
    run.keep(planned);
    run.cut();
    await settled();
    await comesBack();
    await vi.waitFor(() => expect(calls()).toBe(2));
    expect(asked(1).resume).toBe(planned);
  });

  it("tells a run whether the app has left the screen since it began", async () => {
    const cut = cutOffRun();
    start();
    await vi.waitFor(() => expect(calls()).toBe(1));
    const { away } = asked(0) as { away?: () => boolean };
    expect(away?.()).toBe(false);
    screenIs("hidden");
    screenIs("visible");
    expect(away?.()).toBe(true);
    cut();
  });

  it("a connection the provider never answered on is picked up, said by the engine as lost", async () => {
    const { WriterError } = (await import("@/services/printEngine")) as unknown as {
      WriterError: new (message: string) => Error;
    };
    const lost = Object.assign(new WriterError("Couldn't reach your AI provider from this page."), {
      connectionLost: true,
    });
    const fail = cutOffRun();
    engine.printFrontPage.mockResolvedValueOnce(PRINTED);
    start();
    await vi.waitFor(() => expect(calls()).toBe(1));
    screenIs("hidden");
    fail(lost);
    await settled();
    expect(getPrintJob()?.run.state).toBe("running");
    await comesBack();
    await vi.waitFor(() => expect(getPrintJob()?.outcome).toBe("printed"));
    expect(asked(1).resume).toBe(KEPT);
  });

  it("away too long, it is over: an old read is not printed as today's, nor money spent unasked", async () => {
    const cut = cutOffRun();
    start();
    await vi.waitFor(() => expect(calls()).toBe(1));
    screenIs("hidden");
    cut();
    // The night passes with the app suspended.
    await settled(9 * 60 * 60_000);
    expect(getPrintJob()?.run.state).toBe("running");
    await comesBack();
    await vi.waitFor(() => expect(getPrintJob()?.run.state).toBe("error"));
    expect(getPrintJob()?.run).toMatchObject({
      message:
        "The print stopped while Brainstorm was off the screen, too long ago to pick up. Print again for today's paper.",
    });
    expect(calls()).toBe(1);
  });

  it("a relay that went quiet because the app left the screen is a cut-off, not an outage", async () => {
    // The ranking check answers "unreachable" where the writer would throw.
    let answer: (result: unknown) => void = () => {};
    engine.printFrontPage.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    engine.printFrontPage.mockResolvedValueOnce(PRINTED);
    start();
    await vi.waitFor(() => expect(calls()).toBe(1));
    screenIs("hidden");
    answer({ status: "not-ready", reason: "relay-unreachable" });
    await settled();
    expect(getPrintJob()?.run.state).toBe("running");
    await comesBack();
    await vi.waitFor(() => expect(getPrintJob()?.outcome).toBe("printed"));
    expect(calls()).toBe(2);
  });

  it("gives the phone a moment once it is back before asking again", async () => {
    const cut = cutOffRun();
    engine.printFrontPage.mockResolvedValueOnce(PRINTED);
    start();
    await vi.waitFor(() => expect(calls()).toBe(1));
    screenIs("hidden");
    cut();
    await settled();
    screenIs("visible");
    await settled(1_000);
    expect(calls()).toBe(1);
    await settled(1_000);
    expect(calls()).toBe(2);
  });

  describe("what it keeps is only what it did while on screen", () => {
    /** Starts a print, lets `during` steer its first run off screen, and gives what the pick-up was handed. */
    async function resumedWith(during: (run: ReturnType<typeof steeredRun>) => void) {
      const run = steeredRun();
      engine.printFrontPage.mockResolvedValueOnce(PRINTED);
      start();
      await vi.waitFor(() => expect(calls()).toBe(1));
      during(run);
      run.cut();
      await settled();
      await comesBack();
      await vi.waitFor(() => expect(calls()).toBe(2));
      return asked(1).resume;
    }

    it("posts read while the app was leaving may be a thin read: they are read again", async () => {
      const resume = await resumedWith((run) => {
        screenIs("hidden");
        run.keep(POSTS);
      });
      expect(resume).toBeUndefined();
    });

    it("no plan, from a plan call cut off, is not kept as the plan: it is asked for again", async () => {
      const resume = await resumedWith((run) => {
        run.keep(POSTS);
        screenIs("hidden");
        run.keep({ ...POSTS, planned: { plan: null, usage: null } });
      });
      expect(resume).toBe(POSTS);
    });

    it("a plan that did come back is kept, wherever the app was: it is paid for", async () => {
      const planned = { ...POSTS, planned: PLAN };
      const resume = await resumedWith((run) => {
        run.keep(POSTS);
        screenIs("hidden");
        run.keep(planned);
      });
      expect(resume).toBe(planned);
    });

    it("a page that came back to be fixed is kept, wherever the app was: it is whole, and paid for", async () => {
      // Written with no plan, which the print had settled for while it was on screen.
      const noPlan = { ...POSTS, planned: { plan: null, usage: null } };
      const toFix = { ...noPlan, refused: { round: 1, page: "<html></html>", violations: [], usage: null } };
      const resume = await resumedWith((run) => {
        run.keep(noPlan);
        screenIs("hidden");
        run.keep(toFix);
      });
      expect(resume).toBe(toFix);
    });

    it("a page to fix that follows no plan from a cut-off call is not kept: the plan is asked for again", async () => {
      const unplanned = { plan: null, usage: null };
      const resume = await resumedWith((run) => {
        run.keep(POSTS);
        screenIs("hidden");
        run.keep({ ...POSTS, planned: unplanned });
        run.keep({
          ...POSTS,
          planned: unplanned,
          refused: { round: 1, page: "<html></html>", violations: [], usage: null },
        });
      });
      expect(resume).toBe(POSTS);
    });
  });
});
