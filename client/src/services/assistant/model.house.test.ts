// @vitest-environment jsdom
// Brainstorm AI's address is the server this build names, read from the page (test/setup.ts).
import { describe, expect, it } from "vitest";
import type { ModelRequest } from "@/lib/assistant";
import { chatCompletionsModel, houseModel, joined } from "./model";

const HOUSE = "http://test.invalid/user/ai/v1";

const request: ModelRequest = {
  system: "You help someone add one thing to a list.",
  tools: [
    {
      name: "draft_item",
      description: "Draft one item.",
      inputSchema: { type: "object", properties: { values: { type: "object" } }, required: ["values"] },
    },
  ],
  messages: [{ role: "user", text: "add octocat" }],
};

/** The gateway, answering every call the same way, and keeping what it was sent. */
function gateway(status: number, body: unknown, headers: Record<string, string> = {}) {
  const sent: { url: string; init: RequestInit }[] = [];
  const fetcher = async (url: string, init: RequestInit) => {
    sent.push({ url, init });
    return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } });
  };
  return Object.assign(fetcher, { sent });
}

describe("chatCompletionsModel, for Brainstorm AI", () => {
  it("asks the gateway with a limit, no key, and nothing it refuses", async () => {
    const fetcher = gateway(200, { choices: [{ message: { content: "Which octocat?" } }] });
    const reply = await chatCompletionsModel({ url: HOUSE, key: "", model: "brainstorm-observer" }, fetcher)(request);
    expect(reply).toEqual({ text: "Which octocat?", toolCalls: [] });

    expect(fetcher.sent).toHaveLength(1);
    const [{ url, init }] = fetcher.sent;
    expect(url).toBe(`${HOUSE}/chat/completions`);
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBeUndefined();
    const body = JSON.parse(String(init.body));
    // Only what the gateway takes: anything else is a 422 there.
    const allowed = ["model", "messages", "max_tokens", "tools", "tool_choice"];
    expect(Object.keys(body).sort()).toEqual([...allowed].sort());
    expect(body.model).toBe("brainstorm-observer");
    expect(body.max_tokens).toBeGreaterThan(0);
    expect(body.max_tokens).toBeLessThanOrEqual(32_000);
    expect(body.tools[0].function.name).toBe("draft_item");
  });

  it("reads a tool call back as any provider's", async () => {
    const fetcher = gateway(200, {
      choices: [
        {
          message: {
            content: null,
            tool_calls: [{ id: "c1", function: { name: "draft_item", arguments: '{"values":{"a":1}}' } }],
          },
        },
      ],
    });
    const reply = await chatCompletionsModel({ url: `${HOUSE}/`, key: "", model: "m" }, fetcher)(request);
    expect(reply.toolCalls).toEqual([{ id: "c1", name: "draft_item", input: { values: { a: 1 } } }]);
  });

  it("says a used-up plan in a person's words, with when it's back", async () => {
    const fetcher = gateway(429, { detail: "quota" }, { "X-Reason": "ai-token-quota", "Retry-After": "3600" });
    await expect(chatCompletionsModel({ url: HOUSE, key: "", model: "m" }, fetcher)(request)).rejects.toThrow(
      "You've used the Brainstorm AI your plan includes for now. It's back in about 60 minutes",
    );
  });

  it("says what the gateway said for an error of its own that isn't a refusal", async () => {
    const fetcher = gateway(400, { error: { message: "messages: too many" } });
    await expect(chatCompletionsModel({ url: HOUSE, key: "", model: "m" }, fetcher)(request)).rejects.toThrow(
      "Brainstorm AI answered with an error (400): messages: too many",
    );
  });

  it("says a model that takes no tools can't add to a list", async () => {
    const fetcher = gateway(400, { error: { message: "This model does not support tools" } });
    await expect(chatCompletionsModel({ url: HOUSE, key: "", model: "m" }, fetcher)(request)).rejects.toThrow(
      "Brainstorm AI can't use tools here",
    );
  });

  it("says the page couldn't reach it when the network fails, and a session's error in a reader's words", async () => {
    const offline = async () => {
      throw new TypeError("Failed to fetch");
    };
    await expect(chatCompletionsModel({ url: HOUSE, key: "", model: "m" }, offline)(request)).rejects.toThrow(
      "Couldn't reach Brainstorm AI from this page",
    );
    const asleep = async () => {
      throw Object.assign(new Error("Session deferred until the next user-initiated action"), {
        name: "SessionDeferredError",
      });
    };
    await expect(chatCompletionsModel({ url: HOUSE, key: "", model: "m" }, asleep)(request)).rejects.toThrow(
      "Brainstorm AI answers when you're signed in: unlock your account, then try again.",
    );
    const lost = async () => {
      throw new Error("Session expired. Please log in again.");
    };
    await expect(chatCompletionsModel({ url: HOUSE, key: "", model: "m" }, lost)(request)).rejects.toThrow(
      "Sign in again to use Brainstorm AI.",
    );
  });
});

