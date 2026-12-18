// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

const account = { id: "row", pubkey: "a".repeat(64), type: "local" };
vi.mock("@/accounts/session", () => ({
  clearSession: () => {},
  ensureSession: async () => "token",
  getSessionToken: () => "token",
  isSessionDeferredError: () => false,
  isSessionRateLimited: () => false,
  refreshSession: async () => "token",
  SessionDeferredError: class SessionDeferredError extends Error {},
}));
vi.mock("@/accounts/login", () => ({ EXTENSION_COLD_BOOT_WAIT_MS: 0, waitForExtension: async () => true }));
vi.mock("@/accounts", () => ({ accountManager: { accounts: [account] } }));
vi.mock("@/accounts/signing", () => ({ activeAccount: () => account }));

const { adminApi } = await import("./admin");

afterEach(() => vi.unstubAllGlobals());

describe("getAdminUserClients", () => {
  it("reads the clients out of the response envelope", async () => {
    const row = {
      client: "Nostria",
      client_tag: "Nostria",
      origin_host: "nostria.app",
      login_count: 3,
      first_seen: "2026-12-01T12:00:00",
      last_seen: "2026-12-04T10:00:00",
    };
    const fetchMock = vi.fn<typeof fetch>(async () => new Response(JSON.stringify({ code: 200, data: [row] })));
    vi.stubGlobal("fetch", fetchMock);

    const clients = await adminApi.getAdminUserClients("a".repeat(64));

    expect(String(fetchMock.mock.calls[0][0])).toMatch(/\/admin\/users\/a{64}\/clients$/);
    expect(clients).toEqual([row]);
  });
});
