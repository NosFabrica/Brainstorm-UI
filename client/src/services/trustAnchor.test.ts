// @vitest-environment jsdom
/**
 * The consent gate and the user-initiated NIP-85 publish, introduced when the
 * 10040 ask moved to the calculate step. The stakes: `shouldAutoPublishNip85`
 * decides whether we ever sign under the user's key without them clicking a
 * publish button, so an explicit decline must beat every implicit yes.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type * as Nostr from "./nostr";
import { ApiError } from "@/services/api";
import { scoringNotice } from "@/lib/scoringStart";
import { queryClient } from "@/lib/queryClient";
import { GRAPERANK_RESULT_KEY, grapeRankPollMs } from "@/services/queries/graperank";
import { accountKey } from "@/lib/accountStorage";

const triggerGrapeRank = vi.fn(async () => ({}));
const getUserHistory = vi.fn(async () => ({ data: {} }));
const signNip85 = vi.fn(async () => ({ id: "e".repeat(64), pubkey: "a".repeat(64) }));
const signNip85Deactivation = vi.fn(async (..._a: unknown[]) => ({ id: "d".repeat(64), pubkey: "a".repeat(64) }));
const publishToRelays = vi.fn<typeof Nostr.publishToRelays>(async () => ({ success: true }));
const fetchTrustProviderList = vi.fn(async (): Promise<{ tags: string[][] } | undefined> => undefined);
const probeTrustProviderList = vi.fn(
  async (..._a: unknown[]): Promise<{ event: { tags: string[][] } | undefined; provenAbsent: boolean }> => ({
    event: undefined,
    provenAbsent: false,
  }),
);
const fetchOutboxRelayList = vi.fn(async () => undefined);
const isUnlockCancelled = vi.fn((_e: unknown) => false);
const identityHas = vi.fn(() => false);
const isNip85Activated = vi.fn(() => false);
const markNip85Activated = vi.fn();
const clearNip85Activated = vi.fn();
const activeAccount = vi.fn((): { pubkey: string } | null => null);
const canSignSilently = vi.fn(async () => false);
const checkUserLists = vi.fn(async (..._a: unknown[]) => ({
  status: "none",
  designation: null as null | { key: string; relay: string },
}));
const listsToName = vi.fn(async (..._a: unknown[]) => null as null | { key: string; relay: string });

vi.mock("./api", async () => ({
  ApiError: (await import("./api/error")).ApiError,
  apiClient: {
    triggerGrapeRank: () => triggerGrapeRank(),
    getUserHistory: () => getUserHistory(),
  },
}));
vi.mock("./nostr", () => ({
  fetchOutboxRelayList: (...a: unknown[]) => fetchOutboxRelayList(...(a as [])),
  fetchTrustProviderList: (...a: unknown[]) => fetchTrustProviderList(...(a as [])),
  getNip85RelayUrl: () => "wss://nip85.example",
  probeTrustProviderList: (...a: unknown[]) => probeTrustProviderList(...a),
  publishToRelays: (...a: Parameters<typeof Nostr.publishToRelays>) => publishToRelays(...a),
  signNip85: (...a: unknown[]) => signNip85(...(a as [])),
  signNip85Deactivation: (...a: unknown[]) => signNip85Deactivation(...a),
}));
vi.mock("./trustLists", () => ({
  checkUserLists: (...a: unknown[]) => checkUserLists(...a),
  listsToName: (...a: unknown[]) => listsToName(...a),
}));
vi.mock("@/accounts/signing", () => ({
  activeAccount: () => activeAccount(),
  canSignSilently: () => canSignSilently(),
}));
vi.mock("@/accounts/backup", () => ({
  keyAccessMessage: (e: unknown) => (isUnlockCancelled(e) ? null : "Please try again."),
}));
vi.mock("@/accounts/display", () => ({
  identityHas: (...a: unknown[]) => identityHas(...(a as [])),
}));
vi.mock("@/lib/nip85Activation", () => ({
  isNip85Activated: (...a: unknown[]) => isNip85Activated(...(a as [])),
  markNip85Activated: (...a: unknown[]) => markNip85Activated(...(a as [])),
  clearNip85Activated: (...a: unknown[]) => clearNip85Activated(...(a as [])),
}));

import {
  checkExistingTrustProvider,
  deactivateBrainstormTrustAnchor,
  ensureBrainstormTrustAnchor,
  publishBrainstormTrustAnchor,
  shouldAutoPublishNip85,
  triggerScoringAndAnchor,
} from "./trustAnchor";
import { hasNip85Consent, recordNip85Consent } from "@/lib/nip85Consent";

const ME = "a".repeat(64);
const triggeredAt = (pk: string) => Number(localStorage.getItem(accountKey("brainstorm_calc_triggered_at", pk)) || 0);
const TA = "f".repeat(64);

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  identityHas.mockReturnValue(false);
  // Keeps `pollAndPublishTrustAnchor` a no-op so consenting trigger tests don't
  // leave a 15-second timer running behind the assertions.
  isNip85Activated.mockReturnValue(true);
  // clearAllMocks keeps implementations: by default the Map could not be read.
  probeTrustProviderList.mockResolvedValue({ event: undefined, provenAbsent: false });
});

describe("shouldAutoPublishNip85 — who may be published for without a click", () => {
  it("explicit consent enables it for any account type", () => {
    recordNip85Consent(ME, true);
    expect(shouldAutoPublishNip85(ME)).toBe(true);
  });

  it("never-asked + created in app keeps the legacy implicit consent", () => {
    identityHas.mockReturnValue(true);
    expect(shouldAutoPublishNip85(ME)).toBe(true);
  });

  it("an explicit decline beats createdInApp", () => {
    identityHas.mockReturnValue(true);
    recordNip85Consent(ME, false);
    expect(shouldAutoPublishNip85(ME)).toBe(false);
  });

  it("never-asked + external key stays manual-only", () => {
    expect(shouldAutoPublishNip85(ME)).toBe(false);
  });
});

describe("triggerScoringAndAnchor", () => {
  it("records the consent it was handed, then triggers scoring", async () => {
    await triggerScoringAndAnchor(ME, { nip85Consent: true });
    expect(hasNip85Consent(ME)).toBe(true);
    expect(triggerGrapeRank).toHaveBeenCalledTimes(1);
  });

  it("records a decline the same way", async () => {
    await triggerScoringAndAnchor(ME, { nip85Consent: false });
    expect(hasNip85Consent(ME)).toBe(false);
    expect(triggerGrapeRank).toHaveBeenCalledTimes(1);
  });

  it("legacy callers (no opts) leave the consent record untouched", async () => {
    await triggerScoringAndAnchor(ME);
    expect(localStorage.getItem(`brainstorm_nip85_consent:${ME}`)).toBeNull();
    expect(triggerGrapeRank).toHaveBeenCalledTimes(1);
  });

  it("a queued run says so", async () => {
    expect(await triggerScoringAndAnchor(ME)).toEqual({ status: "queued" });
  });

  it("a queued run restarts the status poll, even when its last answer was 'no run'", async () => {
    const invalidate = vi.spyOn(queryClient, "invalidateQueries");
    expect(grapeRankPollMs({ data: null }, triggeredAt(ME))).toBe(false);

    await triggerScoringAndAnchor(ME);

    expect(grapeRankPollMs({ data: null }, triggeredAt(ME))).not.toBe(false);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: GRAPERANK_RESULT_KEY });
    invalidate.mockRestore();
  });

  it("a refused run leaves the poll alone", async () => {
    triggerGrapeRank.mockRejectedValueOnce(new ApiError("nope", 500));
    const invalidate = vi.spyOn(queryClient, "invalidateQueries");

    await triggerScoringAndAnchor(ME);

    expect(grapeRankPollMs({ data: null }, triggeredAt(ME))).toBe(false);
    expect(invalidate).not.toHaveBeenCalledWith({ queryKey: GRAPERANK_RESULT_KEY });
    invalidate.mockRestore();
  });
});

/**
 * The server answers 409 FOLLOWS_NOT_READY while it hasn't the follow list yet.
 * The UI asks again after 5, 10 and 15 s, then leaves it to the Scheduler.
 */
