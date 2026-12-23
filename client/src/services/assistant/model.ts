/**
 * A model reached as an OpenAI-style chat completion, for the add-by-asking
 * loop (lib/assistant): the way the AI model settings call any provider (a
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
import type { AgentMessage, Model, ModelReply, ModelRequest } from "@/lib/assistant";
import { isSecureAgentUrl, modelsRequest } from "@/lib/agentKeys";
import {
  HOUSE_MAX_TOKENS,
  HOUSE_NAME,
  HouseError,
  houseBusyFor,
  houseBusyWithACall,
  houseCall,
  houseFailure,
  houseFetch,
  isHouse,
} from "@/lib/houseModel";
import { answerFromStream, answerOf, StreamBroken, type Answer } from "./answer";

export interface ModelKey {
  /** The provider's API root, as `https://host/v1`. */
  url: string;
  key: string;
  model: string;
  /** Brainstorm AI's first model, asked where the server no longer takes `model` (a list read before it changed). */
  instead?: string;
}

type Fetcher = (url: string, init: RequestInit) => Promise<Response>;

/** Anthropic requires a limit on what one reply may run to; a draft and a sentence fit well inside it. */
const ANTHROPIC_MAX_TOKENS = 4096;
/**
 * Brainstorm AI's: all the gateway allows. Only what is written, a model's thinking with it, is counted against the plan, and an answer
 * in code can't be cut and gone on with safely: the model loses the indent (seen 2026-12-22).
 */
const HOUSE_REPLY_TOKENS = HOUSE_MAX_TOKENS;
/** The limit a call that was cut off is asked again with, where going on from it can't work. */
const LONGEST_REPLY_TOKENS = HOUSE_MAX_TOKENS;
/** How many times an answer in words that was cut off is gone on with. */
const GO_ON_MOST = 2;
/** Asks for the rest of an answer. Shown where it stopped, GetSoundAI's model picks it up mid-sentence; told only to go on, it repeats words. */
const goOn = (had: string) =>
  `Your answer was cut off by its length limit. It stops at: "${had.slice(-80)}". Write all the rest of it, from the very next word to its end. Don't repeat what is written, start over, or say that you are going on.`;
/** What the person reads at the end of an answer still cut off after that. */
const CUT_OFF = "\n\n(This ran past the longest answer I can give at once. Ask me to go on.)";
const CALL_TOO_LONG = "That was too long to write in one go. Try asking for it in smaller parts.";

/** How many times a busy Brainstorm AI is waited for, a call, before the person is told. */
const WAITS_MOST = 2;
/**
 * The waits before those, where it's busy with a call: most are over in a second or two, and the reader's
 * own just stopped can hold on some ten seconds (seen on staging, 2026-12-22). The first is unsaid.
 */
const SOON_SECONDS = [2, 4, 8];

/** Waits, or until it's stopped. */
const pause = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve) => {
    if (signal?.aborted) return resolve();
    const over = () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", over);
      resolve();
    };
    const timer = setTimeout(over, ms);
    signal?.addEventListener("abort", over, { once: true });
  });

function hostOf(url: string): URL | null {
  try {
    return new URL(url);
  } catch {
    return null;
  }
}

