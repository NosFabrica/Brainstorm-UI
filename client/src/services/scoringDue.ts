/**
 * Scores still to start for follows just published. Onboarding lets the person move on once the
 * relays have the follow list, and starts the run behind the next page, once the server has it
 * too: a tab closed in those seconds would never ask for it. So it is written down here first,
 * and the next visit on this device picks it up (components/AutoResumeScoring).
 */
import { activeAccount } from "@/accounts/signing";
import { accountKey } from "@/lib/accountStorage";
import { loadKnownFollowList } from "@/lib/followStore";
import { runOf } from "@/lib/graperankRun";
import { queryClient } from "@/lib/queryClient";
import type { ScoringStart } from "@/lib/scoringStart";
import { grapeRankResultOptions, serverMs } from "@/services/queries/graperank";
import { type FollowListDelivery, ingestFollowList } from "@/services/socialActions";
import { triggerScoringAndAnchor } from "@/services/trustAnchor";

/** After this long the server's Scheduler has long had the account: nothing left to pick up. */
const KEEP_MS = 7 * 24 * 60 * 60_000;

const rowOf = (pubkey: string) => accountKey("brainstorm_scoring_due", pubkey);

function writeDue(pubkey: string, at = Date.now()): void {
  try {
    localStorage.setItem(rowOf(pubkey), String(at));
  } catch {
    /* private browsing */
  }
}

function forgetDue(pubkey: string): void {
  try {
    localStorage.removeItem(rowOf(pubkey));
  } catch {
    /* private browsing */
  }
}

/** When it was written down, or null when there is nothing to start. */
export function scoringDueSince(pubkey: string): number | null {
  try {
    const at = Number(localStorage.getItem(rowOf(pubkey)));
    if (!at) return null;
    if (Date.now() - at < KEEP_MS) return at;
    forgetDue(pubkey);
  } catch {
    /* private browsing */
  }
  return null;
}

/** Accounts whose start is under way in this tab. */
const underWay = new Set<string>();

/** The start is settled when the server answered it, one way or another: only what may still work is kept. */
const mayStillStart = ({ status }: ScoringStart) =>
  status === "failed" || status === "rateLimited" || status === "followsNotReady";

async function startOnceHeld(
  pubkey: string,
  followList: Promise<FollowListDelivery> | undefined,
  opts?: { nip85Consent?: boolean },
  /** When an earlier start still owed was written down. */
  owed: number | null = null,
): Promise<ScoringStart> {
  underWay.add(pubkey);
  try {
    const delivery = await followList;
    if (delivery !== "ingested") {
      // Nothing new was published ("unchanged"): only what was owed before is left to come back for.
      if (delivery !== "notIngested") {
        if (owed === null) forgetDue(pubkey);
        else writeDue(pubkey, owed);
      }
      return { status: "followsNotReady" };
    }
    const start = await triggerScoringAndAnchor(pubkey, opts);
    if (!mayStillStart(start)) forgetDue(pubkey);
    return start;
  } finally {
    underWay.delete(pubkey);
  }
}

/** Start their scores once the server holds the follows just published. Survives the tab closing meanwhile. */
export function scoreOnceHeld(
  pubkey: string,
  followList: Promise<FollowListDelivery> | undefined,
  opts?: { nip85Consent?: boolean },
): Promise<ScoringStart> {
  const owed = scoringDueSince(pubkey);
  writeDue(pubkey);
  return startOnceHeld(pubkey, followList, opts, owed);
}

/** Pick up a start an earlier visit left behind. Null when there is none, or a run has begun since. */
export async function resumeScoring(pubkey: string): Promise<ScoringStart | null> {
  const since = scoringDueSince(pubkey);
  if (since === null || underWay.has(pubkey)) return null;
  const signed = loadKnownFollowList(pubkey)?.event;
  if (!signed?.sig) {
    forgetDue(pubkey);
    return null;
  }
  underWay.add(pubkey);
  const latest = await queryClient.fetchQuery(grapeRankResultOptions()).catch(() => undefined);
  // The answer, and what is sent next, are whoever's is signed in now.
  const active = activeAccount()?.pubkey;
  if (active && active !== pubkey) {
    underWay.delete(pubkey);
    return null;
  }
  const began = serverMs(runOf<{ status?: unknown; created_at?: unknown }>(latest)?.created_at);
  if (began !== null && began >= since) {
    underWay.delete(pubkey);
    forgetDue(pubkey);
    return null;
  }
  // The server keeps the newer list, so one it has already costs nothing.
  return startOnceHeld(
    pubkey,
    ingestFollowList({ ...signed }).then((took) => (took ? "ingested" : "notIngested")),
  );
}
