import { describe, expect, it, vi } from "vitest";
import { answerFromStream, answerOf } from "./answer";

/** A stream of these lines, broken into pieces that end nowhere in particular. */
function streamed(chunks: unknown[], { done = true, size = 17 } = {}) {
  const text = [...chunks.map((c) => `data: ${JSON.stringify(c)}`), ...(done ? ["data: [DONE]"] : [])].join("\n\n");
  const bytes = new TextEncoder().encode(`${text}\n\n`);
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (let i = 0; i < bytes.length; i += size) controller.enqueue(bytes.slice(i, i + size));
      controller.close();
    },
  });
}
const delta = (d: unknown, finish_reason: string | null = null) => ({ choices: [{ delta: d, finish_reason }] });

describe("an answer read from its stream", () => {
  it("tells its words as they come, and is whole at the end", async () => {
    const saying = vi.fn();
    const stream = streamed([delta({ content: "gm " }), delta({ content: "☕ nostr" }), delta({}, "stop")]);
    expect(await answerFromStream(stream, 100, saying)).toEqual({
      reply: { text: "gm ☕ nostr", toolCalls: [] },
      cut: false,
    });
    expect(saying.mock.calls.map(([t]) => t)).toEqual(["gm ", "gm ☕ nostr"]);
  });

  it("puts tool calls together from their parts, two at once", async () => {
    // As GetSoundAI's server streams them.
    const stream = streamed([
      delta({ content: "", role: "assistant" }),
      delta({ tool_calls: [{ index: 0, id: "a", function: { name: "draft_post", arguments: "" } }] }),
      delta({ tool_calls: [{ index: 0, function: { arguments: '{"text": "' } }] }),
      delta({ tool_calls: [{ index: 1, id: "b", function: { name: "read_feed", arguments: "{}" } }] }),
      delta({ tool_calls: [{ index: 0, function: { arguments: 'gm"}' } }] }),
      delta({}, "tool_calls"),
      { choices: [], usage: { completion_tokens: 27 } },
    ]);
    expect(await answerFromStream(stream, 100, () => {})).toEqual({
      reply: {
        text: null,
        toolCalls: [
          { id: "a", name: "draft_post", input: { text: "gm" } },
          { id: "b", name: "read_feed", input: {} },
        ],
      },
      cut: false,
    });
  });

  it("is no answer where the connection ended it, or the server says it failed", async () => {
    await expect(answerFromStream(streamed([delta({ content: "gm" })], { done: false }), 9, () => {})).rejects.toThrow(
      "stopped before it was finished",
    );
    await expect(answerFromStream(streamed([{ error: { message: "overloaded" } }]), 9, () => {})).rejects.toThrow(
      "overloaded",
    );
  });
});

describe("an answer cut off", () => {
  const call = { tool_calls: [{ id: "a", function: { name: "draft_post", arguments: "{}" } }], content: null };

  it("is told by its finish reason, or by a tool call that came to all the tokens it was allowed", () => {
    expect(answerOf({ choices: [{ message: { content: "The" }, finish_reason: "length" }] }, null).cut).toBe(true);
    // As GetSoundAI's server answers a call cut short: nothing else says so.
    const short = { choices: [{ message: call, finish_reason: "tool_calls" }], usage: { completion_tokens: 60 } };
    expect(answerOf(short, 60).cut).toBe(true);
    expect(answerOf(short, 61).cut).toBe(false);
    expect(answerOf(short, null).cut).toBe(false);
  });
});

describe("the end of a stream, and the telling of it", () => {
  const piece = (text: string) => `data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\n`;
  const streamOf = (parts: string[], closes: boolean, cancel: () => void) =>
    new ReadableStream<Uint8Array>(
      {
        async pull(c) {
          await new Promise((r) => setTimeout(r, 2));
          const next = parts.shift();
          if (next !== undefined) c.enqueue(new TextEncoder().encode(next));
          else if (closes) c.close();
          else await new Promise(() => {});
        },
        cancel,
      },
      { highWaterMark: 0 },
    );

  it("reads on after [DONE] until the gateway closes it, so the next call doesn't find this one running", async () => {
    let dropped = false;
    const read = await answerFromStream(
      streamOf([piece("gm"), "data: [DONE]\n\n"], true, () => (dropped = true)),
      10,
      () => {},
    );
    expect(read.reply.text).toBe("gm");
    expect(dropped).toBe(false);
  });

  it("doesn't wait long for one that never closes", async () => {
    let dropped = false;
    const read = await answerFromStream(
      streamOf([piece("gm"), "data: [DONE]\n\n"], false, () => (dropped = true)),
      10,
      () => {},
    );
    expect(read.reply.text).toBe("gm");
    expect(dropped).toBe(true);
  });

  it("tells the words so far once for all that arrive together", async () => {
    const told: string[] = [];
    await answerFromStream(new Response(piece("a ") + piece("b") + "data: [DONE]\n").body!, 10, (t) => told.push(t));
    expect(told).toEqual(["a b"]);
  });
});
