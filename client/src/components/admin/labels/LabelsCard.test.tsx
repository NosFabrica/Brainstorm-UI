// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { renderWithProviders } from "@/test/utils";
import type { AccountLabelFilter, AccountLabelRow, LabelCampaign, LabelPage, LabelSummary } from "@/services/api";

const api = vi.hoisted(() => ({
  labelSummary: vi.fn<() => Promise<LabelSummary>>(),
  listLabelCampaigns: vi.fn<() => Promise<LabelPage<LabelCampaign>>>(),
  listAccountLabels: vi.fn<(f: AccountLabelFilter) => Promise<LabelPage<AccountLabelRow>>>(),
  accountLabelHistory: vi.fn<() => Promise<unknown[]>>(),
  decideLabelCampaign: vi.fn<(id: string, state: string) => Promise<unknown>>(),
  decideAccountLabel: vi.fn<(pk: string, label: string, state: string) => Promise<unknown>>(),
}));
vi.mock("@/services/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/services/api")>();
  return { ...actual, apiClient: { ...actual.apiClient, ...api } };
});
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));

import { LabelsCard } from "./LabelsCard";

const PK = "1".repeat(64);
const ADMIN = "f".repeat(64);
const pageOf = <T,>(...items: T[]): LabelPage<T> => ({ items, total: items.length, page: 1, pages: 1 });
const CAMPAIGN: LabelCampaign = {
  id: "d:bait.example",
  label: "scam",
  bot: false,
  evidence: "promises free coins",
  examples: [{ pubkey: PK, event_ids: ["a".repeat(64)] }],
  accounts: 1300,
  state: "proposed",
  decided_by: null,
  decided_at: null,
  created_at: "2026-12-27T10:00:00",
};
const ROW: AccountLabelRow = {
  pubkey: PK,
  label: "scam",
  state: "confirmed",
  confidence: 0.9,
  evidence: "asks for a deposit",
  event_ids: ["b".repeat(64)],
  copies: null,
  campaign: null,
  source: "model",
  scored: true,
  decided_by: ADMIN,
  decided_at: null,
  expires_at: null,
  appeal: "it isn't",
  appealed_at: "2026-12-27T10:00:00",
  created_at: "2026-12-27T10:00:00",
};

beforeEach(() => {
  for (const fn of Object.values(api)) fn.mockReset();
  api.labelSummary.mockResolvedValue({
    enforced: false,
    public: false,
    campaigns: { proposed: 1 },
    accounts: { proposed: { spam: 2, private: 1 } },
    appeals: 1,
  });
  api.listLabelCampaigns.mockResolvedValue(pageOf(CAMPAIGN));
  api.listAccountLabels.mockResolvedValue(pageOf(ROW));
  api.accountLabelHistory.mockResolvedValue([]);
  api.decideLabelCampaign.mockResolvedValue(CAMPAIGN);
  api.decideAccountLabel.mockResolvedValue(ROW);
});

it("confirms a campaign only after saying how many accounts it labels", async () => {
  renderWithProviders(<LabelsCard />);
  expect(await screen.findByTestId("labels-effect")).toHaveTextContent("Scores are not changed yet");
  const row = await screen.findByTestId("campaign-row-d:bait.example");
  expect(row).toHaveTextContent("share links to bait.example");
  fireEvent.click(within(row).getByTestId("button-label-confirm"));
  expect(api.decideLabelCampaign).not.toHaveBeenCalled();
  expect(await screen.findByRole("dialog")).toHaveTextContent("1,300 accounts");
  fireEvent.click(screen.getByTestId("button-campaign-sure"));
  await waitFor(() => expect(api.decideLabelCampaign).toHaveBeenCalledWith("d:bait.example", "confirmed"));
});

it("shows an appeal with the owner's words and takes the label back", async () => {
  renderWithProviders(<LabelsCard />);
  fireEvent.click(await screen.findByTestId("labels-view-appeals"));
  expect(await screen.findByTestId("label-appeal")).toHaveTextContent("it isn't");
  expect(api.listAccountLabels).toHaveBeenLastCalledWith({ appealed: true, page: 1 });
  fireEvent.click(screen.getByTestId("button-label-reject"));
  await waitFor(() => expect(api.decideAccountLabel).toHaveBeenCalledWith(PK, "scam", "rejected"));
});

it("shows a private one by key only", async () => {
  api.listAccountLabels.mockResolvedValue(
    pageOf({
      ...ROW,
      label: "private",
      state: "proposed",
      evidence: "",
      event_ids: [],
      appeal: null,
      appealed_at: null,
    }),
  );
  renderWithProviders(<LabelsCard />);
  fireEvent.click(await screen.findByTestId("labels-view-accounts"));
  const row = await screen.findByTestId(`label-row-${PK}`);
  expect(row).toHaveTextContent("A person has to look at this account");
  // Nothing that leads to what it published.
  expect(row.querySelector("a, img")).toBeNull();
});

it("says what went wrong", async () => {
  api.listLabelCampaigns.mockRejectedValue(new Error("Failed to load campaigns"));
  renderWithProviders(<LabelsCard />);
  expect(await screen.findByText("Failed to load campaigns")).toBeInTheDocument();
});