describe("triggerScoringAndAnchor — follows not on the server yet", () => {
  const notReady = () => new ApiError("not ready", 409, "FOLLOWS_NOT_READY");

  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("retries after 5 s and queues one run once the follows land", async () => {
    triggerGrapeRank.mockRejectedValueOnce(notReady());
    const out = triggerScoringAndAnchor(ME);
    await vi.advanceTimersByTimeAsync(4999);
    expect(triggerGrapeRank).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(await out).toEqual({ status: "queued" });
    expect(triggerGrapeRank).toHaveBeenCalledTimes(2);
  });

  it("still not ready after 5, 10 and 15 s: hands over to the Scheduler, no fourth retry", async () => {
    triggerGrapeRank.mockRejectedValue(notReady());
    const out = triggerScoringAndAnchor(ME);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(await out).toEqual({ status: "followsNotReady" });
    expect(triggerGrapeRank).toHaveBeenCalledTimes(4);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(triggerGrapeRank).toHaveBeenCalledTimes(4);
    expect(localStorage.getItem(`brainstorm_calc_triggered_at:${ME}`)).toBeNull();
  });
});

describe("triggerScoringAndAnchor — someone else signed in meanwhile", () => {
  it("starts nothing for them", async () => {
    activeAccount.mockReturnValue({ pubkey: "f".repeat(64) });
    triggerGrapeRank.mockClear();
    expect(await triggerScoringAndAnchor("e".repeat(64))).toEqual({ status: "followsNotReady" });
    expect(triggerGrapeRank).not.toHaveBeenCalled();
    activeAccount.mockReturnValue(null);
  });
});

