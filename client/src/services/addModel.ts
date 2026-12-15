/**
 * A model reached as an OpenAI-style chat completion, for the add-by-asking
 * loop (lib/addAgent): the way the AI model settings call any provider (a
 * saved key and its URL are handed straight to this), from the reader's
 * browser to the provider, with the reader's own key. Nothing here stores
 * the key.
 *
 * Anthropic answers this format through its compatibility endpoint, which it
 * offers for comparing models rather than as its main way in; it wants a
 * version, a limit, and a header saying a web page means to call it directly.
 *
 * Brainstorm AI (lib/houseModel) is reached the same way, at Brainstorm's own server with the
 * reader's session in place of a key: it needs a limit too, and says why it refuses in its own
 * headers.
 */
import type { AgentMessage, Model, ModelReply, ModelRequest, ToolCall } from "@/lib/addAgent";
import { isSecureAgentUrl, modelsRequest } from "@/lib/agentKeys";
import { houseFetch, houseRefusal, isHouse } from "@/lib/houseModel";

export interface ModelKey {
  /** The provider's API root, as `https://host/v1`. */
  url: string;
  key: string;
  model: string;
}

type Fetcher = (url: string, init: RequestInit) => Promise<Response>;

/** Anthropic requires a limit on what one reply may run to; a draft and a sentence fit well inside it. */
const ANTHROPIC_MAX_TOKENS = 4096;

function hostOf(url: string): URL | null {
  try {
    return new URL(url);
  } catch {
    return null;
  }
}

function wireMessage(message: AgentMessage): Record<string, unknown> {
  if (message.role === "user") return { role: "user", content: message.text };
  if (message.role === "tool") {
    return { role: "tool", tool_call_id: message.callId, content: JSON.stringify(message.output) };
  }
  return {
    role: "assistant",
    content: message.text,
    ...(message.toolCalls.length && {
      tool_calls: message.toolCalls.map((call) => ({
        id: call.id,
        type: "function",
        function: { name: call.name, arguments: JSON.stringify(call.input ?? {}) },
      })),
    }),
  };
}

function parsed(json: unknown): unknown {
  if (typeof json !== "string") return json ?? null;
  try {
    return JSON.parse(json);
  } catch {
    return null;
  }
}

function replyOf(body: unknown): ModelReply {
  const message = (body as { choices?: { message?: Record<string, unknown> }[] } | null)?.choices?.[0]?.message;
  const calls = Array.isArray(message?.tool_calls) ? (message.tool_calls as Record<string, unknown>[]) : [];
  return {
    text: typeof message?.content === "string" && message.content ? message.content : null,
    toolCalls: calls.map((call, i): ToolCall => {
      const fn = (call.function ?? {}) as { name?: unknown; arguments?: unknown };
      return {
        id: typeof call.id === "string" ? call.id : `call-${i}`,
        name: typeof fn.name === "string" ? fn.name : "",
        input: parsed(fn.arguments),
      };
    }),
  };
}

/** One draft's request, as every provider takes it. */
function requestBody(model: string, request: ModelRequest) {
  return {
    model,
    messages: [{ role: "system", content: request.system }, ...request.messages.map(wireMessage)],
    tools: request.tools.map((tool) => ({
      type: "function",
      function: { name: tool.name, description: tool.description, parameters: tool.inputSchema },
    })),
    // The model decides whether to draft or to ask: some models refuse a forced call outright.
    tool_choice: "auto",
  };
}

/**
 * Brainstorm AI: the reader's session goes with each call (`houseFetch`), and the gateway holds
 * every call to a limit, so one is always sent, as small as Anthropic's: a draft fits well inside it.
 */
