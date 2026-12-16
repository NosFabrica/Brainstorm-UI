import { describe, expect, it } from "vitest";
import { aiUsagePercent, aiUsageState, formatAiReset, formatAiWindow, normalizeAiUsage, type AiUsage } from "./aiUsage";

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