describe("triggerScoringAndAnchor — other refusals are told apart, not retried", () => {
  it.each([
    [403, "tooRecent"],
    [429, "rateLimited"],
  ] as const)("%s → %s", async (status, outcome) => {
    triggerGrapeRank.mockRejectedValueOnce(new ApiError("no", status));
    expect(await triggerScoringAndAnchor(ME)).toMatchObject({ status: outcome });
    expect(triggerGrapeRank).toHaveBeenCalledTimes(1);
  });

  it("a 429 for the manual quota is told apart from the short-wait limiter, with its reset", async () => {
    triggerGrapeRank.mockRejectedValueOnce(
      new ApiError(
        "Manual recalculation quota reached for tier 'Free': 3 per 7 days. Resets at 2026-12-09T12:00:00+00:00.",
        429,
      ),
    );
    const start = await triggerScoringAndAnchor(ME);
    expect(start).toMatchObject({ status: "quotaReached" });
    const notice = scoringNotice(start);
    expect(notice.description).toMatch(/Dec 9, 2026/);
    expect(notice.description).not.toMatch(/few minutes/);
    expect(notice.variant).toBeUndefined();
  });

  it("a limiter 429 keeps the short-wait copy", async () => {
    triggerGrapeRank.mockRejectedValueOnce(new ApiError("Please wait a few minutes before recalculating.", 429));
    expect(scoringNotice(await triggerScoringAndAnchor(ME)).description).toMatch(/few minutes/);
  });

  it("a 409 without FOLLOWS_NOT_READY is not taken for unready follows", async () => {
    triggerGrapeRank.mockRejectedValueOnce(new ApiError("conflict", 409, "OTHER"));
    expect(await triggerScoringAndAnchor(ME)).toMatchObject({ status: "failed" });
    expect(triggerGrapeRank).toHaveBeenCalledTimes(1);
  });

  it("FOLLOWS_NOT_READY on another status is not taken for unready follows", async () => {
    triggerGrapeRank.mockRejectedValueOnce(new ApiError("odd", 400, "FOLLOWS_NOT_READY"));
    expect(await triggerScoringAndAnchor(ME)).toMatchObject({ status: "failed" });
    expect(triggerGrapeRank).toHaveBeenCalledTimes(1);
  });

  it("anything else fails with the server's message", async () => {
    triggerGrapeRank.mockRejectedValueOnce(new Error("Brainstorm is temporarily unavailable."));
    expect(await triggerScoringAndAnchor(ME)).toEqual({
      status: "failed",
      message: "Brainstorm is temporarily unavailable.",
    });
  });
});

