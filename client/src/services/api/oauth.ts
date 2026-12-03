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

import { REDIRECT_KINDS, type RedirectKind } from "@/lib/oauthConsent";
import { authenticatedFetch, fetch, getBrainstormApi, jsonBody } from "./core";
import { ApiError } from "./error";

/** `GET /oauth/requests/{id}`: what the app asking is, as the server registered it. */
export interface OAuthRequest {
  /** The app's own name for itself — its claim, not a verified fact. */
  client_name: string;
  /** The app's home page, if it gave one — also its claim. */
  client_uri?: string | null;
  /** Sent by the server, never drawn: a picture from the app could be anyone's logo. */
  logo_uri?: string | null;
  /**
   * Where the browser goes back to with the answer: the thing to check. Host or
   * host:port for a website or loopback address; for an app on this device,
   * `<scheme>://<authority>` or `<scheme>:`.
   */
  redirect_host: string;
  /** `web`, `loopback` or `app`; null from a server that predates native-app callbacks. */
  redirect_kind?: RedirectKind | null;
  /** The exact registered URI the answer is appended to (not secret); null from an older server. */
  redirect_uri?: string | null;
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
    /** The server gave no reason: the message is only what was being done, and the status. */
    readonly unexplained = false,
  ) {
    super(message);
    this.name = "OAuthRequestError";
  }
}

/**
 * Why a call failed, as a sentence to print after the page's own: what the
 * server said, or what was wrong with its answer. Null when there is nothing
 * to add — a refusal without a reason, and anything thrown on the way there (a
 * lost connection's `TypeError: Failed to fetch`, a timeout's "signal timed
 * out"), whose words are the browser's, not for people.
 */
export function failureReason(err: unknown): string | null {
  const known = (err instanceof OAuthRequestError && !err.unexplained) || err instanceof ApiError;
  const said = known ? err.message.trim() : "";
  if (!said) return null;
  return /[.!?…]$/.test(said) ? said : `${said}.`;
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
  return new OAuthRequestError(said ?? `${fallback} (${response.status})`, response.status, !said);
}

const text = (v: unknown): string | null => (typeof v === "string" && v.trim() !== "" ? v.trim() : null);

/** A kind this page knows; anything else is read as not said, and the page checks as it always has. */
const kindOf = (v: unknown): RedirectKind | null => REDIRECT_KINDS.find((k) => k === v) ?? null;

/** `GET /oauth/grants`: one app the signed-in person allowed, and hasn't disconnected. */
export interface OAuthGrant {
  id: string;
  client_id: string;
  /** The app's own name for itself, as it was when the person allowed it. */
  client_name: string;
  client_uri: string | null;
  redirect_kind: RedirectKind | null;
  /** Where its access went: a host, host:port, or an app's `<scheme>:` (display only). */
  redirect_host: string | null;
  created_at: string | null;
  last_used_at: string | null;
}

function grantOf(raw: unknown): OAuthGrant | null {
  if (!raw || typeof raw !== "object") return null;
  const g = raw as Record<string, unknown>;
  const id = typeof g.id === "number" ? String(g.id) : text(g.id);
  const clientId = text(g.client_id) ?? "";
  const name = text(g.client_name) ?? (clientId || null);
  if (!id || !name) return null;
  return {
    id,
    client_id: clientId,
    client_name: name,
    client_uri: text(g.client_uri),
    redirect_kind: kindOf(g.redirect_kind),
    redirect_host: text(g.redirect_host),
    created_at: text(g.created_at),
    last_used_at: text(g.last_used_at),
  };
}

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
      redirect_kind: kindOf(data.redirect_kind),
      redirect_uri: text(data.redirect_uri),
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

  /**
   * The signed-in person's Connected apps, newest first — or null when this
   * deployment answers 404: the MCP isn't switched on there, so there is
   * nothing to list and nothing to say about it.
   */
  async listOAuthGrants(): Promise<OAuthGrant[] | null> {
    const response = await authenticatedFetch(`${getBrainstormApi()}/oauth/grants`, {
      signal: AbortSignal.timeout(10000),
    });
    if (response.status === 404) return null;
    if (!response.ok) throw await refusal(response, "Couldn't load your connected apps");
    const body = unwrap(await response.json().catch(() => null));
    const list = Array.isArray(body) ? body : body?.grants;
    if (!Array.isArray(list)) throw new OAuthRequestError("The list of connected apps came back empty-handed", 200);
    return list.map(grantOf).filter((g): g is OAuthGrant => g !== null);
  },

  /**
   * End one Connected app's access: its refresh token stops working and its
   * next MCP call is refused. A 404 means it's not there to end — disconnected
   * already, from another tab or by signing out everywhere — which is what was
   * asked, so it resolves too.
   */
  async disconnectOAuthGrant(id: string): Promise<void> {
    const response = await authenticatedFetch(`${getBrainstormApi()}/oauth/grants/${encodeURIComponent(id)}`, {
      method: "DELETE",
      signal: AbortSignal.timeout(15000),
    });
    if (response.ok || response.status === 404) return;
    throw await refusal(response, "Couldn't disconnect the app");
  },
};
