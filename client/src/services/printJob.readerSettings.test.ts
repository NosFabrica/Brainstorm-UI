// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TaskTags } from "@/lib/scheduledTasks";
import { emptyContext, type EditionContext } from "@/lib/frontPage/edition";
import { BRAINSTORM_LINKS } from "@/lib/frontPage/links";
import { forgetHeldSchedules, holdSchedule } from "@/lib/frontPage/heldSchedule";
import { SEASON } from "@/test/openLigaDb";

const engine = vi.hoisted(() => ({
  printFrontPage: vi.fn(),
  publishToObserver: vi.fn(),
}));

vi.mock("@/accounts/signing", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  activeAccount: () => ({ pubkey: "a".repeat(64) }),
}));
const people = vi.hoisted(() => ({ paperFacesSoon: vi.fn() }));
vi.mock("@/services/paperFaces", () => people);
vi.mock("@/services/observerSchedule", () => ({ updateObserverSchedule: async () => ({ success: true }) }));
vi.mock("@/services/printEngine", async () => {
  const { emptyContext } = await import("@/lib/frontPage/edition");
  const { leadHeadline } = await vi.importActual<typeof import("@/services/observerSite")>("@/services/observerSite");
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
    leadHeadline,
    utcDay: () => "2026-12-09",
  };
});

import {
  confirmPublish,
  offerPublish,
  readWhole,
  rememberLook,
  resetPrintJob,
  startPrint,
  type Printed,
} from "@/services/printJob";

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

beforeEach(() => people.paperFacesSoon.mockResolvedValue({ authors: {}, people: {} }));

describe("a print carries the weather for where the reader is", () => {
  const WITH_PLACE: TaskTags = {
    public: [],
    private: [...SCHEDULE.private, ["param", "place", "Lisbon, Lisbon, Portugal", "38.72", "-9.13", "metric"]],
  };
  const ANSWER = JSON.stringify({
    current: { temperature_2m: 13.0, weather_code: 0 },
    daily: {
      time: ["2026-12-10", "2026-12-11"],
      weather_code: [0, 1],
      temperature_2m_max: [14.3, 14.3],
      temperature_2m_min: [6.3, 4.9],
      precipitation_probability_max: [0, 0],
      sunrise: ["2026-12-10T07:43", "2026-12-11T07:44"],
      sunset: ["2026-12-10T17:14", "2026-12-11T17:15"],
    },
  });
  const fetched = vi.fn();

  beforeEach(() => {
    localStorage.clear();
    forgetHeldSchedules();
    resetPrintJob();
    engine.printFrontPage.mockReset();
    engine.printFrontPage.mockResolvedValue({ status: "not-ready", reason: "projection-pending" });
    fetched.mockReset();
    fetched.mockResolvedValue(new Response(ANSWER, { status: 200 }));
    vi.stubGlobal("fetch", fetched);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    resetPrintJob();
    forgetHeldSchedules();
  });

  it("asks the weather service for the schedule's place, and hands the forecast to the print", async () => {
    holdSchedule(A, 10, WITH_PLACE);
    start(A);
    const { context } = await asked();
    expect(fetched).toHaveBeenCalledTimes(1);
    const [url, init] = fetched.mock.calls[0] as [string, RequestInit];
    expect(url).toContain("https://api.open-meteo.com/v1/forecast?latitude=38.72&longitude=-9.13&");
    expect(init.credentials).toBe("omit");
    expect(init.referrerPolicy).toBe("no-referrer");
    expect(context.forecast?.place).toBe("Lisbon, Lisbon, Portugal");
    expect(context.forecast?.now).toEqual({ temp: 13, words: "Clear sky" });
    expect(context.forecast?.ahead).toHaveLength(1);
  });

  it("asks nothing when the schedule names no place, or is locked", async () => {
    holdSchedule(A, 10, SCHEDULE);
    start(A);
    expect((await asked()).context.forecast ?? null).toBeNull();
    resetPrintJob();
    forgetHeldSchedules();
    engine.printFrontPage.mockClear();
    start(A);
    expect((await asked()).context.forecast ?? null).toBeNull();
    expect(fetched).not.toHaveBeenCalled();
  });

  it("prints without weather when the service doesn't answer", async () => {
    fetched.mockRejectedValue(new TypeError("Failed to fetch"));
    holdSchedule(A, 10, WITH_PLACE);
    start(A);
    const { context } = await asked();
    expect(context.forecast ?? null).toBeNull();
    expect(context.readerMasthead).toBe("The Lisbon Morning");
  });
});

