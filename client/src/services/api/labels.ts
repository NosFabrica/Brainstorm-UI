/**
 * Account labels (brainstorm_server `/admin/labels`): what the labelling service
 * found, for an admin to confirm or reject, and an owner's appeal. What readers are
 * told is services/accountLabels.
 */
import { adminRequest } from "./compromised";
import { jsonBody } from "./core";

export type Label = "scam" | "spam" | "impersonation" | "bot" | "private";
export type LabelState = "proposed" | "confirmed" | "rejected";
export type LabelDecision = "confirmed" | "rejected";

export interface LabelCampaign {
  id: string;
  label: Label;
  bot: boolean;
  evidence: string;
  examples: { pubkey: string; event_ids: string[] }[];
  accounts: number;
  state: LabelState;
  decided_by: string | null;
  decided_at: string | null;
  created_at: string;
}

export interface AccountLabelRow {
  pubkey: string;
  label: Label;
  state: LabelState;
  confidence: number;
  evidence: string;
  event_ids: string[];
  copies: string | null;
  campaign: string | null;
  source: string;
  scored: boolean;
  decided_by: string | null;
  decided_at: string | null;
  expires_at: string | null;
  appeal: string | null;
  appealed_at: string | null;
  created_at: string;
}

export interface LabelSummary {
  enforced: boolean;
  public: boolean;
  campaigns: Partial<Record<LabelState, number>>;
  accounts: Partial<Record<LabelState, Partial<Record<Label, number>>>>;
  appeals: number;
}

export interface LabelHistoryEntry {
  campaign: string | null;
  label: Label;
  state: string;
  by: string;
  note: string | null;
  at: string;
}

export interface LabelPage<T> {
  items: T[];
  total: number;
  page: number;
  pages: number;
}

export interface AccountLabelFilter {
  state?: LabelState;
  label?: Label;
  appealed?: boolean;
  page?: number;
}

function query(params: Record<string, string | number | boolean | undefined>): string {
  const out = new URLSearchParams();
  for (const [name, value] of Object.entries(params)) if (value) out.set(name, String(value));
  return out.toString();
}

export const labelsApi = {
  async labelSummary(): Promise<LabelSummary> {
    return adminRequest("/admin/labels/summary", "Failed to load labels");
  },

  async listLabelCampaigns(state: LabelState, page = 1): Promise<LabelPage<LabelCampaign>> {
    return adminRequest(`/admin/labels/campaigns?${query({ state, page, size: 20 })}`, "Failed to load campaigns");
  },

  async listAccountLabels(filter: AccountLabelFilter): Promise<LabelPage<AccountLabelRow>> {
    return adminRequest(`/admin/labels/accounts?${query({ ...filter, size: 20 })}`, "Failed to load labelled accounts");
  },

  async accountLabelHistory(pubkey: string): Promise<LabelHistoryEntry[]> {
    return adminRequest(`/admin/labels/accounts/${encodeURIComponent(pubkey)}/history`, "Failed to load its history");
  },

  async decideLabelCampaign(id: string, state: LabelDecision): Promise<LabelCampaign> {
    return adminRequest(
      "/admin/labels/campaigns/decision",
      "Failed to save the decision",
      jsonBody("POST", { id, state }),
      60000,
    );
  },

  async decideAccountLabel(pubkey: string, label: Label, state: LabelDecision): Promise<AccountLabelRow> {
    return adminRequest(
      "/admin/labels/accounts/decision",
      "Failed to save the decision",
      jsonBody("POST", { pubkey, label, state }),
    );
  },

  /** The signed-in account asks for a review of its own label. */
  async appealLabel(text: string): Promise<void> {
    await adminRequest("/labels/appeal", "Failed to send it", jsonBody("POST", { text }));
  },
};
