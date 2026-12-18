import { formatDuration } from "@/lib/schedulingDurations";

/** The server keeps both AI fields in INTEGER columns: past this is a 422. */
export const AI_INT_MAX = 2_147_483_647;

/** A new Policy's AI window when the admin leaves it alone: the server's own default. */
export const AI_DEFAULT_WINDOW_SECONDS = 2_592_000;

const COMPACT = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });

/**
 * A Policy's Brainstorm AI allowance, for the admin table. `undefined` is a
 * server older than the AI gateway, which reports neither field.
 */
export function formatAiLimit(limit: number | null | undefined, windowSeconds: number | undefined): string {
  if (limit === undefined) return "—";
  if (limit === null) return "No limit";
  if (limit === 0) return "Off";
  const tokens = `${COMPACT.format(limit)} tokens`;
  return windowSeconds ? `${tokens} / ${formatDuration(windowSeconds)}` : tokens;
}
