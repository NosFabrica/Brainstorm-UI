/**
 * The two calls behind the `/connect` consent page, where a person lets an AI
 * app (Claude, ChatGPT, …) use the Brainstorm MCP as them. brainstorm_server is
 * the OAuth authorization server; its `/oauth/authorize` parks the app's
 * request and sends the browser here with the request's id
 * (docs/adr/0012-connect-is-the-mcp-consent-page.md).
 *
 * Neither answer is wrapped in `{ code, data, message }`: the OAuth endpoints
 * answer bare, as the spec they follow does. A wrapped answer is read too.
 */

import { authenticatedFetch, fetch, getBrainstormApi, jsonBody } from "./core";

/** `GET /oauth/requests/{id}`: what the app asking is, as the server registered it. */
export interface OAuthRequest {
  /** The app's own name for itself — its claim, not a verified fact. */
  client_name: string;
  /** The app's home page, if it gave one — also its claim. */
  client_uri?: string | null;
  /** Sent by the server, never drawn: a picture from the app could be anyone's logo. */
  logo_uri?: string | null;
  /** Where the browser goes back to with the answer: the thing to check. */
  redirect_host: string;
  /** The MCP the app will reach (the server's `MCP_PUBLIC_URL`). */
  resource?: string | null;
  expires_at?: string | number | null;
}

/** `POST /oauth/decide`: where to send the browser with the answer. */
export interface OAuthDecision {
  redirect_to: string;
}

/** A refused OAuth call; `status` tells an expired request (404/410) from the rest. */
export class OAuthRequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "OAuthRequestError";
  }
}

function unwrap(json: unknown): Record<string, unknown> | null {
  if (!json || typeof json !== "object") return null;
  const data = (json as { data?: unknown }).data;
  return (data && typeof data === "object" ? data : json) as Record<string, unknown>;
}

/** FastAPI's `detail`, an OAuth `error_description`, or a `message` — whichever is a sentence. */
async function refusal(response: Response, fallback: string): Promise<OAuthRequestError> {
  const body = (await response.json().catch(() => null)) as Record<string, unknown> | null;
  const said = [body?.detail, body?.error_description, body?.message].find(
    (v): v is string => typeof v === "string" && v.trim() !== "",
  );
  return new OAuthRequestError(said ?? `${fallback} (${response.status})`, response.status);
}

const text = (v: unknown): string | null => (typeof v === "string" && v.trim() !== "" ? v.trim() : null);

export const oauthApi = {
  /** Public: the id is the secret, and someone not yet signed in sees which app is asking. */
  async getOAuthRequest(id: string): Promise<OAuthRequest> {
    const response = await fetch(`${getBrainstormApi()}/oauth/requests/${encodeURIComponent(id)}`, {
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) throw await refusal(response, "Couldn't load the request");
    const data = unwrap(await response.json().catch(() => null));
    const clientName = text(data?.client_name);
    const redirectHost = text(data?.redirect_host);
    if (!data || !clientName || !redirectHost) {
      throw new OAuthRequestError("The request came back without the app's name or address", response.status);
    }
    return {
      client_name: clientName,
      client_uri: text(data.client_uri),
      logo_uri: text(data.logo_uri),
      redirect_host: redirectHost,
      resource: text(data.resource),
      expires_at: (data.expires_at as string | number | null | undefined) ?? null,
    };
  },

  /**
   * Allow or deny, as the signed-in person (their Session). Either way the
   * server answers with where to send the browser — a code on allow,
   * `error=access_denied` on deny — and the request is used up.
   */
  async decideOAuthRequest(id: string, approve: boolean): Promise<OAuthDecision> {
    const response = await authenticatedFetch(`${getBrainstormApi()}/oauth/decide`, {
      ...jsonBody("POST", { request: id, approve }),
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) throw await refusal(response, "Couldn't send your answer");
    const data = unwrap(await response.json().catch(() => null));
    const redirectTo = text(data?.redirect_to);
    if (!redirectTo) throw new OAuthRequestError("The answer came back without a way back to the app", response.status);
    return { redirect_to: redirectTo };
  },
};
