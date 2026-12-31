import { describe, expect, it } from "vitest";
import {
  aiActivityDays,
  aiUsagePercent,
  aiUsageShares,
  aiUsageState,
  formatAiReset,
  formatAiWindow,
  normalizeAiActivity,
  normalizeAiUsage,
  papersLeft,
  type AiActivity,
  type AiUsage,
} from "./aiUsage";

const RAW = { used_tokens: 400, limit_tokens: 1000, window_seconds: 2592000, resets_at: null, policy: "Free" };

function usage(changes: Partial<AiUsage> = {}): AiUsage {
  return { ...normalizeAiUsage(RAW), ...changes };
}

describe("normalizeAiUsage", () => {
  it("reads the server's answer as sent", () => {
    expect(normalizeAiUsage({ ...RAW, resets_at: "2027-01-13T12:00:00Z" })).toEqual({
      usedTokens: 400,
      limitTokens: 1000,
      windowSeconds: 2592000,
      resetsAt: "2027-01-13T12:00:00Z",
      policy: "Free",
    });
  });

  it("keeps a null limit as no limit, and 0 as no AI", () => {
    expect(normalizeAiUsage({ ...RAW, limit_tokens: null }).limitTokens).toBeNull();
    expect(normalizeAiUsage({ ...RAW, limit_tokens: 0 }).limitTokens).toBe(0);
  });

  it.each([
    ["a missing limit", { ...RAW, limit_tokens: undefined }],
    ["a string limit", { ...RAW, limit_tokens: "1000" }],
    ["a negative used", { ...RAW, used_tokens: -1 }],
    ["a fractional used", { ...RAW, used_tokens: 1.5 }],
    ["a zero window", { ...RAW, window_seconds: 0 }],
    ["no body", null],
  ])("throws on %s rather than guessing", (_, raw) => {
    expect(() => normalizeAiUsage(raw as never)).toThrow();
  });
});

describe("aiUsageState and aiUsagePercent", () => {
  it.each([
    [{ limitTokens: null, usedTokens: 5_000_000 }, "uncapped", null],
    [{ limitTokens: 0, usedTokens: 0 }, "none", null],
    [{ limitTokens: 1000, usedTokens: 0 }, "under", 0],
    [{ limitTokens: 1000, usedTokens: 799 }, "under", 79.9],
    [{ limitTokens: 1000, usedTokens: 800 }, "near", 80],
    [{ limitTokens: 1000, usedTokens: 1000 }, "over", 100],
    // A call admitted under the limit may settle past it: the meter stops at full.
    [{ limitTokens: 1000, usedTokens: 1500 }, "over", 100],
  ] as const)("%o is %s", (changes, state, percent) => {
    const u = usage(changes);
    expect(aiUsageState(u)).toBe(state);
    expect(aiUsagePercent(u)).toBe(percent);
  });
});

describe("formatting", () => {
  it.each([
    [2592000, "30 days"],
    [86400, "1 day"],
    [43200, "12 hours"],
    [3600, "1 hour"],
    [5400, "90 minutes"],
  ])("a window of %i seconds is %s", (seconds, label) => {
    expect(formatAiWindow(seconds)).toBe(label);
  });

  it("gives no reset for none or an unreadable time", () => {
    expect(formatAiReset(null)).toBeNull();
    expect(formatAiReset("not a time")).toBeNull();
    expect(formatAiReset("2027-01-13T12:00:00Z")).toMatch(/2027/);
  });
});

