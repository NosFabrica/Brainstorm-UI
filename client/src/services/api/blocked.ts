/**
 * Admin calls for blocked accounts (brainstorm_server `/admin/blocked`): accounts
 * Brainstorm doesn't show, held at rank 0. The check every read goes through is
 * lib/blockedAccounts.
 */
import { adminRequest, type ZeroReport } from "./compromised";
import { jsonBody } from "./core";

export interface BlockedPubkey {
  pubkey: string;
  /** Our own case number; the server takes nothing else about why. */
  case_ref: string | null;
  added_by: string | null;
  created_at: string;
  updated_at: string;
  zero_requested_at?: string | null;
  last_zeroed_at: string | null;
  last_zero_report: ZeroReport | null;
}

/** What the server takes as a case number: no link, no event id. */
export const CASE_REF = /^[A-Za-z0-9 #_-]{1,40}$/;

export const blockedApi = {
  async listBlocked(): Promise<BlockedPubkey[]> {
    return adminRequest("/admin/blocked", "Failed to load blocked accounts");
  },

  /** Block an account, or zero its scores again. Answers before the zeroing ends. */
  async blockAccount(pubkey: string, caseRef?: string): Promise<BlockedPubkey> {
    return adminRequest(
      `/admin/blocked/${encodeURIComponent(pubkey)}`,
      "Failed to block the account",
      jsonBody("PUT", caseRef ? { case_ref: caseRef } : {}),
      60000,
    );
  },

  async unblockAccount(pubkey: string): Promise<void> {
    return adminRequest(`/admin/blocked/${encodeURIComponent(pubkey)}`, "Failed to unblock the account", {
      method: "DELETE",
    });
  },
};