function wireMessage(message: AgentMessage): Record<string, unknown> {
  if (message.role === "user") {
    const { text, photo } = message;
    return {
      role: "user",
      content: photo
        ? [
            { type: "text", text },
            { type: "image_url", image_url: { url: photo } },
          ]
        : text,
    };
  }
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

/** One draft's request, as every provider takes it. */
function requestBody(model: string, request: ModelRequest, messages: AgentMessage[]) {
  return {
    model,
    messages: [{ role: "system", content: request.system }, ...messages.map(wireMessage)],
    // With none to offer nothing is said of them: providers refuse an empty list, or a choice among none.
    ...(request.tools.length && {
      tools: request.tools.map((tool) => ({
        type: "function",
        function: { name: tool.name, description: tool.description, parameters: tool.inputSchema },
      })),
      // The model decides whether to draft or to ask: some models refuse a forced call outright.
      tool_choice: "auto",
    }),
  };
}

/** The least and most that what goes on may repeat of what it goes on from. */
const REPEATS_LEAST = 6;
const REPEATS_MOST = 300;

/** The longest part of an answer let go of to go on from a whole line or sentence, and from a whole word. */
const UNFINISHED_MOST = 600;
const WORD_MOST = 40;

/**
 * An answer cut off, up to its last whole line or sentence, or word where that is far back. A limit falls
 * inside a word as easily as after one, and a model asked to go on mid-sentence or mid-line of code drops
 * a word now and then (GetSoundAI's, 2026-12-22): what was left unfinished is written again instead.
 */
export function toLastWhole(text: string): string {
  const ends = [...text.matchAll(/\n|[.!?]["”’)*]*\s+|[。！？]/g)].at(-1);
  const whole = ends ? ends.index + ends[0].length : 0;
  if (whole && text.length - whole <= UNFINISHED_MOST) return text.slice(0, whole);
  return text.replace(/(?<=\s)\S+$/, (word) => (word.length > WORD_MOST ? word : ""));
}

/** An answer cut off (`toLastWhole`), and what went on from it, which may repeat a few words of the end first. */
export function joined(had: string, more: string): string {
  if (!had || !more) return had + more;
  const start = more.trimStart();
  const end = had.trimEnd();
  for (let n = Math.min(REPEATS_MOST, start.length, end.length); n >= REPEATS_LEAST; n--)
    if (end.endsWith(start.slice(0, n))) return end + start.slice(n);
  // At a line's start, spaces are its indent; after a space, they're one too many.
  if (/\n$/.test(had)) return had + more.replace(/^\n+/, "");
  return had + (/\s$/.test(had) ? start : more);
}

/**
 * The whole of an answer, though a limit cut it off. Words are gone on with from where they stop. A
 * tool call can't be: half a call is no call, so it is asked for again with all the room there is.
 *
 * `ask` makes one call: the conversation, the limit on its answer (null: none is sent), and the
 * words already had, that what it streams comes after.
 */
async function whole(
  messages: AgentMessage[],
  limit: number | null,
  ask: (messages: AgentMessage[], limit: number | null, before: string) => Promise<Answer>,
): Promise<ModelReply> {
  /** The answer so far, up to its last whole line or sentence, and as it was cut. */
  let had = "";
  let asCut = "";
  let room = limit;
  for (let gone = 0; ;) {
    const asked: AgentMessage[] = had
      ? [...messages, { role: "assistant", text: had, toolCalls: [] }, { role: "user", text: goOn(had) }]
      : messages;
    const { reply, cut } = await ask(asked, room, had);
    const text = reply.text ? joined(had, reply.text) : asCut;
    if (!cut) return { ...reply, text: text || null };
    if (reply.toolCalls.length || !reply.text) {
      if (room !== null && room < LONGEST_REPLY_TOKENS) {
        room = LONGEST_REPLY_TOKENS;
        continue;
      }
      if (!asCut) throw new Error(CALL_TOO_LONG);
      return { text: asCut + CUT_OFF, toolCalls: [] };
    }
    asCut = text;
    had = toLastWhole(text);
    if (++gone > GO_ON_MOST) return { text: text + CUT_OFF, toolCalls: [] };
  }
}

/**
 * Brainstorm AI: the reader's session goes with each call (`houseCall`), and the gateway holds every
 * call to a limit, so one is always sent. Its words are streamed to whoever shows them (`saying`).
 * Busy is waited for: a turn may be several calls in, and what it has done would go with it.
 */
export function houseModel(
  { url, model, instead }: { url: string; model: string; instead?: string },
  fetcher: Fetcher = houseFetch,
  wait: typeof pause = pause,
): Model {
  let using = model;
  return (request, live) =>
    whole(request.messages, HOUSE_REPLY_TOKENS, async (messages, limit, before) => {
      const { signal, saying, waiting } = live ?? {};
      const call = () =>
        houseCall(
          `${url.replace(/\/+$/, "")}/chat/completions`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              ...requestBody(using, request, messages),
              max_tokens: limit,
              ...(saying && { stream: true, stream_options: { include_usage: true } }),
            }),
            ...(signal && { signal }),
          },
          fetcher,
        );
      const patiently = async () => {
        let response = await call();
        for (let soon = 0, waited = 0; ;) {
          const asked = houseBusyFor(response);
          if (asked === null) break;
          const early = houseBusyWithACall(response) ? SOON_SECONDS[soon] : undefined;
          if (early === undefined && waited++ === WAITS_MOST) break;
          const seconds = Math.min(asked, early ?? asked);
          const said = early === undefined || soon++ > 0;
          void response.body?.cancel().catch(() => {});
          if (said) waiting?.(seconds);
          await wait(seconds * 1000, signal);
          signal?.throwIfAborted();
          if (said) waiting?.(null);
          response = await call();
        }
        return response;
      };
      let response = await patiently();
      let failed = response.ok ? null : await houseFailure(response);
      if (failed && response.status === 422 && instead && using !== instead && NOT_THAT_MODEL.test(failed.said ?? "")) {
        using = instead;
        response = await patiently();
        failed = response.ok ? null : await houseFailure(response);
      }
      if (failed) {
        if (failed.said && NOT_AS_ASKED.includes(response.status) && NO_TOOLS.test(failed.said))
          throw new Error(
            `Brainstorm AI can't use tools here, and adding to a list needs them. It said: ${failed.said}`,
          );
        throw new Error(failed.message);
      }
      const streamed = saying && /event-stream/i.test(response.headers.get("content-type") ?? "");
      if (!streamed || !response.body) return answerOf(await response.json().catch(() => null), limit);
      try {
        return await answerFromStream(response.body, limit, (text) => saying(joined(before, text)));
      } catch (e) {
        if (signal?.aborted) throw e;
        if (e instanceof StreamBroken && e.said) throw new Error(`${HOUSE_NAME} stopped mid-answer: ${e.said}`);
        throw new HouseError(`${HOUSE_NAME} stopped before its answer was finished. Try again shortly.`, "network");
      }
    });
}

/** The gateway's refusal of a model it doesn't offer (brainstorm_server `ai_gateway/router.py`). */
const NOT_THAT_MODEL = /^model must be one of:/;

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

export function chatCompletionsModel({ url, key, model, instead }: ModelKey, fetcher?: Fetcher): Model {
  if (isHouse(url)) return houseModel({ url, model, ...(instead && { instead }) }, fetcher);
  const send: Fetcher = fetcher ?? ((u, init) => fetch(u, init));
  return async (request: ModelRequest, live) => {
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
    // Not streamed: its words are shown once they are whole.
    return whole(request.messages, anthropic ? ANTHROPIC_MAX_TOKENS : null, async (messages, limit) => {
      const body = {
        ...requestBody(model, request, messages),
        ...(limit !== null && { max_tokens: limit }),
      };

      let response: Response;
      try {
        response = await send(`${url.replace(/\/+$/, "")}/chat/completions`, {
          method: "POST",
          headers,
          body: JSON.stringify(body),
          ...(live?.signal && { signal: live.signal }),
        });
      } catch (e) {
        if (live?.signal?.aborted) throw e;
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
          throw new Error(
            why ? `Your AI provider turned this down (403): ${why}` : "Your AI provider refused that key.",
          );
        throw new Error(`Your AI provider answered with an error (${response.status})${why ? `: ${why}` : "."}`);
      }
      return answerOf(await response.json().catch(() => null), limit);
    });
  };
}