function houseModel({ url, model }: { url: string; model: string }, fetcher: Fetcher): Model {
  return async (request: ModelRequest) => {
    let response: Response;
    try {
      response = await fetcher(`${url.replace(/\/+$/, "")}/chat/completions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...requestBody(model, request), max_tokens: ANTHROPIC_MAX_TOKENS }),
      });
    } catch (e) {
      // The session's own errors (one asleep, one that couldn't be renewed, a 403) say what is wrong;
      // a fetch that fails outright is the network's.
      if (e instanceof TypeError || !(e instanceof Error))
        throw new Error("Couldn't reach Brainstorm AI from this page. Try again shortly.");
      throw e;
    }
    if (!response.ok) {
      const refused = houseRefusal(response);
      if (refused) throw new Error(refused);
      const why = saidWrong(await response.json().catch(() => null), "");
      if (why && NOT_AS_ASKED.includes(response.status) && NO_TOOLS.test(why))
        throw new Error(`Brainstorm AI can't use tools here, and adding to a list needs them. It said: ${why}`);
      throw new Error(`Brainstorm AI answered with an error (${response.status})${why ? `: ${why}` : "."}`);
    }
    return replyOf(await response.json().catch(() => null));
  };
}

/** What of a provider's own words is passed on: enough to say what is wrong, not a page of it. */
const SAID_AT_MOST = 200;

/**
 * What the provider says is wrong, in its own words, for an error the person may be able to put
 * right (a model it doesn't have, a balance that ran out). Never with the key in it: a provider
 * that quotes the key back has it taken out.
 */
function saidWrong(body: unknown, key: string): string | null {
  // Under `error`; under `detail` where the provider wraps it (a Routstr node does) or says it there
  // in a line; or as `message` alone.
  const at = body as { error?: unknown; detail?: unknown; message?: unknown } | null;
  const detail = at?.detail;
  const error =
    at?.error ?? (detail && typeof detail === "object" ? (detail as { error?: unknown }).error : detail) ?? at?.message;
  const said = typeof error === "string" ? error : (error as { message?: unknown } | null)?.message;
  if (typeof said !== "string" || !said.trim()) return null;
  const clean = (key ? said.split(key).join("your key") : said).replace(/\s+/g, " ").trim();
  return clean.length > SAID_AT_MOST ? `${clean.slice(0, SAID_AT_MOST)}…` : clean;
}

/** What a provider calls tool calls, when it names them as a thing a model does or a setting it is sent. */
const TOOLS = "(?:tools?(?:[ _-](?:use|calls?|calling|choice))?|function[ _-]?calling)";
/**
 * How a provider says a model takes no tool calls: tools are the very thing not supported ("does
 * not support tools", "`tool_choice` is not supported"), or no host for the model takes them.
 * Tools named beside something else unsupported (a keyword in a tool's description) is not that.
 */
const NO_TOOLS = new RegExp(
  [
    `(?:not|n't)\\s+support\\w*\\s+(?:the\\s+)?['"\`]?${TOOLS}\\b(?!\\[)`,
    `\\b${TOOLS}['"\`]?(?:\\s+parameter)?\\s+(?:is|are)\\s*(?:not|n't)\\s+supported`,
    "no endpoints found that support tool",
  ].join("|"),
  "i",
);
/** The answers a provider gives a request it can't run as asked. A 403 is about the account, not the model. */
const NOT_AS_ASKED = [400, 404, 422];

export function chatCompletionsModel({ url, key, model }: ModelKey, fetcher?: Fetcher): Model {
  if (isHouse(url)) return houseModel({ url, model }, fetcher ?? houseFetch);
  const send: Fetcher = fetcher ?? ((u, init) => fetch(u, init));
  return async (request: ModelRequest) => {
    const root = hostOf(url);
    // A key in cleartext is a key given away: the one rule for a saved key's address (lib/agentKeys).
    if (!root || !isSecureAgentUrl(url, key)) throw new Error("Your AI provider's address must start with https://.");
    const anthropic = root.host === "api.anthropic.com";

    // The key as every call with a saved key carries it, Anthropic's own headers among them, and
    // none at all where there is no key (a runner on this computer).
    const headers: Record<string, string> = {
      ...modelsRequest({ key, url }).headers,
      "Content-Type": "application/json",
    };
    const body = {
      ...requestBody(model, request),
      ...(anthropic && { max_tokens: ANTHROPIC_MAX_TOKENS }),
    };

    let response: Response;
    try {
      response = await send(`${url.replace(/\/+$/, "")}/chat/completions`, {
        method: "POST",
        headers,
        body: JSON.stringify(body),
      });
    } catch {
      throw new Error("Couldn't reach your AI provider from this page.");
    }
    if (response.status === 401) throw new Error("Your AI provider refused that key.");
    if (response.status === 429)
      throw new Error("Your AI provider is turning requests away for now. Try again shortly.");
    if (!response.ok) {
      const why = saidWrong(await response.json().catch(() => null), key);
      // A balance held against the key has run out: the key is good, and is not what to change.
      if (response.status === 402)
        throw new Error(
          why
            ? `The balance on your key won't cover this: ${why}`
            : "The balance on your key won't cover this. Add to it with your AI provider, or pick a model that costs less.",
        );
      // The model, or whoever hosts it, takes no tool calls: said as that, since the key and the
      // address are good and another model is the way on. The provider's words are kept beside it,
      // in case they meant something else.
      if (why && NOT_AS_ASKED.includes(response.status) && NO_TOOLS.test(why))
        throw new Error(
          `This model can't use tools, and adding to a list needs them. Pick another model, or use another key. Your AI provider said: ${why}`,
        );
      // A 403 with a reason is a limit reached or a model not on the plan; with none, most likely the key.
      if (response.status === 403)
        throw new Error(why ? `Your AI provider turned this down (403): ${why}` : "Your AI provider refused that key.");
      throw new Error(`Your AI provider answered with an error (${response.status})${why ? `: ${why}` : "."}`);
    }
    return replyOf(await response.json().catch(() => null));
  };
}
