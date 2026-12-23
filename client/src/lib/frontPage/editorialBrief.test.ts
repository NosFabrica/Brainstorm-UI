import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import brief from "./editorial.md?raw";
import { PLAN_INSTRUCTION } from "./plan";

/**
 * The hash of the brief's trimmed text, so it changes only on purpose. Amethyst's `EditorialBrief.kt`
 * pins its own (EditorialBriefTest). The two were one text, f3b16ee7, until this one stopped asking
 * for "the thread" and "why it is on this page". It also leaves the facts of streams, listings
 * and events to the app (./columns).
 */
const BRIEF_SHA256 = "82b5c487945515d022ee68f73860b247f9c4c1d27ccfad869a1e98e618744329";

describe("the editorial brief", () => {
  it("changes only on purpose", () => {
    expect(createHash("sha256").update(brief.trim(), "utf8").digest("hex")).toBe(BRIEF_SHA256);
  });

  it("asks what happened, not for a thread between posts or why a story matters", () => {
    for (const asked of [/the\s+thread\s+between/, /why\s+it\s+is\s+(on\s+this\s+page|worth)/])
      expect(brief).not.toMatch(asked);
    expect(PLAN_INSTRUCTION).not.toContain("why it leads");
    for (const text of [brief, PLAN_INSTRUCTION]) {
      expect(text.replace(/\s+/g, " ")).toContain("Two posts that only share a subject are two stories.");
    }
  });

  it("carries no corrections that contradict it", () => {
    // Folded into the body: no stacked corrections, no promise the app does not keep.
    for (const gone of [
      "Corrections for this harness",
      "Step 5",
      "both light and dark themes",
      "og:title",
      "twitter:",
      "UTC",
      "NO CONTINUITY",
      "thrown away",
      "second refusal",
      "jumble",
      "njump",
      "zap.stream",
      "shopstr",
    ]) {
      expect(brief, gone).not.toContain(gone);
    }
    for (const kept of [
      "Vol. I · No. N",
      '<style id="house"></style>',
      "<!-- sections:",
      "Every `<img>` has an `alt`",
      "Never describe a picture you have not seen",
      "a quote that fails is sent back to you to fix",
      "## The Kitchen",
      "Never invent a quantity",
      "<CITE_BASE><64-hex-event-id>",
      "<PROFILE_BASE><64-hex>",
    ]) {
      expect(brief, kept).toContain(kept);
    }
  });
});