describe("a print carries the scores of the reader's teams", () => {
  const following = (...teams: string[]): TaskTags => ({
    public: [],
    private: [
      ["task", "observer"],
      ["masthead", "The Lisbon Morning"],
      ["teams", ...teams],
    ],
  });
  const fetched = vi.fn();

  beforeEach(() => {
    localStorage.clear();
    forgetHeldSchedules();
    resetPrintJob();
    engine.printFrontPage.mockReset();
    engine.printFrontPage.mockResolvedValue({ status: "not-ready", reason: "projection-pending" });
    fetched.mockReset();
    fetched.mockImplementation(async () => new Response(JSON.stringify(SEASON), { status: 200 }));
    vi.stubGlobal("fetch", fetched);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    resetPrintJob();
    forgetHeldSchedules();
  });

  it("asks our own site for their league, and hands them to the print", async () => {
    holdSchedule(A, 10, following("Benfica", "Liverpool"));
    start(A);
    const { context } = await asked();
    expect(fetched.mock.calls.map(([url]) => url)).toEqual([expect.stringMatching(/^\/openligadb\/pl\/20\d\d$/)]);
    expect(context.scores?.map((s) => s.team.name)).toEqual(["Liverpool"]);
  });

  it("asks nothing for teams it has no scores of, or while the paper is locked", async () => {
    holdSchedule(A, 10, following("Benfica"));
    start(A);
    expect((await asked()).context.scores ?? null).toBeNull();
    resetPrintJob();
    forgetHeldSchedules();
    engine.printFrontPage.mockClear();
    start(A);
    expect((await asked()).context.scores ?? null).toBeNull();
    expect(fetched).not.toHaveBeenCalled();
  });

  it("prints without them when the source doesn't answer", async () => {
    fetched.mockRejectedValue(new TypeError("Failed to fetch"));
    holdSchedule(A, 10, following("Liverpool"));
    start(A);
    const { context } = await asked();
    expect(context.scores ?? null).toBeNull();
    expect(context.readerMasthead).toBe("The Lisbon Morning");
  });
});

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

  it("is written in the voice the look brings, in the plain one when the reader keeps it, or while the schedule is locked", async () => {
    const voiceOf = async (more?: string[][]) => {
      resetPrintJob();
      forgetHeldSchedules();
      engine.printFrontPage.mockClear();
      if (more) holdSchedule(A, 10, { public: [], private: [...SCHEDULE.private, ...more] });
      start(A);
      return (await asked()).context.voice ?? "plain";
    };
    expect(await voiceOf([["look", "velvet"]])).toBe("programme");
    expect(
      await voiceOf([
        ["look", "velvet"],
        ["voice", "plain"],
      ]),
    ).toBe("plain");
    expect(await voiceOf([])).toBe("plain");
    rememberLook(A, "velvet");
    expect(await voiceOf()).toBe("plain");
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

  it("reads the outlets the reader follows from it too, each to be searched by its site", async () => {
    holdSchedule(A, 10, { public: SCHEDULE.public, private: [...SCHEDULE.private, ["outlet", "npr.org", "NPR"]] });
    start(A);
    const { interests } = await asked();
    expect(interests).toContainEqual({ kind: "outlet", name: "NPR", words: "npr.org", site: "npr.org" });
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
  /** What went to the reader's Observer, once the reader has said yes to a public site. */
  async function sentToObserver(printed: Printed): Promise<{ html: string; headline: string | null }> {
    offerPublish(A, printed, "Reader");
    confirmPublish(A, "Reader");
    await vi.waitFor(() => expect(engine.publishToObserver).toHaveBeenCalled());
    return engine.publishToObserver.mock.calls[0][0] as { html: string; headline: string | null };
  }
  const published = async () => (await sentToObserver(paper)).html;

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

  it("in Newsprint with nothing private in it the paper is published as it is, and no second copy is kept", async () => {
    holdSchedule(A, 100, { public: [], private: [...withPrivate().private, ["look", "newsprint"]] });

    expect(await published()).toBe(html);
    expect(readWhole(A)).toEqual([]);
  });

  it("while their choice can't be read, everything of theirs is left out: none of it goes out on a guess", async () => {
    const sent = await published();

    expect(sent).not.toContain("Benfica");
    expect(sent).not.toContain("quartet");
    expect(sent).toContain("The relay held");
  });

  it("the published copy wears the look the reader chose, without their private sections", async () => {
    const schedule = withPrivate("teams");
    holdSchedule(A, 100, { public: [], private: [...schedule.private, ["look", "metro"]] });

    const sent = await published();

    expect(sent).toContain('<style data-paper-look="metro">');
    expect(sent).not.toContain("Benfica");
    expect(sent).toContain("The relay held");
    // The edition kept here stays as it was printed.
    await vi.waitFor(() => expect(readWhole(A)).toHaveLength(1));
    expect(readWhole(A)[0].html).toBe(html);
  });

  it("goes out in Brainstorm's look when they chose none, with the people it quotes", async () => {
    const quoted = html.replace(
      "<p>All night.</p>",
      `<div class="fold"><div class="story"><p><q>It held.</q> <a href="${BRAINSTORM_LINKS.profile(B)}">Ada</a></p></div></div>`,
    );
    people.paperFacesSoon.mockResolvedValue({
      authors: {},
      people: { [B]: { name: "Ada", picture: "https://pics.example/ada.jpg", standing: ["You follow them"] } },
    });
    holdSchedule(A, 100, withPrivate());

    const sent = (await sentToObserver({ ...paper, html: quoted })).html;

    expect(sent).toContain('<style data-paper-look="brainstorm">');
    expect(sent).toContain('<span class="bs-face-name">Ada</span>');
    expect(sent).not.toContain("You follow them");
  });

  it("while the schedule is locked it goes out in the look this device last knew", async () => {
    rememberLook(A, "metro");

    expect(await published()).toContain('<style data-paper-look="metro">');
  });

  it("goes out in the look the reader has when it is published, not the one they had when it printed", async () => {
    holdSchedule(A, 100, withPrivate());
    offerPublish(A, paper, "Reader", { ask: true });
    holdSchedule(A, 200, { public: [], private: [...withPrivate().private, ["look", "velvet"]] });
    confirmPublish(A, "Reader");
    await vi.waitFor(() => expect(engine.publishToObserver).toHaveBeenCalled());

    expect(engine.publishToObserver.mock.calls[0][0].html).toContain('<style data-paper-look="velvet">');
  });

  it("the headline listed for the edition is the published paper's, never one from a private section", async () => {
    holdSchedule(A, 100, withPrivate("teams"));
    const teamsFirst = `<!doctype html><html><head><title>The Lisbon Morning</title></head><body>
<header class="masthead"><h1>The Lisbon Morning</h1></header>
<section class="band" data-personal="teams"><h2>Benfica take the cup</h2><p>At home.</p></section>
<section class="lead"><h2>The relay held</h2><p>All night.</p></section>
</body></html>`;

    const sent = await sentToObserver({ ...paper, html: teamsFirst });

    expect(sent.html).not.toContain("Benfica");
    expect(sent.headline).toBe("The relay held");
  });
});