describe("publishBrainstormTrustAnchor — the user-initiated publish", () => {
  // The relays answered, and they hold no Map: a first one may be written.
  beforeEach(() => {
    probeTrustProviderList.mockResolvedValue({ event: undefined, provenAbsent: true });
  });

  /**
   * The new 10040 replaces the whole Map, so what it is merged into has to be
   * the Map — read, or proven absent. A read that came back empty because the
   * relays didn't answer is neither: published on, our rows alone would wipe
   * every other Assistant's. Deactivating already refuses on the same ground.
   */
  it("stops when their current Map can't be read: nothing signed, nothing changed", async () => {
    probeTrustProviderList.mockResolvedValue({ event: undefined, provenAbsent: false });
    const phases: string[] = [];

    const res = await publishBrainstormTrustAnchor(ME, TA, (p) => phases.push(p), { take: ["scores"] });

    expect(res).toEqual({
      status: "error",
      message: "Couldn't read your current Treasure Map. Nothing was changed.",
    });
    expect(signNip85).not.toHaveBeenCalled();
    expect(publishToRelays).not.toHaveBeenCalled();
    expect(markNip85Activated).not.toHaveBeenCalled();
    expect(phases).toEqual([]);
  });

  it("signs, publishes, marks activated, and narrates its phases", async () => {
    const phases: string[] = [];
    const res = await publishBrainstormTrustAnchor(ME, TA, (p) => phases.push(p));
    expect(res).toEqual({ status: "success" });
    expect(signNip85).toHaveBeenCalledWith(TA, "wss://nip85.example", { lists: null, existing: [], take: [] });
    expect(markNip85Activated).toHaveBeenCalledWith(ME);
    expect(phases).toEqual(["signing", "publishing"]);
  });

  /**
   * Fill empty, never take: a publish moves a duty away from another Assistant
   * only in the categories its caller chose — the Activate page's "Switch"
   * chooses Scores; the lists update and everything else choose nothing.
   */
  it("takes only the categories its caller chose, and nothing by default", async () => {
    await publishBrainstormTrustAnchor(ME, TA, undefined, { take: ["scores"] });
    expect(signNip85).toHaveBeenLastCalledWith(
      TA,
      "wss://nip85.example",
      expect.objectContaining({ take: ["scores"] }),
    );
    await publishBrainstormTrustAnchor(ME, TA);
    expect(signNip85).toHaveBeenLastCalledWith(TA, "wss://nip85.example", expect.objectContaining({ take: [] }));
  });

  // Adding the list rows must not cost the user anything already in their 10040.
  it("with lists, signs our rows merged into the 10040 they have", async () => {
    const LISTS = { key: "c".repeat(64), relay: "wss://nip85-staging.example" };
    const theirs = [["30383:rank", "f".repeat(64), "wss://elsewhere.example"]];
    probeTrustProviderList.mockResolvedValue({ event: { tags: theirs }, provenAbsent: false });

    const res = await publishBrainstormTrustAnchor(ME, TA, undefined, { lists: LISTS });

    expect(res).toEqual({ status: "success" });
    expect(signNip85).toHaveBeenCalledWith(TA, "wss://nip85.example", { lists: LISTS, existing: theirs, take: [] });
  });

  /**
   * The dashboard's Activate modal passes no `opts` at all. It used to publish
   * a declaration with no list rows, and the user was asked to update minutes
   * later — so saying nothing now means "name whatever lists they have".
   */
  it("a caller that says nothing about lists still names the ones the user has", async () => {
    const LISTS = { key: "c".repeat(64), relay: "wss://nip85-staging.example" };
    listsToName.mockResolvedValueOnce(LISTS);

    const res = await publishBrainstormTrustAnchor(ME, TA);

    expect(res).toEqual({ status: "success" });
    expect(signNip85).toHaveBeenCalledWith(TA, "wss://nip85.example", { lists: LISTS, existing: [], take: [] });
  });

  it("a caller that says null means it — no lists, no lookup", async () => {
    const res = await publishBrainstormTrustAnchor(ME, TA, undefined, { lists: null });

    expect(res).toEqual({ status: "success" });
    expect(listsToName).not.toHaveBeenCalled();
    expect(signNip85).toHaveBeenCalledWith(TA, "wss://nip85.example", { lists: null, existing: [], take: [] });
  });

  it("a refused signature is cancelled, not an error", async () => {
    signNip85.mockRejectedValueOnce(new Error("nope"));
    const res = await publishBrainstormTrustAnchor(ME, TA);
    expect(res).toEqual({ status: "cancelled", unlockDeclined: false, message: "Please try again." });
    expect(markNip85Activated).not.toHaveBeenCalled();
  });

  it("a declined unlock is flagged so callers can stay silent", async () => {
    signNip85.mockRejectedValueOnce(new Error("locked"));
    isUnlockCancelled.mockReturnValueOnce(true);
    const res = await publishBrainstormTrustAnchor(ME, TA);
    expect(res).toEqual({ status: "cancelled", unlockDeclined: true, message: null });
  });

  it("relay rejection surfaces the message and does not mark activated", async () => {
    publishToRelays.mockResolvedValueOnce({ success: false, error: "all relays refused" });
    const res = await publishBrainstormTrustAnchor(ME, TA);
    expect(res).toMatchObject({ status: "error", message: "all relays refused" });
    expect(markNip85Activated).not.toHaveBeenCalled();
  });

  // One silent relay held the button for 30 seconds (2026-09-18): the update
  // goes out asking for two confirmations and eight seconds a relay.
  it("publishes without waiting on the slowest relay", async () => {
    await publishBrainstormTrustAnchor(ME, TA);
    expect(publishToRelays).toHaveBeenCalledWith(expect.anything(), undefined, { need: 2, timeoutMs: 8000 });
  });

  it("a failed publish offers a retry that re-sends the same signed update — no second signature", async () => {
    publishToRelays
      .mockResolvedValueOnce({ success: false, error: "all relays refused" } as never)
      .mockResolvedValueOnce({ success: true } as never);

    const res = await publishBrainstormTrustAnchor(ME, TA);
    expect(res.status).toBe("error");
    const again = await (res as { retry: () => Promise<unknown> }).retry();

    expect(again).toEqual({ status: "success" });
    expect(signNip85).toHaveBeenCalledTimes(1);
    expect(publishToRelays).toHaveBeenCalledTimes(2);
    expect(publishToRelays.mock.calls[1][0]).toBe(publishToRelays.mock.calls[0][0]);
    expect(markNip85Activated).toHaveBeenCalledWith(ME);
  });
});

