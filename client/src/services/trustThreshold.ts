import { activePubkey } from "@/accounts/display";

/** The presets anyone can pick. */
export type BuiltinPreset = "relax" | "default" | "strict";
/** What an account can be saved on: a built-in preset, or its own weights. */
export type TrustPreset = BuiltinPreset | "custom";

export const BUILTIN_PRESETS: readonly BuiltinPreset[] = ["relax", "default", "strict"];

const STORAGE_KEY = "brainstorm_trust_preset";
const LEGACY_CUSTOM_KEY = "brainstorm_trust_custom";

try {
  if (typeof localStorage !== "undefined" && localStorage.getItem(LEGACY_CUSTOM_KEY) !== null) {
    localStorage.removeItem(LEGACY_CUSTOM_KEY);
  }
} catch {}

// No flat per-preset "verified threshold" here, deliberately: a preset carries
// three per-relationship cutoffs (follower / muter / reporter) that the server
// resolves, and flattening them to one number is what made the page disagree
// with the profile's published Trusted Assertion. Ask the backend — section
// counts from /stats, per-row verdicts from `verified`/`tier` on /connections.

// The DEFAULT preset's follower cutoff, mirroring `DEFAULT_VERIFIED_THRESHOLD`
// in `app/core/tier_thresholds.py`. ONLY for badges handed a bare score with no
// observer context (note cards, search rows, OG images) — there's no response to
// read a `verified`/`tier` off. Wherever the backend can answer, use its answer.
export const DEFAULT_VERIFIED_LINE = 0.02;

// Tier-band lower bounds. Keys match the GR `count_values` / backend
// `ConnectionTierCounts` bucket names — each value is the lower bound of
// the bucket it names (influence >= TIER_THRESHOLDS.high → tier "high",
// >= .medium_high → tier "medium_high", etc.). Kept in sync with
// `app/core/tier_thresholds.py` on the backend. Fixed, not preset-driven —
// the preset moves the verified line under them, which is the server's call.
export const TIER_THRESHOLDS = {
  high: 0.5,
  medium_high: 0.2,
  medium: 0.07,
} as const;

// Single source of truth for trust-tier colors — shared by the dashboard's
// Network Composition breakdown and the public-page Web of Trust bar so the two
// can never drift. Keep these in sync with nothing else: everything reads here.
// Brand-aligned trust ramp (Design System v1.0): the two highest tiers use the
// brand's Aurora Purple → Aurora Cyan (purple & cyan are "reserved for trust,
// interaction and focus"); neutral is a muted brand violet; the low/flagged
// tiers keep their semantic warning hues (amber/red) and unverified is a brand
// grey. Single source of truth — dashboard Network Composition, the WoT bar, and
// the VerificationCoin all read here.
export const TRUST_TIER_COLORS = {
  highlyTrusted: "#7237ff", // Aurora Purple
  trusted: "#13d2e5", // Aurora Cyan
  neutral: "#665487", // Muted Violet
  lowTrust: "#f59e0b", // amber (semantic caution — unchanged)
  unverified: "#8c929e", // Neutral Grey (brand)
  flagged: "#ef4444", // red (semantic danger — unchanged; public pages surface this as the flag banner)
} as const;

/**
 * What each tier is CALLED on screen. One place, because the labels had drifted
 * into three copies — `share/TrustScoreBadge`, `share/EventThread` and
 * `ConnectionListPage` each carried their own list, with different key
 * vocabularies, and renaming a tier meant finding all three.
 *
 * The words moved off "trust" deliberately (team feedback): a tier label is the
 * app telling you a PERSON is "Trusted", which is exactly the claim a user is
 * entitled to argue with — and it contradicted the score's own name, which has
 * been "Verification Score" all along. "Verified" is what the explainer already
 * says the number measures.
 *
 * These are LABELS ONLY. The keys they hang off feed colour lookup and
 * thresholds; never rename those to match.
 */
export const TIER_LABELS = {
  high: "Highly verified",
  trusted: "Verified",
  neutral: "Neutral",
  low: "Limited",
  unverified: "Unverified",
} as const;

const BACKEND_TO_PRESET: Record<string, TrustPreset> = {
  PERMISSIVE: "relax",
  DEFAULT: "default",
  RESTRICTIVE: "strict",
  CUSTOM: "custom",
};

export type BackendPreset = "PERMISSIVE" | "DEFAULT" | "RESTRICTIVE" | "CUSTOM";

const PRESET_TO_BACKEND: Record<TrustPreset, BackendPreset> = {
  relax: "PERMISSIVE",
  default: "DEFAULT",
  strict: "RESTRICTIVE",
  custom: "CUSTOM",
};

export function presetFromBackend(value: string | null | undefined): TrustPreset {
  if (!value) return "default";
  const upper = value.toUpperCase();
  return BACKEND_TO_PRESET[upper] ?? "default";
}

export function presetToBackend(preset: TrustPreset): BackendPreset {
  return PRESET_TO_BACKEND[preset];
}

// Scope the preference per signed-in pubkey (or "anon" when logged out) so a
// second account on the same browser doesn't inherit or overwrite the first
// one's filter setting.
function scopedKey(): string {
  let who = "anon";
  try {
    who = activePubkey() || "anon";
  } catch {}
  return `${STORAGE_KEY}:${who}`;
}

/** This device's feed filter. It follows a built-in preset; custom weights have
 * no feed floor of their own, so an account on Custom filters as Default. */
export function getActivePreset(): BuiltinPreset {
  try {
    const stored = localStorage.getItem(scopedKey());
    if (stored === "relax" || stored === "default" || stored === "strict") return stored;
  } catch {}
  return "default";
}

export function setActivePreset(preset: TrustPreset): void {
  try {
    localStorage.setItem(scopedKey(), preset === "custom" ? "default" : preset);
  } catch {}
}

const PRESET_DISPLAY_LABEL: Record<TrustPreset, string> = {
  relax: "Relax",
  default: "Default",
  strict: "Strict",
  custom: "Custom",
};

export function presetDisplayLabel(preset: TrustPreset): string {
  return PRESET_DISPLAY_LABEL[preset];
}

/**
 * The one-line "what does this mean" for each preset, matching the Trust
 * Perspective control in Settings.
 *
 * Label AND description live here because the same three presets are surfaced in
 * several places (Settings' Trust Perspective, the topic-page filter, PresetBadge
 * on Insights) and they had already drifted: the topic page called them
 * Wide/Balanced/Strict while Settings called the identical values
 * Relax/Default/Strict. A user who picked "Relax" in Settings then saw "Wide"
 * selected on a topic page — same setting, two vocabularies. Anything showing a
 * preset to a human reads these, so it can't drift again.
 */
const PRESET_DESCRIPTION: Record<TrustPreset, string> = {
  relax: "More trusting",
  default: "Balanced",
  strict: "Safety-first",
  custom: "Your own weights",
};

export function presetDescription(preset: TrustPreset): string {
  return PRESET_DESCRIPTION[preset];
}

export function presetDisplayLabelFromBackend(value: string | null | undefined): string | null {
  if (!value) return null;
  const upper = value.toUpperCase();
  if (!(upper in BACKEND_TO_PRESET)) return null;
  return PRESET_DISPLAY_LABEL[BACKEND_TO_PRESET[upper]];
}
