// @vitest-environment jsdom
/** The consent page's two calls on the wire: the request read anonymously, the answer with the Session. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const session = vi.hoisted(() => ({ fetch: vi.fn() }));
vi.mock("./core", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./core")>()),
  authenticatedFetch: (url: string, init?: RequestInit) => session.fetch(url, init),
}));

import { apiClient } from "@/services/api";

const ID = "Zk3v9QpL0mXa_7-bYc2dEfGhIjKlMnOpQrStUvWxYz0";
const REQUEST = {
  client_name: "Claude",
  client_uri: "https://claude.ai",
  redirect_host: "claude.ai",
  resource: "https://mcp.brainstorm.world",
  expires_at: "2026-12-03T12:10:00Z",
};

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

beforeEach(() => session.fetch.mockReset());
afterEach(() => vi.unstubAllGlobals());

describe("getOAuthRequest", () => {
  it("reads the request anonymously, by its id, answered bare", async () => {
    const fetchMock = vi.fn(async () => json(200, REQUEST));
    vi.stubGlobal("fetch", fetchMock);

    const request = await apiClient.getOAuthRequest(ID);

    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toMatch(new RegExp(`/oauth/requests/${ID}$`));
    expect(new Headers(init?.headers).has("access_token")).toBe(false);
    expect(session.fetch).not.toHaveBeenCalled();
    expect(request).toEqual({ ...REQUEST, logo_uri: null });
  });

  it("also reads an answer wrapped in { data }", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => json(200, { code: 200, data: REQUEST, message: "ok" })),
    );
    await expect(apiClient.getOAuthRequest(ID)).resolves.toMatchObject({ client_name: "Claude" });
  });

  it("fails with the status, so an expired request is told apart", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => json(404, { detail: "Unknown or expired request" })),
    );
    await expect(apiClient.getOAuthRequest(ID)).rejects.toMatchObject({
      status: 404,
      message: "Unknown or expired request",
    });
  });

  it("refuses an answer without the app's name or return address", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => json(200, { ...REQUEST, redirect_host: "" })),
    );
    await expect(apiClient.getOAuthRequest(ID)).rejects.toThrow(/name or address/);
  });
});

describe("decideOAuthRequest", () => {
  it("posts the answer with the Session and reads back where to go", async () => {
    session.fetch.mockResolvedValue(json(200, { redirect_to: "https://claude.ai/cb?code=c&state=s" }));

    const decision = await apiClient.decideOAuthRequest(ID, true);

    const [url, init] = session.fetch.mock.calls[0] as [string, RequestInit];
    expect(url).toMatch(/\/oauth\/decide$/);
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body as string)).toEqual({ request: ID, approve: true });
    expect(decision).toEqual({ redirect_to: "https://claude.ai/cb?code=c&state=s" });
  });

  it("sends a refusal as approve: false", async () => {
    session.fetch.mockResolvedValue(json(200, { redirect_to: "https://claude.ai/cb?error=access_denied" }));
    await apiClient.decideOAuthRequest(ID, false);
    expect(JSON.parse((session.fetch.mock.calls[0][1] as RequestInit).body as string)).toEqual({
      request: ID,
      approve: false,
    });
  });

  it("fails with the status and the server's sentence", async () => {
    session.fetch.mockResolvedValue(json(400, { error: "invalid_request", error_description: "Request already used" }));
    await expect(apiClient.decideOAuthRequest(ID, true)).rejects.toMatchObject({
      status: 400,
      message: "Request already used",
    });
  });

  it("refuses an answer with nowhere to go", async () => {
    session.fetch.mockResolvedValue(json(200, {}));
    await expect(apiClient.decideOAuthRequest(ID, true)).rejects.toThrow(/way back/);
  });
});
