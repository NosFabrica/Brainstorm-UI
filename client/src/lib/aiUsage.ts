// What the AI usage meter shows, worked out from `GET /user/aiUsage` alone.
//
// The server meters every SoundAI call made for this reader and limits them by
// their Policy, over a rolling window (brainstorm_server ADR ai-gateway/0001).
// This file never computes a limit, a window or a reset: each is read off the
// answer. It only decides how full the meter is and which words go with it.

import type { AiUsageView } from "@/services/api/aiUsage";

export interface AiUsage {
  usedTokens: number;
  /** Null: no limit. 0: AI isn't part of this Policy. */
  limitTokens: number | null;
  windowSeconds: number;
  /** When enough usage ages out to allow another call; only set at the limit. */
  resetsAt: string | null;
  policy: string | null;
}

/** `none`: no AI on this Policy. `near`: 80% or more used. `over`: at the limit. */
export type AiUsageState = "uncapped" | "none" | "under" | "near" | "over";

/** The share of the limit at which the meter warns. */
export const NEAR_LIMIT = 0.8;

function count(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : null;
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
  return {
    usedTokens: used,
    limitTokens: limit,
    windowSeconds,
    resetsAt: typeof r.resets_at === "string" ? r.resets_at : null,
    policy: typeof r.policy === "string" ? r.policy : null,
  };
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
