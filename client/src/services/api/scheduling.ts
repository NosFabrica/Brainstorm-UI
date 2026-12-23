/**
 * Scheduling policies, who is on them, and the admin overrides that pin a
 * user to one.
 */

import type { AdminUserDetail } from "./admin";
import { adminJson, jsonBody } from "./core";

/** What the TA relay holds vs. what we recorded as published, for one observer. */
export interface RelayAudit {
  observer: string;
  signer: string;
  /** Observees at or above the publish cutoff in Neo4j: the TAs that should exist. */
  expected: number;
  /** Size of last_published: what the last successful run recorded as sent. */
  published: number;
  /** Observees in exactly one of expected / last_published. */
  baseline_drift: number;
  on_relay: number;
  /** Expected observees with no TA on the relay. */
  missing: number;
  /** TAs on the relay for observees that aren't expected. */
  orphans: number;
  /** False when a second too dense to download was sampled: missing/orphans are estimates. */
  exact: boolean;
  needs_resync: boolean;
}

export interface SchedulingItem {
  id: number;
  name: string;
  schedule_interval_seconds: number;
  priority: number;
  enabled: boolean;
  is_default: boolean;
  /**
   * Whether the policy may reach a public response at all. A plan pointed at a
   * non-public policy is dropped from `/billing/plans`, so it sells nothing —
   * optional here because older servers don't send it.
   */
  is_public?: boolean;
  /** Users on this policy may file support tickets. Optional: older servers don't send it. */
  support_included?: boolean;
  /** Users on this policy may choose their score algorithm and edit their weights. Optional, as above. */
  score_tuning_included?: boolean;
  manual_quota_limit: number;
  manual_quota_window_seconds: number;
  /**
   * Brainstorm AI tokens a user on this policy may spend per window: null is
   * no limit, 0 is no AI. Optional: servers older than the AI gateway don't send it.
   */
  ai_token_limit?: number | null;
  /** The rolling window `ai_token_limit` counts over. Optional, as above. */
  ai_token_window_seconds?: number;
}

export interface CreateSchedulingBody {
  name: string;
  schedule_interval_seconds: number;
  priority?: number;
  enabled?: boolean;
  is_default?: boolean;
  /** Whether a plan mapped to this policy may be sold on the pricing page. */
  is_public?: boolean;
  /** Users on this policy may file support tickets. */
  support_included?: boolean;
  /** Users on this policy may choose their score algorithm and edit their weights. */
  score_tuning_included?: boolean;
  manual_quota_limit?: number;
  manual_quota_window_seconds?: number;
  /** null is no limit, 0 is no AI. On an update, an explicit null lifts the limit; left out keeps it. */
  ai_token_limit?: number | null;
  /** Never null: the server refuses one. */
  ai_token_window_seconds?: number;
}

export type UpdateSchedulingBody = Partial<CreateSchedulingBody>;

export interface SchedulerStats {
  throughput_per_day: number;
  demand_per_day: number;
  median_publish_seconds: number | null;
  lane_depths: Record<string, number>;
  tier_slip_seconds: Record<string, number>;
}

export interface SchedulingUserItem {
  pubkey: string;
  last_time_published_graperank: string | null;
}

export interface SchedulingUsersPage {
  items: SchedulingUserItem[];
  total: number;
  page: number;
  size: number;
  pages: number;
}

export const schedulingApi = {
  async getSchedulingPolicies(): Promise<SchedulingItem[]> {
    return adminJson("/admin/scheduling", "Failed to fetch scheduling policies");
  },

  async createSchedulingPolicy(body: CreateSchedulingBody): Promise<SchedulingItem> {
    return adminJson("/admin/scheduling", "Failed to create scheduling policy", jsonBody("POST", body));
  },

  async updateSchedulingPolicy(id: number, body: UpdateSchedulingBody): Promise<SchedulingItem> {
    return adminJson(`/admin/scheduling/${id}`, "Failed to update scheduling policy", jsonBody("PATCH", body));
  },

  async deleteSchedulingPolicy(id: number): Promise<void> {
    await adminJson(`/admin/scheduling/${id}`, "Failed to delete scheduling policy", { method: "DELETE" });
  },

  /** Exact, a few seconds per observer; the 15s default timeout is too tight for big ones. */
  async relayAudit(pubkey: string): Promise<RelayAudit> {
    return adminJson(`/admin/users/${pubkey}/relay-audit`, "Failed to audit the relay", {}, 150_000);
  },

  /** Puts an account back on the Default preset and removes its custom weights; its algorithm stays. */
  async resetScoreSettings(
    pubkey: string,
  ): Promise<{ pubkey: string; preset_before: string; had_custom_weights: boolean; preset: string }> {
    return adminJson(`/admin/users/${pubkey}/score-settings/reset`, "Failed to reset the weights", { method: "POST" });
  },

  async resyncObserver(pubkey: string) {
    return adminJson(`/admin/users/${pubkey}/resync`, "Failed to resync observer", { method: "POST" });
  },

  /**
   * Drops an admin's override so billing decides again. Assigning any policy —
   * the default included — records the admin as its source, which billing
   * will neither grant over nor revoke against; only this verb lets go. The
   * server re-reads billing before answering, so the result is the policy in
   * effect now: a paying subscriber comes back on what they pay for.
   */
  async clearUserSchedulingOverride(pubkey: string): Promise<AdminUserDetail> {
    return adminJson(
      `/admin/users/${pubkey}/scheduling/override`,
      "Failed to reset the scheduling override",
      { method: "DELETE" },
      // Waits on a Flash read before it answers.
      30000,
    );
  },

  async assignUserScheduling(pubkey: string, schedulingId: number) {
    return adminJson(
      `/admin/users/${pubkey}/scheduling`,
      "Failed to assign scheduling policy",
      jsonBody("PUT", { scheduling_id: schedulingId }),
    );
  },

  async getSchedulingStats(): Promise<SchedulerStats> {
    return adminJson("/admin/scheduling/stats", "Failed to fetch scheduler stats");
  },

  async getSchedulingPolicyUsers(
    id: number,
    params: { page?: number; size?: number } = {},
  ): Promise<SchedulingUsersPage> {
    const qs = new URLSearchParams();
    if (params.page != null) qs.set("page", String(params.page));
    if (params.size != null) qs.set("size", String(params.size));
    const suffix = qs.toString() ? `?${qs}` : "";
    return adminJson(`/admin/scheduling/${id}/users${suffix}`, "Failed to fetch policy users");
  },

  /** `skipped` are users something else was updating; they were left as they were. */
  async assignPolicyUsers(id: number, pubkeys: string[]): Promise<{ assigned: number; skipped?: string[] }> {
    return adminJson(`/admin/scheduling/${id}/users`, "Failed to assign users", jsonBody("PUT", { pubkeys }), 30000);
  },
};
