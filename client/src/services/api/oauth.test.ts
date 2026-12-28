// @vitest-environment jsdom
/** The consent page's two calls on the wire: the request read anonymously, the answer with the Session. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const session = vi.hoisted(() => ({ fetch: vi.fn() }));
vi.mock("./core", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./core")>()),
  authenticatedFetch: (url: string, init?: RequestInit) => session.fetch(url, init),
}));

import { ApiError } from "./error";
import { failureReason, oauthApi, OAuthRequestError } from "./oauth";

const ID = "Zk3v9QpL0mXa_7-bYc2dEfGhIjKlMnOpQrStUvWxYz0";
const REQUEST = {
  client_name: "Claude",
  client_uri: "https://claude.ai",
  redirect_host: "claude.ai",
  resource: "https://brainstorm.world/mcp",
  expires_at: "2026-12-03T12:10:00Z",
};

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

beforeEach(() => session.fetch.mockReset());
afterEach(() => vi.unstubAllGlobals());

describe("getOAuthRequest", () => {
  it("reads the request anonymously, by its id, answered bare", async () => {
    const fetchMock = vi.fn(async () => json(200, REQUEST));
    vi.stubGlobal("fetch", fetchMock);

    const request = await oauthApi.getOAuthRequest(ID);

    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toMatch(new RegExp(`/oauth/requests/${ID}$`));
    expect(new Headers(init?.headers).has("access_token")).toBe(false);
    expect(session.fetch).not.toHaveBeenCalled();
    expect(request).toEqual({ ...REQUEST, logo_uri: null, redirect_kind: null, redirect_uri: null });
  });

  it("reads the kind of return address and its exact URI", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        json(200, {
          ...REQUEST,
          client_name: "Cursor",
          redirect_kind: "app",
          redirect_uri: "cursor://anysphere.cursor-retrieval/oauth/callback",
          redirect_host: "cursor://anysphere.cursor-retrieval",
        }),
      ),
    );
    await expect(oauthApi.getOAuthRequest(ID)).resolves.toMatchObject({
      redirect_kind: "app",
      redirect_uri: "cursor://anysphere.cursor-retrieval/oauth/callback",
      redirect_host: "cursor://anysphere.cursor-retrieval",
    });
  });

  it("reads a kind it doesn't know as not said", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => json(200, { ...REQUEST, redirect_kind: "telepathy", redirect_uri: "x://y" })),
    );
    await expect(oauthApi.getOAuthRequest(ID)).resolves.toMatchObject({ redirect_kind: null });
  });

  it("also reads an answer wrapped in { data }", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => json(200, { code: 200, data: REQUEST, message: "ok" })),
    );
    await expect(oauthApi.getOAuthRequest(ID)).resolves.toMatchObject({ client_name: "Claude" });
  });

  it("fails with the status, so an expired request is told apart", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => json(404, { detail: "Unknown or expired request" })),
    );
    await expect(oauthApi.getOAuthRequest(ID)).rejects.toMatchObject({
      status: 404,
      message: "Unknown or expired request",
    });
  });

  it("refuses an answer without the app's name or return address", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => json(200, { ...REQUEST, redirect_host: "" })),
    );
    await expect(oauthApi.getOAuthRequest(ID)).rejects.toThrow(/name or address/);
  });
});

describe("decideOAuthRequest", () => {
  it("posts the answer with the Session and reads back where to go", async () => {
    session.fetch.mockResolvedValue(json(200, { redirect_to: "https://claude.ai/cb?code=c&state=s" }));

    const decision = await oauthApi.decideOAuthRequest(ID, true);

    const [url, init] = session.fetch.mock.calls[0] as [string, RequestInit];
    expect(url).toMatch(/\/oauth\/decide$/);
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body as string)).toEqual({ request: ID, approve: true });
    expect(decision).toEqual({ redirect_to: "https://claude.ai/cb?code=c&state=s" });
  });

  it("sends a refusal as approve: false", async () => {
    session.fetch.mockResolvedValue(json(200, { redirect_to: "https://claude.ai/cb?error=access_denied" }));
    await oauthApi.decideOAuthRequest(ID, false);
    expect(JSON.parse((session.fetch.mock.calls[0][1] as RequestInit).body as string)).toEqual({
      request: ID,
      approve: false,
    });
  });

  it("fails with the status and the server's sentence", async () => {
    session.fetch.mockResolvedValue(json(400, { error: "invalid_request", error_description: "Request already used" }));
    await expect(oauthApi.decideOAuthRequest(ID, true)).rejects.toMatchObject({
      status: 400,
      message: "Request already used",
    });
  });

  it("refuses an answer with nowhere to go", async () => {
    session.fetch.mockResolvedValue(json(200, {}));
    await expect(oauthApi.decideOAuthRequest(ID, true)).rejects.toThrow(/without the app's address/);
  });
});

const GRANT = {
  id: "g1",
  client_id: "https://claude.ai/oauth/mcp-client-metadata",
  client_name: "Claude",
  client_uri: "https://claude.ai",
  redirect_kind: "web",
  redirect_host: "claude.ai",
  created_at: "2026-12-01T10:00:00",
  last_used_at: null,
};

describe("listOAuthGrants", () => {
  it("lists the signed-in person's grants with the Session, answered bare", async () => {
    session.fetch.mockResolvedValue(json(200, { grants: [GRANT] }));
    const grants = await oauthApi.listOAuthGrants();
    const [url, init] = session.fetch.mock.calls[0] as [string, RequestInit | undefined];
    expect(url).toMatch(/\/oauth\/grants$/);
    expect(init?.method ?? "GET").toBe("GET");
    expect(grants).toEqual([GRANT]);
  });

  it("also reads an answer wrapped in { data }", async () => {
    session.fetch.mockResolvedValue(json(200, { code: 200, data: { grants: [GRANT] }, message: "ok" }));
    await expect(oauthApi.listOAuthGrants()).resolves.toEqual([GRANT]);
    session.fetch.mockResolvedValue(json(200, { data: [GRANT] }));
    await expect(oauthApi.listOAuthGrants()).resolves.toEqual([GRANT]);
  });

  it("is null when the deployment has no MCP (404)", async () => {
    session.fetch.mockResolvedValue(json(404, { detail: "Not Found" }));
    await expect(oauthApi.listOAuthGrants()).resolves.toBeNull();
  });

  it("drops a row without an id or a name, and names an unnamed app by its client id", async () => {
    session.fetch.mockResolvedValue(
      json(200, {
        grants: [
          { client_name: "No id" },
          { id: 7, client_id: "cli-1" },
          { id: "x" },
          { ...GRANT, redirect_kind: "?" },
        ],
      }),
    );
    const grants = await oauthApi.listOAuthGrants();
    expect(grants?.map((g) => [g.id, g.client_name, g.redirect_kind])).toEqual([
      ["7", "cli-1", null],
      ["g1", "Claude", null],
    ]);
  });

  it("fails with the status and the server's sentence", async () => {
    session.fetch.mockResolvedValue(json(500, { detail: "Database unavailable" }));
    await expect(oauthApi.listOAuthGrants()).rejects.toMatchObject({ status: 500, message: "Database unavailable" });
  });

  it("fails on a body that isn't a list", async () => {
    session.fetch.mockResolvedValue(json(200, { nope: true }));
    await expect(oauthApi.listOAuthGrants()).rejects.toThrow();
  });
});

describe("disconnectOAuthGrant", () => {
  it("deletes the grant by its id with the Session", async () => {
    session.fetch.mockResolvedValue(new Response(null, { status: 204 }));
    await oauthApi.disconnectOAuthGrant("g/1");
    const [url, init] = session.fetch.mock.calls[0] as [string, RequestInit];
    expect(url).toMatch(/\/oauth\/grants\/g%2F1$/);
    expect(init.method).toBe("DELETE");
  });

  it("takes a 404 as already gone", async () => {
    session.fetch.mockResolvedValue(json(404, { detail: "Not found" }));
    await expect(oauthApi.disconnectOAuthGrant("g1")).resolves.toBeUndefined();
  });

  it("fails with the server's sentence otherwise", async () => {
    session.fetch.mockResolvedValue(json(500, { detail: "Try later" }));
    await expect(oauthApi.disconnectOAuthGrant("g1")).rejects.toMatchObject({ status: 500, message: "Try later" });
  });
});

describe("failureReason", () => {
  it("is the server's own sentence, punctuated", async () => {
    session.fetch.mockResolvedValue(json(503, { detail: "Database unavailable" }));
    const err = await oauthApi.listOAuthGrants().catch((e: unknown) => e);
    expect(failureReason(err)).toBe("Database unavailable.");
    expect(failureReason(new ApiError("You may not.", 403))).toBe("You may not.");
  });

  // "Couldn't load your connected apps. Couldn't load your connected apps (500)": the review's case.
  it("is nothing for a refusal the server gave no reason for", async () => {
    session.fetch.mockResolvedValue(new Response("{}", { status: 500 }));
    const err = await oauthApi.listOAuthGrants().catch((e: unknown) => e);
    expect(err).toMatchObject({ status: 500, unexplained: true, message: "Couldn't load your connected apps (500)" });
    expect(failureReason(err)).toBeNull();
  });

  it("is what was wrong with an answer the page couldn't use", () => {
    expect(failureReason(new OAuthRequestError("The answer came back without the app's address", 200))).toBe(
      "The answer came back without the app's address.",
    );
  });

  it("is nothing for what the browser threw on the way", () => {
    expect(failureReason(new TypeError("Failed to fetch"))).toBeNull();
    expect(failureReason(new DOMException("signal timed out", "TimeoutError"))).toBeNull();
    expect(failureReason(new Error("Session expired. Please log in again."))).toBeNull();
    expect(failureReason(null)).toBeNull();
  });
});
