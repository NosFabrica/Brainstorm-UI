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

/**
 * Brainstorm AI couldn't be asked, in the reader's words. `network`: the page didn't reach the
 * server, and asking again may help. `session`: the reader's session stood in the way (asleep
 * behind a lock, not renewed, or not allowed): asking again as they are won't.
 */
export class HouseError extends Error {
  constructor(
    message: string,
    readonly kind: "network" | "session",
    readonly status: number | null = null,
  ) {
    super(message);
    this.name = "HouseError";
  }
}

/**
 * A call to Brainstorm AI whose failures to ask are a `HouseError`: the session's own errors
 * (services/api/core) say what is wrong in a session's terms, which mean nothing to a reader
 * who never thought of one. A call the caller called off is passed on as it is.
 */
export async function houseCall(
  url: string,
  init: RequestInit = {},
  fetcher: (url: string, init: RequestInit) => Promise<Response> = houseFetch,
): Promise<Response> {
  try {
    return await fetcher(url, init);
  } catch (err) {
    if (init.signal?.aborted) throw err;
    if (err instanceof TypeError)
      throw new HouseError(`Couldn't reach ${HOUSE_NAME} from this page. Try again shortly.`, "network");
    const name = (err as { name?: unknown } | null)?.name;
    const status = (err as { status?: unknown } | null)?.status;
    if (name === "SessionDeferredError")
      throw new HouseError(
        `${HOUSE_NAME} answers when you're signed in: unlock your account, then try again.`,
        "session",
      );
    if (name === "ReauthThrottledError")
      throw new HouseError(`Too many sign-ins just now. Try ${HOUSE_NAME} again in a moment.`, "session");
    if (status === 403) throw new HouseError(`${HOUSE_NAME} isn't open to this account.`, "session", 403);
    throw new HouseError(`Sign in again to use ${HOUSE_NAME}.`, "session");
  }
}

/** A failed answer from Brainstorm AI: what to tell the reader, the gateway's reason, and what it said. */
export interface HouseFailure {
  message: string;
  /** The gateway's `X-Reason`, for a refusal of its own. */
  code: string | null;
  /** The model server's own words, for an answer that isn't the gateway's refusal. */
  said: string | null;
}

/** What of a failed answer's own words is passed on: enough to say what is wrong. */
const SAID_AT_MOST = 160;

/** A failed answer from Brainstorm AI, read once (its body is spent). */
export async function houseFailure(response: Response): Promise<HouseFailure> {
  const refused = houseRefusal(response);
  if (refused) return { message: refused, code: response.headers.get("x-reason"), said: null };
  const text = await response.text().catch(() => "");
  let said: unknown = text;
  try {
    const body = JSON.parse(text) as { error?: unknown; detail?: unknown; message?: unknown } | null;
    const error = body?.error ?? body?.detail ?? body?.message;
    said = typeof error === "object" && error ? (error as { message?: unknown }).message : error;
  } catch {
    // Not JSON: the text is what it said.
  }
  const clean = typeof said === "string" ? said.replace(/\s+/g, " ").trim().slice(0, SAID_AT_MOST) : "";
  return {
    message: `${HOUSE_NAME} answered with an error (${response.status})${clean ? `: ${clean}` : "."}`,
    code: null,
    said: clean || null,
  };
}

/**
 * What the reader's AI model is asked to do: the chat, which works by tools; the chat asked to think longer; a few
 * words for a box; a photo described.
 */
export type ModelJob = "chat" | "reasoning" | "words" | "photo";

export type HouseModel =
  /** Being asked whether this server offers it. */
  | { status: "checking" }
  /**
   * Offered, with the model it answers as: the paper's, and every job's that has none of its own.
   * `agent` is the one for a chat with tools, `quick` the one for words with none and `reasoning`
   * the one that thinks longer, where the server has them (brainstorm_server ADR ai-gateway/0003).
   */
  | { status: "ready"; model: string; agent?: string; quick?: string; reasoning?: string }
  /** Not offered here: signed out, an older server, readers' AI off, or not open to this account. */
  | { status: "off" }
  /**
   * Couldn't be asked just now: the server erred, was busy or didn't answer. Not "off": it may well
   * be offered, and with no key of the reader's own it is the only way to a model, so it is asked
   * again (hooks/useHouseModel) and the chat says so, with a way to try again.
   */
  | { status: "unreachable"; retry?: () => void };

/**
 * The model Brainstorm AI does a job with. A photo stays with the paper's: whether the chat models
 * see images isn't known (docs/adr/0014).
 */
export function houseModelFor(house: Extract<HouseModel, { status: "ready" }>, job: ModelJob): string {
  if (job === "chat") return house.agent ?? house.model;
  if (job === "reasoning") return house.reasoning ?? house.agent ?? house.model;
  if (job === "words") return house.quick ?? house.model;
  return house.model;
}

/**
 * Whether this server offers Brainstorm AI, and its models: `GET /user/ai/v1/models`, which answers
 * from the server's settings and costs nothing. A 404 is a server without it; a 401 or 403, an
 * account it isn't open to. Asked as a page's own reads are, so a session that can't be renewed is
 * an answer of "off", never a redirect. A server that erred, was busy (429) or didn't answer is
 * `unreachable`: asked again, not taken for one that doesn't offer it.
 */
export async function readHouseModel(fetcher: typeof houseFetch = optionalAuthFetch): Promise<HouseModel> {
  const root = houseRoot();
  if (!root) return { status: "off" };
  const response = await fetcher(`${root}/models`).catch(() => null);
  if (!response) return { status: "unreachable" };
  if (response.status === 429 || response.status >= 500) return { status: "unreachable" };
  if (!response.ok) return { status: "off" };
  const body = (await response.json().catch(() => null)) as { data?: unknown } | null;
  const listed = (Array.isArray(body?.data) ? (body.data as ({ id?: unknown; use?: unknown } | null)[]) : []).flatMap(
    (m) => (typeof m?.id === "string" && m.id ? [{ id: m.id, use: m.use }] : []),
  );
  // The first says no `use`: an older server lists nothing else.
  const model = (listed.find((m) => m.use === undefined) ?? listed[0])?.id;
  if (!model) return { status: "off" };
  const agent = listed.find((m) => m.use === "agent")?.id;
  const quick = listed.find((m) => m.use === "chat")?.id;
  const reasoning = listed.find((m) => m.use === "reasoning")?.id;
  return {
    status: "ready",
    model,
    ...(agent && { agent }),
    ...(quick && { quick }),
    ...(reasoning && { reasoning }),
  };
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

/** The refusals that are only a matter of time: this reader's last call still running, or everyone's at once. */
const BUSY = ["ai-reader-rate", "ai-reader-busy", "ai-gateway-busy"];
/** The longest wait worth making a reader sit through. */
const WAIT_AT_MOST = 60;

/** Whether it is busy with a call, this reader's or another's: most are over in a second or two. */
export const houseBusyWithACall = (response: Pick<Response, "status" | "headers">): boolean =>
  response.status === 429 && ["ai-reader-busy", "ai-gateway-busy"].includes(response.headers.get("x-reason") ?? "");

/** How many seconds to wait before asking a busy Brainstorm AI again; null for any other answer, or too long a wait. */
export function houseBusyFor(response: Pick<Response, "status" | "headers">): number | null {
  if (response.status !== 429 || !BUSY.includes(response.headers.get("x-reason") ?? "")) return null;
  const seconds = Number(response.headers.get("retry-after") ?? 10);
  return Number.isFinite(seconds) && seconds <= WAIT_AT_MOST ? Math.max(1, Math.ceil(seconds)) : null;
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
