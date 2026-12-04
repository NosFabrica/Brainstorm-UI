// @vitest-environment jsdom
/** One search at a time: a second Enter while the first search is out does not send another. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const getAdminUsers = vi.fn();
const assignPolicyUsers = vi.fn();
const toast = vi.fn();
vi.mock("@/services/api", () => ({
  apiClient: {
    getAdminUsers: (...a: unknown[]) => getAdminUsers(...a),
    assignPolicyUsers: (...a: unknown[]) => assignPolicyUsers(...a),
  },
}));
vi.mock("@/services/nostr", async () => ({
  ...(await import("@/test/fakeNostr")).nostrReadDefaults,
  searchNostrProfiles: async () => [],
  fetchProfileMap: async () => new Map(),
}));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: (...a: unknown[]) => toast(...a) }) }));

import { AssignUsersDialog } from "./AssignUsersDialog";

beforeEach(() => {
  getAdminUsers.mockReset();
  assignPolicyUsers.mockReset();
  toast.mockReset();
});

const FREE = "a".repeat(64);
const HELD = "b".repeat(64);

async function assignPasted(onOpenChange: (open: boolean) => void) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <AssignUsersDialog open onOpenChange={onOpenChange} policyId={1} policyName="Weekly" />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByTestId("assign-paste-toggle"));
  fireEvent.change(screen.getByLabelText(/Pubkeys/), { target: { value: `${FREE}\n${HELD}` } });
  fireEvent.click(screen.getByRole("button", { name: "Add 2 to list" }));
  fireEvent.click(screen.getByTestId("assign-confirm"));
  await waitFor(() => expect(toast).toHaveBeenCalled());
}

describe("AssignUsersDialog assign", () => {
  it("closes once everyone was assigned", async () => {
    assignPolicyUsers.mockResolvedValue({ assigned: 2, skipped: [] });
    const onOpenChange = vi.fn();

    await assignPasted(onOpenChange);

    expect(assignPolicyUsers).toHaveBeenCalledWith(1, [FREE, HELD]);
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("stays open with only the skipped user selected, so the same button retries them", async () => {
    assignPolicyUsers.mockResolvedValue({ assigned: 1, skipped: [HELD] });
    const onOpenChange = vi.fn();

    await assignPasted(onOpenChange);

    expect(onOpenChange).not.toHaveBeenCalled();
    expect(toast.mock.calls[0][0].description).toMatch(/being updated right now and was skipped/);
    await waitFor(() => expect(screen.getByText("Selected · 1")).toBeTruthy());
    expect(screen.getByTestId(`user-row-${HELD.slice(0, 8)}`)).toBeTruthy();
    expect(screen.queryByTestId(`user-row-${FREE.slice(0, 8)}`)).toBeNull();
    expect(screen.getByTestId("assign-confirm").textContent).toBe("Assign 1 user");
  });

  it("closes on an answer with no skipped list, as an older server gives", async () => {
    assignPolicyUsers.mockResolvedValue({ assigned: 2 });
    const onOpenChange = vi.fn();

    await assignPasted(onOpenChange);

    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});

describe("AssignUsersDialog search", () => {
  it("sends one search for Enter pressed twice before the first answers", async () => {
    let answer!: (v: { items: never[] }) => void;
    getAdminUsers.mockImplementation(() => new Promise((r) => (answer = r)));
    render(
      <QueryClientProvider client={new QueryClient()}>
        <AssignUsersDialog open onOpenChange={() => {}} policyId={1} policyName="Weekly" />
      </QueryClientProvider>,
    );
    const input = screen.getByTestId("assign-search-input");
    fireEvent.change(input, { target: { value: "alice" } });
    fireEvent.keyDown(input, { key: "Enter" });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(getAdminUsers).toHaveBeenCalled());
    expect(getAdminUsers).toHaveBeenCalledTimes(1);
    answer({ items: [] });
  });
});
