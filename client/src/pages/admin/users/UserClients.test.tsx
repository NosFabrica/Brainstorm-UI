// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { AdminLoginClient } from "@/services/api";

const PUBKEY = "a".repeat(64);
const clients = vi.hoisted(() => vi.fn<(pubkey: string) => Promise<AdminLoginClient[]>>());
vi.mock("@/services/api", () => ({ apiClient: { getAdminUserClients: clients } }));

import { UserClients } from "./UserClients";

function renderClients() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <UserClients pubkey={PUBKEY} />
    </QueryClientProvider>,
  );
}

describe("UserClients", () => {
  it("lists each login client with its tag and origin side by side, seen dates and login count", async () => {
    clients.mockResolvedValue([
      {
        client: "Nostria",
        client_tag: "Nostria",
        origin_host: "nostria.app",
        login_count: 3,
        first_seen: "2026-12-01T12:00:00",
        last_seen: "2026-12-04T10:00:00",
      },
      {
        client: null,
        client_tag: null,
        origin_host: null,
        login_count: 1,
        first_seen: "2026-11-30T12:00:00",
        last_seen: "2026-11-30T12:00:00",
      },
    ]);
    renderClients();

    const [known, unknown] = await screen.findAllByTestId("row-login-client");
    expect(clients).toHaveBeenCalledWith(PUBKEY);
    const cells = (row: HTMLElement) =>
      within(row)
        .getAllByRole("cell")
        .map((c) => c.textContent);
    expect(cells(known)).toEqual(["Nostria", "Nostria", "nostria.app", "Dec 1, 2026", "Dec 4, 2026", "3"]);
    expect(cells(unknown)).toEqual(["Unidentified app", "—", "—", "Nov 30, 2026", "Nov 30, 2026", "1"]);
  });

  it("says when the user has no login on record", async () => {
    clients.mockResolvedValue([]);
    renderClients();
    expect(await screen.findByText(/no logins recorded/i)).toBeInTheDocument();
  });
});
