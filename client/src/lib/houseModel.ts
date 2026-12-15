/**
 * Brainstorm AI: the model Brainstorm runs for its readers, so a reader needs no key of their own
 * for the chat or the paper. It is GetSoundAI's model, reached through Brainstorm's server at
 * `<API>/user/ai/v1` (brainstorm_server ADR ai-gateway/0002), OpenAI's way, with the reader's
 * session. Each call counts against the tokens their plan includes. GetSoundAI sees what is sent.
 *
 * It answers wherever the reader hasn't chosen a key of their own: a key saved in their AI model
 * settings, or one typed for a session, is used in its place (docs/adr/0014).
 *
 * Its address is spoken of as a key's is, an `AgentKey` with no key, so the code that asks a model
 * for a draft or a page is the same: what differs is how it is reached (`houseFetch`, with the
 * session), what a call must carry (`HOUSE_MAX_TOKENS`, and nothing a gateway refuses), and what a
 * refusal means (`houseRefusal`).
 */
import type { AgentKey } from "@/lib/agentKeys";
import { authenticatedFetch, getBrainstormApi, optionalAuthFetch } from "@/services/api/core";

export const HOUSE_NAME = "Brainstorm AI";

/** Who runs it, for the reader to know before they send it anything. */
export const HOUSE_RUNNER = "GetSoundAI";

/** The most one answer may run to: SoundAI's own limit, which the gateway holds every call to. */
export const HOUSE_MAX_TOKENS = 32_000;

/** Where Brainstorm AI is reached, as an OpenAI root; "" where this build names no server. */
export function houseRoot(): string {
  const api = getBrainstormApi();
  return api ? `${api}/user/ai/v1` : "";
}

/** Whether an address is Brainstorm AI's. */
export function isHouse(url: string | null | undefined): boolean {
  const root = houseRoot();
  return !!root && !!url && url.replace(/\/+$/, "") === root;
}

/** Brainstorm AI as a key is spoken of: its address, and no key, as the session goes with each call. */
export function houseKey(): AgentKey {
  return { key: "", url: houseRoot() };
}

/** A call to Brainstorm AI: with the reader's session, renewed on a 401 (services/api/core). */
export function houseFetch(url: string, init: RequestInit = {}): Promise<Response> {
  return authenticatedFetch(url, init);
}

export type HouseModel =
  /** Being asked whether this server offers it. */
  | { status: "checking" }
  /** Offered, with the model it answers as. */
  | { status: "ready"; model: string }
  /** Not offered here: signed out, an older server, readers' AI off, or it couldn't be asked. */
  | { status: "off" };

/**
 * Whether this server offers Brainstorm AI, and its model: `GET /user/ai/v1/models`, which answers
 * from the server's settings and costs nothing. A 404 is a server without it. Asked as a page's
 * own reads are, so a session that can't be renewed is an answer of "off", never a redirect.
 */
export async function readHouseModel(fetcher: typeof houseFetch = optionalAuthFetch): Promise<HouseModel> {
  const root = houseRoot();
  if (!root) return { status: "off" };
  const response = await fetcher(`${root}/models`);
  if (!response.ok) return { status: "off" };
  const body = (await response.json().catch(() => null)) as { data?: { id?: unknown }[] } | null;
  const model = body?.data?.find((m) => typeof m?.id === "string" && m.id)?.id;
  return typeof model === "string" ? { status: "ready", model } : { status: "off" };
}

/** "in about 3 hours", from a `Retry-After` in seconds; "" when there is none. */
export function backIn(retryAfter: string | null): string {
  const seconds = Number(retryAfter);
  if (!retryAfter || !Number.isFinite(seconds) || seconds <= 0) return "";
  if (seconds < 90) return `in about ${Math.max(1, Math.round(seconds))} seconds`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 90) return `in about ${minutes} minutes`;
  const hours = Math.round(seconds / 3600);
  if (hours < 36) return `in about ${hours} hours`;
  return `in about ${Math.round(seconds / 86_400)} days`;
}

/** Where a reader adds a model of their own, said in the words its page uses. */
const OWN_MODEL = "add your own model in Settings › Assistants › AI model";

/**
 * What a refusal from Brainstorm AI means, for the reader, from the server's `X-Reason` and
 * `Retry-After`: null for an answer that isn't one of the gateway's own refusals.
 */
export function houseRefusal(response: Pick<Response, "status" | "headers">): string | null {
  const reason = response.headers.get("x-reason") ?? "";
  const when = backIn(response.headers.get("retry-after"));
  switch (reason) {
    case "ai-token-quota":
      return when
        ? `You've used the Brainstorm AI your plan includes for now. It's back ${when}, or ${OWN_MODEL}.`
        : `Your plan doesn't include Brainstorm AI. To use AI, ${OWN_MODEL}.`;
    case "ai-reader-rate":
    case "ai-reader-busy":
    case "ai-gateway-busy":
      return `Brainstorm AI is busy. Try again ${when || "shortly"}.`;
    case "ai-usage-unavailable":
      return "Brainstorm AI can't be used right now. Try again shortly.";
    case "soundai-unreachable":
      return "Brainstorm AI isn't answering right now. Try again shortly.";
    default:
      return null;
  }
}
