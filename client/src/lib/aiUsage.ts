// What the AI usage meter shows, worked out from `GET /user/aiUsage` alone.
//
// The server meters every SoundAI call made for this reader and limits them by
// their Policy, over a rolling window (brainstorm_server ADR ai-gateway/0001).
// This file never computes a limit, a window or a reset: each is read off the
// answer. It only decides how full the meter is and which words go with it.

import type { AiActivityView, AiUsageView } from "@/services/api/aiUsage";

/** What a call was for, in the order it is listed. `other`: a use this build has no name for. */
export const AI_USES = ["paper", "chat", "words", "other"] as const;
export type AiUse = (typeof AI_USES)[number];

export interface AiUsePart {
  use: AiUse;
  tokens: number;
}

/** One paper, chat or bit of writing help. */
export interface AiActivity {
  use: AiUse;
  /** Made for the reader by a service on their schedule, not asked for in the app. */
  scheduled: boolean;
  /** When it began, in milliseconds. */
  at: number;
  tokens: number;
}

export interface AiUsage {
  usedTokens: number;
  /** Null: no limit. 0: AI isn't part of this Policy. */
  limitTokens: number | null;
  windowSeconds: number;
  /** When enough usage ages out to allow another call; only set at the limit. */
  resetsAt: string | null;
  policy: string | null;
  /**
   * What the tokens were spent on: the parts add up to `usedTokens`. Absent where the server
   * doesn't say (brainstorm_server#228), and the meter is then the total alone.
   */
  split?: AiUsePart[];
}

/** `none`: no AI on this Policy. `near`: 80% or more used. `over`: at the limit. */
export type AiUsageState = "uncapped" | "none" | "under" | "near" | "over";

/** The share of the limit at which the meter warns. */
export const NEAR_LIMIT = 0.8;

function count(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : null;
}

/** A described photo is help with writing a post, so it is counted as that. */
function readUse(value: unknown): AiUse {
  if (value === "photo") return "words";
  return AI_USES.find((use) => use === value) ?? "other";
}

/** The split, or null where there is none to trust: one that doesn't add up would contradict the total above it. */
function readSplit(raw: unknown, used: number): AiUsePart[] | null {
  if (!Array.isArray(raw)) return null;
  const totals = new Map<AiUse, number>();
  for (const part of raw as ({ use?: unknown; tokens?: unknown } | null)[]) {
    const tokens = count(part?.tokens);
    if (tokens === null) return null;
    const use = readUse(part?.use);
    totals.set(use, (totals.get(use) ?? 0) + tokens);
  }
  const parts = AI_USES.map((use) => ({ use, tokens: totals.get(use) ?? 0 })).filter(({ tokens }) => tokens > 0);
  return parts.reduce((sum, { tokens }) => sum + tokens, 0) === used ? parts : null;
}

/**
 * The server's answer, checked. A malformed one throws rather than guessing,
 * because a bad limit read as "no limit" would tell someone they have AI left
 * when they don't.
 */
export function normalizeAiUsage(raw: AiUsageView | null | undefined): AiUsage {
  const r = (raw ?? {}) as Partial<Record<keyof AiUsageView, unknown>>;
  const used = count(r.used_tokens);
  const limit = r.limit_tokens === null ? null : count(r.limit_tokens);
  const windowSeconds = count(r.window_seconds);
  if (used === null || (r.limit_tokens !== null && limit === null) || windowSeconds === null || windowSeconds === 0) {
    throw new Error("Unexpected AI usage answer");
  }
  const split = readSplit(r.by_use, used);
  return {
    usedTokens: used,
    limitTokens: limit,
    windowSeconds,
    resetsAt: typeof r.resets_at === "string" ? r.resets_at : null,
    policy: typeof r.policy === "string" ? r.policy : null,
    ...(split && { split }),
  };
}

/** The reader's recent activity, checked: a line that can't be read is left out, as the total is said elsewhere. */
export function normalizeAiActivity(raw: readonly (AiActivityView | null)[]): AiActivity[] {
  return raw.flatMap((line) => {
    const at = typeof line?.started_at === "string" ? Date.parse(line.started_at) : NaN;
    const tokens = count(line?.tokens);
    if (!line || Number.isNaN(at) || tokens === null) return [];
    return [{ use: readUse(line.use), scheduled: line.scheduled === true, at, tokens }];
  });
}

