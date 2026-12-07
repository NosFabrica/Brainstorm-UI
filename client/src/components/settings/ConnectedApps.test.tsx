import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { focusManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactElement } from "react";

import { SessionDeferredError } from "@/accounts/session";
import { renderWithProviders } from "@/test/utils";
import { oauthApi, OAuthRequestError, type OAuthGrant } from "@/services/api/oauth";
import { ConnectedApps, connectedAppsKey } from "./ConnectedApps";
import { DEFAULT_MCP_URL, mcpUrl } from "@/lib/mcpAddresses";

const actual = vi.hoisted(() => ({ oauthApi: null as unknown as typeof import("@/services/api/oauth").oauthApi }));
vi.mock("@/services/api/oauth", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/services/api/oauth")>();
  actual.oauthApi = real.oauthApi;
  return { ...real, oauthApi: { listOAuthGrants: vi.fn(), disconnectOAuthGrant: vi.fn() } };
});
const wire = vi.hoisted(() => ({ fetch: vi.fn() }));
vi.mock("@/services/api/core", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/services/api/core")>()),
  authenticatedFetch: (url: string, init?: RequestInit) => wire.fetch(url, init),
}));
const toast = vi.hoisted(() => vi.fn());
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast }) }));

const api = oauthApi as unknown as {
  listOAuthGrants: ReturnType<typeof vi.fn>;
  disconnectOAuthGrant: ReturnType<typeof vi.fn>;
};

const PUBKEY = "f".repeat(64);
const CLAUDE: OAuthGrant = {
  id: "g1",
  client_id: "https://claude.ai/oauth/mcp-client-metadata",
  client_name: "Claude",
  client_uri: "https://claude.ai",
  redirect_kind: "web",
  redirect_host: "claude.ai",
  created_at: "2026-12-01T10:00:00",
  last_used_at: new Date(Date.now() - 2 * 3600_000).toISOString(),
};
const CURSOR: OAuthGrant = {
  id: "g2",
  client_id: "cursor-client",
  client_name: "Cursor",
  client_uri: null,
  redirect_kind: "app",
  redirect_host: "cursor://anysphere.cursor-retrieval",
  created_at: "2026-11-20T08:00:00Z",
  last_used_at: null,
};

beforeEach(() => {
  vi.resetAllMocks();
});
afterEach(() => {
  vi.useRealTimers();
  focusManager.setFocused(undefined);
});

/** As the app's own client has it (lib/queryClient): no refetch on focus unless a query asks. */
function renderAsTheApp(ui: ReactElement) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } } });
  const wrap = (node: ReactElement) => <QueryClientProvider client={queryClient}>{node}</QueryClientProvider>;
  const view = render(wrap(ui));
  return { ...view, rerender: (next: ReactElement) => view.rerender(wrap(next)) };
}

