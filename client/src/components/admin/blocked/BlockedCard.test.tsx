// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { nip19 } from "nostr-tools";
import { renderWithProviders } from "@/test/utils";
import type { BlockedPubkey } from "@/services/api";

const listBlocked = vi.fn<() => Promise<BlockedPubkey[]>>();
const blockAccount = vi.fn<(pk: string, ref?: string) => Promise<unknown>>();
const unblockAccount = vi.fn<(pk: string) => Promise<void>>();
vi.mock("@/services/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/services/api")>();
  return {
    ...actual,
    apiClient: {
      ...actual.apiClient,
      listBlocked: () => listBlocked(),
      blockAccount: (pk: string, ref?: string) => blockAccount(pk, ref),
      unblockAccount: (pk: string) => unblockAccount(pk),
    },
  };
});
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));

import { BlockedCard } from "./BlockedCard";

const PK = "3f770d65d3a764a9c5cb503ae123e62ec7598ad035d836e2a810f3877a745b24";
const ROW: BlockedPubkey = {
  pubkey: PK,
  case_ref: "CASE-1",
  added_by: null,
  created_at: "2026-12-27T10:00:00",
  updated_at: "2026-12-27T10:00:00",
  zero_requested_at: "2026-12-27T10:00:00",
  last_zeroed_at: null,
  last_zero_report: null,
};

beforeEach(() => {
  listBlocked.mockReset().mockResolvedValue([]);
  blockAccount.mockReset().mockResolvedValue(ROW);
  unblockAccount.mockReset().mockResolvedValue(undefined);
});

const type = (id: string, value: string) => fireEvent.change(screen.getByTestId(id), { target: { value } });

it("blocks an account by npub, with its case number", async () => {
  renderWithProviders(<BlockedCard />);
  await screen.findByTestId("blocked-empty");
  type("input-blocked-account", nip19.npubEncode(PK));
  type("input-blocked-case", "CASE-1");
  listBlocked.mockResolvedValue([ROW]);
  fireEvent.click(screen.getByTestId("button-block"));

  await waitFor(() => expect(blockAccount).toHaveBeenCalledWith(PK, "CASE-1"));
  const row = await screen.findByTestId(`blocked-row-${PK}`);
  expect(row).toHaveTextContent("CASE-1");
  expect(row).toHaveTextContent("Zeroing…");
  // By key only: nothing that leads to what they published.
  expect(row.querySelector("a, img")).toBeNull();
});

it("takes a case number, not a link or an event id", async () => {
  renderWithProviders(<BlockedCard />);
  type("input-blocked-account", PK);
  for (const bad of ["https://example.com/1.jpg", "ab".repeat(32)]) {
    type("input-blocked-case", bad);
    expect(screen.getByTestId("button-block")).toBeDisabled();
  }
  type("input-blocked-case", "");
  expect(screen.getByTestId("button-block")).toBeEnabled();
});

it("asks before unblocking", async () => {
  listBlocked.mockResolvedValue([ROW]);
  renderWithProviders(<BlockedCard />);
  fireEvent.click(await screen.findByTestId("button-unblock"));
  expect(unblockAccount).not.toHaveBeenCalled();
  fireEvent.click(screen.getByTestId("button-confirm-unblock"));
  await waitFor(() => expect(unblockAccount).toHaveBeenCalledWith(PK));
});