/**
 * Each part's share, in whole percents that add up to 100: the largest remainders are the ones
 * rounded up. A part too small for one says so, at the largest part's expense.
 */
export function aiUsageShares(parts: readonly AiUsePart[]): string[] {
  const all = parts.reduce((sum, { tokens }) => sum + tokens, 0);
  if (!all) return parts.map(() => "0%");
  const exact = parts.map(({ tokens }) => (tokens / all) * 100);
  const whole = exact.map(Math.floor);
  const short = 100 - whole.reduce((sum, x) => sum + x, 0);
  const byRemainder = exact.map((x, i) => ({ i, rest: x - Math.floor(x) })).sort((a, b) => b.rest - a.rest);
  for (const { i } of byRemainder.slice(0, short)) whole[i] += 1;
  whole[whole.indexOf(Math.max(...whole))] -= whole.filter((x) => x === 0).length;
  return whole.map((x) => (x === 0 ? "<1%" : `${x}%`));
}

/** The lines under the day each began, in the order given: "Today", "Yesterday", a weekday within the week, a date. */
export function aiActivityDays(
  lines: readonly AiActivity[],
  now = new Date(),
  locale?: string,
): { day: string; lines: AiActivity[] }[] {
  const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days: { start: number; day: string; lines: AiActivity[] }[] = [];
  for (const line of lines) {
    const date = new Date(line.at);
    const start = midnight(date);
    const last = days.at(-1);
    if (last?.start === start) {
      last.lines.push(line);
      continue;
    }
    // Rounded: a day the clocks change is an hour off 24.
    const ago = Math.round((midnight(now) - start) / 86_400_000);
    const day =
      ago <= 0
        ? "Today"
        : ago === 1
          ? "Yesterday"
          : ago < 7
            ? date.toLocaleDateString(locale, { weekday: "long" })
            : date.toLocaleDateString(locale, { month: "short", day: "numeric" });
    days.push({ start, day, lines: [line] });
  }
  return days.map(({ day, lines: of }) => ({ day, lines: of }));
}

/**
 * About how many more papers what is left would make, by the size of this reader's own: the middle
 * one, so a print stopped early or a very long one doesn't move it. Null with no paper to go by.
 */
export function papersLeft(usage: AiUsage, lines: readonly AiActivity[]): number | null {
  if (usage.limitTokens === null) return null;
  const sizes = lines
    .filter(({ use, tokens }) => use === "paper" && tokens > 0)
    .map(({ tokens }) => tokens)
    .sort((a, b) => a - b);
  if (!sizes.length) return null;
  return Math.floor(Math.max(0, usage.limitTokens - usage.usedTokens) / sizes[Math.floor(sizes.length / 2)]);
}

export function aiUsageState(usage: AiUsage): AiUsageState {
  const { usedTokens, limitTokens } = usage;
  if (limitTokens === null) return "uncapped";
  if (limitTokens === 0) return "none";
  if (usedTokens >= limitTokens) return "over";
  return usedTokens >= limitTokens * NEAR_LIMIT ? "near" : "under";
}

/** How full the meter is, 0–100. Uncapped and no-AI have no meter. */
export function aiUsagePercent(usage: AiUsage): number | null {
  const { usedTokens, limitTokens } = usage;
  if (limitTokens === null || limitTokens === 0) return null;
  return Math.min(100, (usedTokens / limitTokens) * 100);
}

export function formatTokens(tokens: number): string {
  return new Intl.NumberFormat().format(tokens);
}

/** "30 days", "1 day", "12 hours", "90 minutes": the window as the Policy sets it. */
export function formatAiWindow(seconds: number): string {
  const unit = (n: number, word: string) => `${formatTokens(n)} ${word}${n === 1 ? "" : "s"}`;
  if (seconds % 86400 === 0) return unit(seconds / 86400, "day");
  if (seconds % 3600 === 0) return unit(seconds / 3600, "hour");
  return unit(Math.max(1, Math.round(seconds / 60)), "minute");
}

/** The reset instant in the reader's own time zone, or null if unreadable. */
export function formatAiReset(iso: string | null): string | null {
  if (!iso) return null;
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return null;
  return at.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}