describe("checkExistingTrustProvider — the consent card's pre-check", () => {
  it("no 10040 on their outbox relays → none", async () => {
    expect(await checkExistingTrustProvider(ME, TA)).toBe("none");
    // The outbox list is warmed first so the 10040 read routes correctly.
    expect(fetchOutboxRelayList).toHaveBeenCalledWith(ME);
  });

  it("an exact Brainstorm declaration → brainstorm, recorded locally", async () => {
    fetchTrustProviderList.mockResolvedValueOnce({
      tags: [
        ["30382:rank", TA, "wss://nip85.example"],
        ["30382:followers", TA, "wss://nip85.example"],
      ],
    });
    expect(await checkExistingTrustProvider(ME, TA)).toBe("brainstorm");
    expect(markNip85Activated).toHaveBeenCalledWith(ME);
  });

  it("a declaration naming someone else → other, and the local flag is dropped", async () => {
    fetchTrustProviderList.mockResolvedValueOnce({ tags: [["30382:rank", "c".repeat(64), "wss://elsewhere"]] });
    expect(await checkExistingTrustProvider(ME, TA)).toBe("other");
    expect(markNip85Activated).not.toHaveBeenCalled();
    // A foreign declaration is definitive presence — the "activated" cache must
    // not keep claiming Brainstorm over it.
    expect(clearNip85Activated).toHaveBeenCalledWith(ME);
  });

  // Any 10040 is not enough — assistants are per-user keys, so even a
  // Brainstorm-relay-hinted declaration counts only when its rank pubkey IS
  // this user's assistant. Unverifiable (no ta_pubkey yet) reads as "other";
  // the card re-checks once /user/history delivers the key.
  it("without a ta_pubkey, an existing declaration is never 'already set'", async () => {
    fetchTrustProviderList.mockResolvedValue({ tags: [["30382:rank", "c".repeat(64), "wss://nip85.example"]] });
    expect(await checkExistingTrustProvider(ME)).toBe("other");
    expect(markNip85Activated).not.toHaveBeenCalled();
    // …but with no assistant key to compare against, "other" is a guess, not
    // evidence — the flag must survive it.
    expect(clearNip85Activated).not.toHaveBeenCalled();
  });

  it("rank pubkey equal to the assistant counts even when the strict relay check fails", async () => {
    fetchTrustProviderList.mockResolvedValueOnce({ tags: [["30382:rank", TA, "wss://elsewhere"]] });
    expect(await checkExistingTrustProvider(ME, TA)).toBe("brainstorm");
    // …but only the strict both-tags+relay match is recorded as published fact.
    expect(markNip85Activated).not.toHaveBeenCalled();
  });
});