describe("Connected apps", () => {
  it("lists each app with where its access goes and when it was connected and used", async () => {
    api.listOAuthGrants.mockResolvedValue([CLAUDE, CURSOR]);
    renderWithProviders(<ConnectedApps pubkey={PUBKEY} />);

    const claude = await screen.findByTestId("connected-app-g1");
    expect(claude).toHaveTextContent("Claude");
    expect(claude).toHaveTextContent("claude.ai");
    expect(claude).toHaveTextContent(/Connected Dec 1, 2026/);
    expect(claude).toHaveTextContent("last used 2h ago");

    const cursor = screen.getByTestId("connected-app-g2");
    expect(cursor).toHaveTextContent("On this device · cursor://anysphere.cursor-retrieval");
    expect(cursor).toHaveTextContent("not used yet");
    expect(screen.getByTestId("connected-apps")).toHaveAttribute("id", "connected-apps");
  });

  // An app names itself: a right-to-left override in its name must not reverse the row.
  it("prints an app's name and address without invisible format characters, isolated", async () => {
    api.listOAuthGrants.mockResolvedValue([
      { ...CLAUDE, client_name: "\u202eClaude\u200b", redirect_host: "claude.ai\u2066" },
    ]);
    renderWithProviders(<ConnectedApps pubkey={PUBKEY} />);
    const row = await screen.findByTestId("connected-app-g1");
    expect(row.textContent).not.toMatch(/\p{Cf}/u);
    const name = within(row).getByText("Claude");
    expect(name.closest("bdi")).not.toBeNull();
    expect(within(row).getByTestId("connected-app-disconnect-g1")).toHaveAttribute("aria-label", "Disconnect Claude");
  });

  it("says how to connect one when there are none", async () => {
    api.listOAuthGrants.mockResolvedValue([]);
    renderWithProviders(<ConnectedApps pubkey={PUBKEY} />);
    expect(await screen.findByTestId("connected-apps-empty")).toHaveTextContent(
      "No apps are connected. Connect one from Claude, ChatGPT or any MCP client with https://brainstorm.world/mcp",
    );
  });

  // Most deployments answer within a moment, and one without an MCP answers 404:
  // a heading and spinner drawn first would only vanish again there.
  it("draws nothing until the first answer, but keeps the anchor a ?focus link scrolls to", () => {
    api.listOAuthGrants.mockReturnValue(new Promise(() => {}));
    renderWithProviders(<ConnectedApps pubkey={PUBKEY} />);
    expect(screen.queryByText("Connected apps")).toBeNull();
    expect(screen.queryByRole("status")).toBeNull();
    expect(document.getElementById("connected-apps")).toBeEmptyDOMElement();
  });

  it("isn't drawn at all where the deployment has no MCP", async () => {
    api.listOAuthGrants.mockResolvedValue(null);
    renderWithProviders(<ConnectedApps pubkey={PUBKEY} />);
    await waitFor(() => expect(screen.queryByTestId("connected-apps")).toBeNull());
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("says when the list couldn't load, and tries again", async () => {
    api.listOAuthGrants
      .mockRejectedValueOnce(new OAuthRequestError("Database unavailable", 503))
      .mockResolvedValueOnce([CLAUDE]);
    renderWithProviders(<ConnectedApps pubkey={PUBKEY} />);
    const error = await screen.findByTestId("connected-apps-error");
    expect(error).toHaveTextContent("Couldn't load your connected apps. Database unavailable.");
    expect(error).toHaveAttribute("role", "alert");
    fireEvent.click(screen.getByTestId("connected-apps-retry"));
    expect(await screen.findByTestId("connected-app-g1")).toBeInTheDocument();
  });

  // The review's case: a 500 without a `detail` said the same sentence twice.
  it("a refusal without a reason says so once", async () => {
    api.listOAuthGrants.mockImplementation(() => actual.oauthApi.listOAuthGrants());
    wire.fetch.mockResolvedValue(new Response("{}", { status: 500 }));
    renderWithProviders(<ConnectedApps pubkey={PUBKEY} />);
    const error = await screen.findByTestId("connected-apps-error");
    expect(error).toHaveTextContent(/^Couldn't load your connected apps\.\s*Try again$/);
  });

  it("a lost connection says so without the browser's own words", async () => {
    api.listOAuthGrants.mockRejectedValue(new TypeError("Failed to fetch"));
    renderWithProviders(<ConnectedApps pubkey={PUBKEY} />);
    const error = await screen.findByTestId("connected-apps-error");
    expect(error).not.toHaveTextContent("Failed to fetch");
    expect(error).toHaveTextContent("Couldn't load your connected apps.");
  });

  // Settings says so already, above everything (DeferredSessionNotice), with the Unlock that helps.
  it("a locked account shows no error of its own", async () => {
    api.listOAuthGrants.mockRejectedValue(new SessionDeferredError());
    const { queryClient } = renderWithProviders(<ConnectedApps pubkey={PUBKEY} />);
    await waitFor(() => expect(queryClient.getQueryState(connectedAppsKey(PUBKEY))?.status).toBe("error"));
    expect(screen.queryByTestId("connected-apps-error")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByText(/Session deferred/)).toBeNull();
  });

  it("keeps the list it has when a refresh fails", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    api.listOAuthGrants.mockResolvedValueOnce([CLAUDE]).mockRejectedValueOnce(new TypeError("Failed to fetch"));
    renderAsTheApp(<ConnectedApps pubkey={PUBKEY} />);
    await screen.findByTestId("connected-app-g1");
    vi.setSystemTime(Date.now() + 31_000);
    act(() => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
    });
    await waitFor(() => expect(api.listOAuthGrants).toHaveBeenCalledTimes(2));
    await act(async () => {});
    expect(screen.getByTestId("connected-app-g1")).toBeInTheDocument();
    expect(screen.queryByTestId("connected-apps-error")).toBeNull();
  });

  // A deployment without the MCP won't grow one between two visits to Settings.
  it("asks a deployment without an MCP once, not on every visit", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    api.listOAuthGrants.mockResolvedValue(null);
    const { rerender } = renderAsTheApp(<ConnectedApps pubkey={PUBKEY} />);
    await waitFor(() => expect(api.listOAuthGrants).toHaveBeenCalledTimes(1));
    vi.setSystemTime(Date.now() + 10 * 60_000);
    rerender(
      <>
        <ConnectedApps pubkey={PUBKEY} />
        <ConnectedApps pubkey={PUBKEY} />
      </>,
    );
    await act(async () => {});
    expect(api.listOAuthGrants).toHaveBeenCalledTimes(1);
  });

  // Connected or disconnected in another tab: back here, the list catches up.
  it("refreshes a list older than half a minute when the window regains focus", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    api.listOAuthGrants.mockResolvedValueOnce([CLAUDE]).mockResolvedValueOnce([CLAUDE, CURSOR]);
    renderAsTheApp(<ConnectedApps pubkey={PUBKEY} />);
    await screen.findByTestId("connected-app-g1");
    vi.setSystemTime(Date.now() + 31_000);
    act(() => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
    });
    expect(await screen.findByTestId("connected-app-g2")).toBeInTheDocument();
    expect(api.listOAuthGrants).toHaveBeenCalledTimes(2);
  });

  it("asks before disconnecting, then ends the grant and refreshes the list", async () => {
    api.listOAuthGrants.mockResolvedValueOnce([CLAUDE, CURSOR]).mockResolvedValueOnce([CURSOR]);
    api.disconnectOAuthGrant.mockResolvedValue(undefined);
    renderWithProviders(<ConnectedApps pubkey={PUBKEY} />);

    fireEvent.click(await screen.findByTestId("connected-app-disconnect-g1"));
    const dialog = await screen.findByTestId("connected-app-disconnect-confirm");
    expect(dialog).toHaveTextContent("Disconnect Claude?");
    expect(api.disconnectOAuthGrant).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId("connected-app-disconnect-confirm-button"));
    await waitFor(() => expect(screen.queryByTestId("connected-app-g1")).toBeNull());
    expect(api.disconnectOAuthGrant).toHaveBeenCalledWith("g1");
    expect(api.listOAuthGrants).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId("connected-app-g2")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByTestId("connected-app-disconnect-confirm")).toBeNull());
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Claude disconnected" }));
  });

  // The button that opened the dialog went with its row: focus goes to the next app's, not the page's body.
  it("after a disconnect, focus lands on the next app's Disconnect", async () => {
    api.listOAuthGrants.mockResolvedValueOnce([CLAUDE, CURSOR]).mockResolvedValueOnce([CURSOR]);
    api.disconnectOAuthGrant.mockResolvedValue(undefined);
    renderWithProviders(<ConnectedApps pubkey={PUBKEY} />);
    const opener = await screen.findByTestId("connected-app-disconnect-g1");
    opener.focus();
    fireEvent.click(opener);
    fireEvent.click(await screen.findByTestId("connected-app-disconnect-confirm-button"));
    await waitFor(() => expect(screen.queryByTestId("connected-app-disconnect-confirm")).toBeNull());
    await waitFor(() => expect(screen.queryByTestId("connected-app-g1")).toBeNull());
    expect(document.activeElement).toBe(screen.getByTestId("connected-app-disconnect-g2"));
  });

  it("after disconnecting the last app, focus lands on the section's heading", async () => {
    api.listOAuthGrants.mockResolvedValueOnce([CLAUDE]).mockResolvedValueOnce([]);
    api.disconnectOAuthGrant.mockResolvedValue(undefined);
    renderWithProviders(<ConnectedApps pubkey={PUBKEY} />);
    const opener = await screen.findByTestId("connected-app-disconnect-g1");
    opener.focus();
    fireEvent.click(opener);
    fireEvent.click(await screen.findByTestId("connected-app-disconnect-confirm-button"));
    await screen.findByTestId("connected-apps-empty");
    await waitFor(() => expect(screen.queryByTestId("connected-app-disconnect-confirm")).toBeNull());
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Connected apps" }));
  });

  it("Cancel keeps the app connected, and focus on its button", async () => {
    api.listOAuthGrants.mockResolvedValue([CLAUDE]);
    renderWithProviders(<ConnectedApps pubkey={PUBKEY} />);
    fireEvent.click(await screen.findByTestId("connected-app-disconnect-g1"));
    fireEvent.click(within(await screen.findByTestId("connected-app-disconnect-confirm")).getByText("Cancel"));
    await waitFor(() => expect(screen.queryByTestId("connected-app-disconnect-confirm")).toBeNull());
    expect(api.disconnectOAuthGrant).not.toHaveBeenCalled();
    expect(screen.getByTestId("connected-app-g1")).toBeInTheDocument();
  });

  it("a lost connection while disconnecting says so in plain words", async () => {
    api.listOAuthGrants.mockResolvedValue([CLAUDE]);
    api.disconnectOAuthGrant.mockRejectedValue(new TypeError("Failed to fetch"));
    renderWithProviders(<ConnectedApps pubkey={PUBKEY} />);
    fireEvent.click(await screen.findByTestId("connected-app-disconnect-g1"));
    fireEvent.click(await screen.findByTestId("connected-app-disconnect-confirm-button"));
    const dialog = screen.getByTestId("connected-app-disconnect-confirm");
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      "Couldn't disconnect Claude. Check your connection and try again.",
    );
  });

  it("a refused disconnect stays in the dialog, and the app stays listed", async () => {
    api.listOAuthGrants.mockResolvedValue([CLAUDE]);
    api.disconnectOAuthGrant.mockRejectedValue(new OAuthRequestError("Try later", 503));
    renderWithProviders(<ConnectedApps pubkey={PUBKEY} />);
    fireEvent.click(await screen.findByTestId("connected-app-disconnect-g1"));
    fireEvent.click(await screen.findByTestId("connected-app-disconnect-confirm-button"));
    expect(await within(screen.getByTestId("connected-app-disconnect-confirm")).findByRole("alert")).toHaveTextContent(
      "Couldn't disconnect Claude. Try later.",
    );
    expect(screen.getByTestId("connected-app-g1")).toBeInTheDocument();
    expect(toast).not.toHaveBeenCalled();
  });
});

describe("the MCP address Connected apps names", () => {
  it("is the deployment's own when it names one, so staging points at staging", () => {
    expect(mcpUrl("https://brainstorm-staging.nosfabrica.com/mcp")).toBe(
      "https://brainstorm-staging.nosfabrica.com/mcp",
    );
    expect(mcpUrl(" https://brainstorm-staging.nosfabrica.com/mcp/ ")).toBe(
      "https://brainstorm-staging.nosfabrica.com/mcp",
    );
  });

  it("is production's when the deployment names none, or something that isn't an https address", () => {
    for (const configured of [
      "",
      "__VITE_MCP_URL__",
      "http://mcp.example.test",
      "javascript:alert(1)",
      "https://u:p@mcp.example.test",
      "mcp.example.test",
    ]) {
      expect(mcpUrl(configured)).toBe(DEFAULT_MCP_URL);
    }
    expect(DEFAULT_MCP_URL).toBe("https://brainstorm.world/mcp");
  });
});