describe("what the tokens were spent on (brainstorm_server#228)", () => {
  const split = (by_use: unknown, used_tokens = 400) =>
    normalizeAiUsage({ ...RAW, used_tokens, by_use } as never).split;

  it("says nothing of it for a server that doesn't", () => {
    expect(normalizeAiUsage(RAW)).not.toHaveProperty("split");
  });

  it("puts papers first, then chats, writing help and the rest, whatever order they came in", () => {
    expect(
      split([
        { use: "other", tokens: 10 },
        { use: "words", tokens: 40 },
        { use: "chat", tokens: 100 },
        { use: "paper", tokens: 250 },
      ]),
    ).toEqual([
      { use: "paper", tokens: 250 },
      { use: "chat", tokens: 100 },
      { use: "words", tokens: 40 },
      { use: "other", tokens: 10 },
    ]);
  });

  it("counts a described photo as writing help, and a use it has no name for as other", () => {
    expect(
      split([
        { use: "words", tokens: 300 },
        { use: "photo", tokens: 60 },
        { use: "sculpture", tokens: 40 },
      ]),
    ).toEqual([
      { use: "words", tokens: 360 },
      { use: "other", tokens: 40 },
    ]);
  });

  it("leaves out a use that took nothing, and is empty when nothing was used", () => {
    expect(
      split([
        { use: "paper", tokens: 400 },
        { use: "chat", tokens: 0 },
      ]),
    ).toEqual([{ use: "paper", tokens: 400 }]);
    expect(split([], 0)).toEqual([]);
  });

  it.each([
    ["parts that don't add up to the total", [{ use: "paper", tokens: 399 }]],
    ["a part that is no count", [{ use: "paper", tokens: "400" }]],
    ["no list", "paper"],
  ])("keeps the total and shows no split for %s", (_, by_use) => {
    const read = normalizeAiUsage({ ...RAW, by_use } as never);
    expect(read.usedTokens).toBe(400);
    expect(read).not.toHaveProperty("split");
  });

  it("gives shares in whole percents that add up to 100", () => {
    const of = (...tokens: number[]) =>
      aiUsageShares(tokens.map((t, i) => ({ use: (["paper", "chat", "words"] as const)[i], tokens: t })));
    // 79.3, 18.4 and 2.3: rounded each on its own they make 99.
    expect(of(3_263_800, 755_700, 95_500)).toEqual(["79%", "19%", "2%"]);
    expect(of(1, 1, 1)).toEqual(["34%", "33%", "33%"]);
    expect(of(99_900, 100)).toEqual(["99%", "<1%"]);
    expect(of(5)).toEqual(["100%"]);
  });
});

describe("recent activity", () => {
  const at = (started_at: string, more: object = {}) => ({
    use: "paper",
    scheduled: false,
    started_at,
    tokens: 100,
    calls: 8,
    ...more,
  });

  it("reads each line, and leaves out one it can't", () => {
    expect(
      normalizeAiActivity([
        at("2026-12-31T08:02:11Z", { scheduled: true }),
        at("2026-12-30T10:00:00Z", { use: "photo", tokens: 7 }),
        at("no time"),
        at("2026-12-30T10:00:00Z", { tokens: -1 }),
        null,
      ]),
    ).toEqual([
      { use: "paper", scheduled: true, at: Date.parse("2026-12-31T08:02:11Z"), tokens: 100 },
      { use: "words", scheduled: false, at: Date.parse("2026-12-30T10:00:00Z"), tokens: 7 },
    ]);
  });

  it("goes under the day it was in, newest first: today, yesterday, a weekday, then a date", () => {
    const line = (iso: string): AiActivity => ({
      use: "chat",
      scheduled: false,
      at: new Date(iso).getTime(),
      tokens: 1,
    });
    const lines = [
      line("2026-12-31T09:00:00"),
      line("2026-12-31T00:10:00"),
      line("2026-12-30T23:50:00"),
      line("2026-12-25T12:00:00"),
      line("2026-12-24T12:00:00"),
    ];
    const days = aiActivityDays(lines, new Date("2026-12-31T12:00:00"), "en-US");
    expect(days.map((d) => [d.day, d.lines.length])).toEqual([
      ["Today", 2],
      ["Yesterday", 1],
      ["Friday", 1],
      ["Dec 24", 1],
    ]);
  });
});

describe("papersLeft", () => {
  const paper = (tokens: number): AiActivity => ({ use: "paper", scheduled: false, at: 0, tokens });

  it("is how many more papers of this reader's usual size fit", () => {
    // One stopped early and one very large: the usual one is still 100.
    const lines = [paper(5), paper(100), paper(100), paper(900), { ...paper(1), use: "chat" as const }];
    expect(papersLeft(usage({ usedTokens: 750 }), lines)).toBe(2);
    expect(papersLeft(usage({ usedTokens: 950 }), lines)).toBe(0);
  });

  it("isn't known with no paper to go by, or no limit", () => {
    expect(papersLeft(usage(), [])).toBeNull();
    expect(papersLeft(usage({ limitTokens: null }), [paper(100)])).toBeNull();
  });
});