/**
 * The automatic publish path (background poll + app-load self-heal) versus a
 * foreign declaration. "Not using Brainstorm" alone cannot tell "no
 * 10040" from "a 10040 naming someone else" — and only the second must stop
 * the publish: the user's on-relay declaration takes precedence over anything
 * this app decided in the background.
 */
describe("ensureBrainstormTrustAnchor — the on-relay 10040 wins", () => {
  beforeEach(() => {
    isNip85Activated.mockReturnValue(false);
    activeAccount.mockReturnValue({ pubkey: ME });
    canSignSilently.mockResolvedValue(true);
    // clearAllMocks keeps implementations — pin the inert defaults so a
    // persistent mockResolvedValue can't leak between these tests.
    fetchTrustProviderList.mockResolvedValue(undefined);
    // The relays answered, and they hold no Map.
    probeTrustProviderList.mockResolvedValue({ event: undefined, provenAbsent: true });
  });

  it("backs off from a declaration naming a different assistant — never a silent replace", async () => {
    probeTrustProviderList.mockResolvedValue({
      event: { tags: [["30382:rank", "c".repeat(64), "wss://elsewhere"]] },
      provenAbsent: false,
    });

    await ensureBrainstormTrustAnchor(ME, TA);

    expect(signNip85).not.toHaveBeenCalled();
    expect(publishToRelays).not.toHaveBeenCalled();
    expect(markNip85Activated).not.toHaveBeenCalled();
  });

  it("records an existing Brainstorm declaration and stops", async () => {
    probeTrustProviderList.mockResolvedValue({
      event: {
        tags: [
          ["30382:rank", TA, "wss://nip85.example"],
          ["30382:followers", TA, "wss://nip85.example"],
        ],
      },
      provenAbsent: false,
    });

    await ensureBrainstormTrustAnchor(ME, TA);

    expect(markNip85Activated).toHaveBeenCalledWith(ME);
    expect(signNip85).not.toHaveBeenCalled();
  });

  it("publishes when relays hold no declaration at all", async () => {
    await ensureBrainstormTrustAnchor(ME, TA);

    expect(signNip85).toHaveBeenCalledWith(TA, "wss://nip85.example", { lists: null, existing: [], take: [] });
    expect(markNip85Activated).toHaveBeenCalledWith(ME);
  });
  /**
   * Two callers at once — the post-score poll and the app-load self-heal
   * (AutoActivateBrainstorm) — each read "none" and each signed: two kind
   * 10040s, signed without the user, for one activation.
   */
  it("signs once when two callers ask at the same time", async () => {
    await Promise.all([ensureBrainstormTrustAnchor(ME, TA), ensureBrainstormTrustAnchor(ME, TA)]);

    expect(signNip85).toHaveBeenCalledTimes(1);
    expect(publishToRelays).toHaveBeenCalledTimes(1);
  });

  // Nobody is present to retry, and "found nothing" is also what a missed read
  // looks like. Started from nothing, our rows would replace their whole Map.
  it("does nothing when the Map can't be read", async () => {
    probeTrustProviderList.mockResolvedValue({ event: undefined, provenAbsent: false });

    await ensureBrainstormTrustAnchor(ME, TA);

    expect(signNip85).not.toHaveBeenCalled();
    expect(publishToRelays).not.toHaveBeenCalled();
    expect(markNip85Activated).not.toHaveBeenCalled();
  });

  it("backs off from Scores another Assistant holds through a broader key", async () => {
    probeTrustProviderList.mockResolvedValue({ event: { tags: [["*", "c".repeat(64), ""]] }, provenAbsent: false });

    await ensureBrainstormTrustAnchor(ME, TA);

    expect(signNip85).not.toHaveBeenCalled();
  });

  // A Map that gives Scores to nobody still has rows — another Assistant's
  // Lists, say. Ours are merged into it; it is never replaced.
  it("merges into a Map that gives Scores to nobody", async () => {
    const theirs = [["30392", "c".repeat(64), "wss://elsewhere"]];
    probeTrustProviderList.mockResolvedValue({ event: { tags: theirs }, provenAbsent: false });

    await ensureBrainstormTrustAnchor(ME, TA);

    expect(signNip85).toHaveBeenCalledWith(TA, "wss://nip85.example", { lists: null, existing: theirs, take: [] });
  });
});