describe("Brainstorm AI, busy, cut off or stopped", () => {
  const at = { url: HOUSE, model: "m" };
  /** The gateway, giving these answers in turn. */
  function answers(...replies: (() => Response)[]) {
    const sent: { messages: { role: string; content: string }[]; max_tokens: number; stream?: boolean }[] = [];
    const fetcher = async (_url: string, init: RequestInit) => {
      sent.push(JSON.parse(String(init.body)));
      return replies[sent.length - 1]();
    };
    return Object.assign(fetcher, { sent });
  }
  const says =
    (content: string, finish_reason = "stop") =>
    () =>
      Response.json({ choices: [{ message: { content }, finish_reason }] });
  const busy =
    (after = "10", reason = "ai-gateway-busy") =>
    () =>
      new Response("{}", { status: 429, headers: { "X-Reason": reason, "Retry-After": after } });
  const cutCall = () =>
    Response.json({
      choices: [
        {
          message: { content: null, tool_calls: [{ id: "a", function: { name: "draft_item", arguments: "{}" } }] },
          finish_reason: "tool_calls",
        },
      ],
      usage: { completion_tokens: 8192 },
    });
  const noWait = () => Promise.resolve();

  it("waits for a busy one as long as it says, and tells whoever shows the wait", async () => {
    const waited: number[] = [];
    const told: (number | null)[] = [];
    const fetcher = answers(busy("10"), busy("30", "ai-reader-busy"), says("Hi."));
    const model = houseModel(at, fetcher, async (ms) => void waited.push(ms));
    expect((await model(request, { waiting: (s) => told.push(s) })).text).toBe("Hi.");
    expect(waited).toEqual([10_000, 30_000]);
    expect(told).toEqual([10, null, 30, null]);
  });

  it("says it's busy after two waits, and never waits out a used-up plan", async () => {
    const still = answers(busy(), busy(), busy());
    await expect(houseModel(at, still, noWait)(request)).rejects.toThrow("Brainstorm AI is busy.");
    expect(still.sent).toHaveLength(3);
    const spent = answers(busy("30", "ai-token-quota"));
    await expect(houseModel(at, spent, noWait)(request)).rejects.toThrow("You've used the Brainstorm AI");
    expect(spent.sent).toHaveLength(1);
  });

  it("goes on with an answer in words that was cut off", async () => {
    const fetcher = answers(says("Once upon", "length"), says(" a time."));
    expect(await houseModel(at, fetcher, noWait)(request)).toEqual({ text: "Once upon a time.", toolCalls: [] });
    const [, second] = fetcher.sent;
    expect(second.messages.at(-2)).toMatchObject({ role: "assistant", content: "Once upon" });
    expect(second.messages.at(-1)).toMatchObject({ role: "user", content: expect.stringContaining('"Once upon"') });
  });

  it("joins what goes on where its repeated words meet, or between words where it repeats none", () => {
    expect(joined("black waves crash against the", "crash against the rocks.")).toBe(
      "black waves crash against the rocks.",
    );
    expect(joined("than the pivot. The", "than the pivot. The sub-arrays")).toBe("than the pivot. The sub-arrays");
    expect(joined("before the pivot. The", "sub-arrays")).toBe("before the pivot. The sub-arrays");
    expect(joined("a line\n", "another")).toBe("a line\nanother");
    expect(joined("", "gm")).toBe("gm");
  });

  it("says so at the end of one still cut off after that", async () => {
    const fetcher = answers(says("a", "length"), says("b", "length"), says("c", "length"));
    const { text } = await houseModel(at, fetcher, noWait)(request);
    expect(text).toMatch(/^a b c\n\n\(This ran past/);
  });

  it("asks again with more room for a tool call that was cut off, and never runs half of one", async () => {
    const fetcher = answers(cutCall, says("Drafted."));
    expect((await houseModel(at, fetcher, noWait)(request)).toolCalls).toEqual([]);
    expect(fetcher.sent.map((b) => b.max_tokens)).toEqual([8192, 32_000]);
    const long = () =>
      Response.json({
        choices: [
          {
            message: { content: null, tool_calls: [{ id: "a", function: { name: "draft_item", arguments: "{}" } }] },
            finish_reason: "tool_calls",
          },
        ],
        usage: { completion_tokens: 32_000 },
      });
    await expect(houseModel(at, answers(cutCall, long), noWait)(request)).rejects.toThrow("too long to write");
  });

  it("streams only for someone who shows it, and says so where the stream breaks", async () => {
    const sse = (body: string) => () => new Response(body, { headers: { "Content-Type": "text/event-stream" } });
    const line = (content: string, finish_reason: string | null = null) =>
      `data: ${JSON.stringify({ choices: [{ delta: { content }, finish_reason }] })}\n\n`;
    const said: string[] = [];
    const fetcher = answers(sse(line("Once", "length")), sse(`${line(" upon", "stop")}data: [DONE]\n\n`));
    const reply = await houseModel(at, fetcher, noWait)(request, { saying: (t) => said.push(t) });
    expect(reply.text).toBe("Once upon");
    expect(said).toEqual(["Once", "Once upon"]);
    expect(fetcher.sent[0]).toMatchObject({ stream: true, stream_options: { include_usage: true } });
    await expect(houseModel(at, answers(sse(line("Once"))), noWait)(request, { saying: () => {} })).rejects.toThrow(
      "stopped before its answer was finished",
    );
  });

  it("stops waiting, and asks no more, once stopped", async () => {
    const stop = new AbortController();
    const fetcher = answers(busy("30"), says("Hi."));
    const asked = houseModel(at, fetcher)(request, { signal: stop.signal, waiting: () => stop.abort() });
    await expect(asked).rejects.toThrow();
    expect(fetcher.sent).toHaveLength(1);
  });
});
