/**
 * What a model answered, read from a Chat Completions body or from its stream, and whether it was
 * cut off: the same answer either way, for services/assistant/model.
 *
 * An answer can be cut off without saying so. GetSoundAI's server, seen 2026-12-22, ends a tool call
 * its limit cut short with `finish_reason: "tool_calls"` and its arguments as `{}`: all that tells is
 * that the answer came to exactly the tokens it was allowed. So both are read.
 */
import type { ModelReply, ToolCall } from "@/lib/assistant";

export interface Answer {
  reply: ModelReply;
  /** It ran into the limit: what is here is the start of an answer. */
  cut: boolean;
}

function parsed(json: unknown): unknown {
  if (typeof json !== "string") return json ?? null;
  try {
    return JSON.parse(json);
  } catch {
    return null;
  }
}

/** `limit` is the most tokens the call allowed, where it said. */
function answer(text: string, calls: ToolCall[], finish: unknown, usage: unknown, limit: number | null): Answer {
  const spent = (usage as { completion_tokens?: unknown } | null | undefined)?.completion_tokens;
  return {
    reply: { text: text || null, toolCalls: calls },
    cut: finish === "length" || (calls.length > 0 && limit !== null && typeof spent === "number" && spent >= limit),
  };
}

/** A whole answer, as its JSON has it. */
export function answerOf(body: unknown, limit: number | null): Answer {
  const said = body as { choices?: { message?: Record<string, unknown>; finish_reason?: unknown }[]; usage?: unknown };
  const choice = said?.choices?.[0];
  const message = choice?.message;
  const calls = Array.isArray(message?.tool_calls) ? (message.tool_calls as Record<string, unknown>[]) : [];
  return answer(
    typeof message?.content === "string" ? message.content : "",
    calls.map((call, i): ToolCall => {
      const fn = (call.function ?? {}) as { name?: unknown; arguments?: unknown };
      return {
        id: typeof call.id === "string" ? call.id : `call-${i}`,
        name: typeof fn.name === "string" ? fn.name : "",
        input: parsed(fn.arguments),
      };
    }),
    choice?.finish_reason,
    said?.usage,
    limit,
  );
}

/** How long the connection is given to close once the answer is whole. */
const CLOSE_WITHIN_MS = 1000;

/**
 * Reads what is left of a stream whose answer is whole. The gateway counts a call as running until its
 * stream closes: left at `[DONE]`, the next call can find this one still running, and be made to wait.
 */
async function toItsEnd(reader: ReadableStreamDefaultReader<Uint8Array>): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<true>((resolve) => (timer = setTimeout(() => resolve(true), CLOSE_WITHIN_MS)));
  const over = () =>
    reader.read().then(
      (r) => r.done,
      () => true,
    );
  while (!(await Promise.race([over(), late])));
  clearTimeout(timer);
}

/** The stream failed, or stopped, before the answer was whole. */
export class StreamBroken extends Error {
  constructor(readonly said: string | null = null) {
    super(said ?? "the answer stopped before it was finished");
    this.name = "StreamBroken";
  }
}

interface Delta {
  content?: unknown;
  tool_calls?: { index?: unknown; id?: unknown; function?: { name?: unknown; arguments?: unknown } }[];
}

/**
 * An answer read from its event stream to its end. `saying` is told the words so far, each time more
 * arrive. One that ends with neither a finish reason nor `[DONE]` was cut by the connection.
 */
export async function answerFromStream(
  body: ReadableStream<Uint8Array>,
  limit: number | null,
  saying: (text: string) => void,
): Promise<Answer> {
  let text = "";
  let finish: unknown = null;
  let usage: unknown = null;
  let ended = false;
  const calls = new Map<number, { id: string | null; name: string; args: string }>();
  const line = (raw: string) => {
    const at = raw.trim();
    if (!at.startsWith("data:")) return;
    const data = at.slice(5).trim();
    if (data === "[DONE]") {
      ended = true;
      return;
    }
    const chunk = parsed(data) as {
      choices?: { delta?: Delta; finish_reason?: unknown }[];
      usage?: unknown;
      error?: unknown;
    } | null;
    if (!chunk) return;
    if (chunk.error) {
      const why = typeof chunk.error === "string" ? chunk.error : (chunk.error as { message?: unknown }).message;
      throw new StreamBroken(typeof why === "string" && why.trim() ? why.trim().slice(0, 200) : null);
    }
    if (chunk.usage) usage = chunk.usage;
    const choice = chunk.choices?.[0];
    if (choice?.finish_reason) finish = choice.finish_reason;
    const more = choice?.delta?.content;
    if (typeof more === "string" && more) {
      text += more;
    }
    for (const part of choice?.delta?.tool_calls ?? []) {
      // Its place says which call a part is of; one with no place is of the last, unless it has a new id.
      const last = calls.size - 1;
      const index =
        typeof part.index === "number"
          ? part.index
          : typeof part.id === "string" && part.id !== calls.get(last)?.id
            ? calls.size
            : Math.max(last, 0);
      const call = calls.get(index) ?? { id: null, name: "", args: "" };
      if (typeof part.id === "string" && part.id) call.id = part.id;
      if (typeof part.function?.name === "string") call.name ||= part.function.name;
      if (typeof part.function?.arguments === "string") call.args += part.function.arguments;
      calls.set(index, call);
    }
  };

  const reader = body.getReader();
  const decoder = new TextDecoder();
  let rest = "";
  try {
    while (!ended) {
      const { done, value } = await reader.read();
      rest += done ? decoder.decode() : decoder.decode(value, { stream: true });
      const lines = rest.split("\n");
      rest = done ? "" : lines.pop()!;
      const had = text.length;
      lines.forEach(line);
      if (text.length > had) saying(text);
      if (done) break;
      if (ended) await toItsEnd(reader);
    }
  } finally {
    void reader.cancel().catch(() => {});
  }
  if (!ended && !finish) throw new StreamBroken();
  return answer(
    text,
    [...calls.entries()]
      .sort(([a], [b]) => a - b)
      .map(([i, c]) => ({ id: c.id ?? `call-${i}`, name: c.name, input: parsed(c.args || null) })),
    finish,
    usage,
    limit,
  );
}