describe("deactivateBrainstormTrustAnchor — stop naming Brainstorm, keep everyone else", () => {
  it("signs their 10040 minus our rows, publishes with the quorum, clears the flag", async () => {
    const tags = [
      ["30382:rank", TA, "wss://nip85.example"],
      ["30383:rank", "b".repeat(64), "wss://elsewhere.example"],
    ];
    probeTrustProviderList.mockResolvedValueOnce({ event: { tags }, provenAbsent: false });
    const phases: string[] = [];

    const res = await deactivateBrainstormTrustAnchor(ME, TA, (p) => phases.push(p));

    expect(res).toEqual({ status: "success" });
    expect(signNip85Deactivation).toHaveBeenCalledWith(TA, tags);
    expect(publishToRelays).toHaveBeenCalledWith(expect.anything(), undefined, { need: 2, timeoutMs: 8000 });
    expect(clearNip85Activated).toHaveBeenCalledWith(ME);
    expect(phases).toEqual(["signing", "publishing"]);
  });

  // "Not loaded" and "declared nothing" look the same; publishing on a guess
  // would wipe rows declared elsewhere.
  it("refuses when the current 10040 can't be read", async () => {
    probeTrustProviderList.mockResolvedValueOnce({ event: undefined, provenAbsent: false });

    const res = await deactivateBrainstormTrustAnchor(ME, TA);

    expect(res).toMatchObject({ status: "error" });
    expect(signNip85Deactivation).not.toHaveBeenCalled();
    expect(publishToRelays).not.toHaveBeenCalled();
    expect(clearNip85Activated).not.toHaveBeenCalled();
  });

  it("relays proving there is no 10040 clear the flag without signing anything", async () => {
    probeTrustProviderList.mockResolvedValueOnce({ event: undefined, provenAbsent: true });

    const res = await deactivateBrainstormTrustAnchor(ME, TA);

    expect(res).toEqual({ status: "success" });
    expect(signNip85Deactivation).not.toHaveBeenCalled();
    expect(publishToRelays).not.toHaveBeenCalled();
    expect(clearNip85Activated).toHaveBeenCalledWith(ME);
  });

  it("a signing failure carries its reason", async () => {
    probeTrustProviderList.mockResolvedValueOnce({ event: { tags: [] }, provenAbsent: false });
    signNip85Deactivation.mockRejectedValueOnce(new Error("bunker unreachable"));

    expect(await deactivateBrainstormTrustAnchor(ME, TA)).toEqual({
      status: "cancelled",
      unlockDeclined: false,
      message: "Please try again.",
    });
  });

  it("a failed publish offers a retry of the same signed event and keeps the flag", async () => {
    probeTrustProviderList.mockResolvedValueOnce({
      event: { tags: [["30382:rank", TA, "wss://nip85.example"]] },
      provenAbsent: false,
    });
    publishToRelays
      .mockResolvedValueOnce({ success: false, error: "all relays refused" } as never)
      .mockResolvedValueOnce({ success: true } as never);

    const res = await deactivateBrainstormTrustAnchor(ME, TA);
    expect(res.status).toBe("error");
    expect(clearNip85Activated).not.toHaveBeenCalled();
    const again = await (res as { retry: () => Promise<unknown> }).retry();

    expect(again).toEqual({ status: "success" });
    expect(signNip85Deactivation).toHaveBeenCalledTimes(1);
    expect(publishToRelays.mock.calls[1][0]).toBe(publishToRelays.mock.calls[0][0]);
    expect(clearNip85Activated).toHaveBeenCalledWith(ME);
  });
});
