// @vitest-environment jsdom
// Brainstorm AI's address is the server this build names, read from the page (test/setup.ts).
import { describe, expect, it } from "vitest";
import type { ModelRequest } from "@/lib/assistant";
import { chatCompletionsModel, houseModel, joined, toLastWhole } from "./model";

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
      usage: { completion_tokens: 32_000 },
    });
  const noWait = () => Promise.resolve();

  it("waits for a busy one as long as it says, and tells whoever shows the wait", async () => {
    const waited: number[] = [];
    const told: (number | null)[] = [];
    const fetcher = answers(busy("30"), busy("30"), busy("30"), busy("30"), busy("10", "ai-reader-rate"), says("Hi."));
    const model = houseModel(at, fetcher, async (ms) => void waited.push(ms));
    expect((await model(request, { waiting: (s) => told.push(s) })).text).toBe("Hi.");
    expect(waited).toEqual([2000, 4000, 8000, 30_000, 10_000]);
    expect(told).toEqual([4, null, 8, null, 30, null, 10, null]);
  });

  it("asks the first model where the server has stopped taking the one listed before, and keeps to it", async () => {
    const gone = () => Response.json({ detail: "model must be one of: brainstorm-observer" }, { status: 422 });
    const chat = { url: HOUSE, model: "brainstorm-chat-agent", instead: "brainstorm-observer" };
    const asked = (f: { sent: unknown[] }) => (f.sent as { model: string }[]).map((b) => b.model);
    const fetcher = answers(gone, says("Hi."), says("Again."));
    const model = houseModel(chat, fetcher, noWait);
    expect((await model(request)).text).toBe("Hi.");
    expect((await model(request)).text).toBe("Again.");
    expect(asked(fetcher)).toEqual(["brainstorm-chat-agent", "brainstorm-observer", "brainstorm-observer"]);

    // Another 422 is about the call, not the model: said, and not asked again.
    const other = answers(() => Response.json({ detail: "messages must be a non-empty list" }, { status: 422 }));
    await expect(houseModel(chat, other, noWait)(request)).rejects.toThrow("messages must be");
    expect(other.sent).toHaveLength(1);
    // Refused as well, it is said once, not asked for ever.
    const both = answers(gone, gone);
    await expect(houseModel(chat, both, noWait)(request)).rejects.toThrow("model must be one of");
    expect(both.sent).toHaveLength(2);
  });

  it("says it's busy after two waits, and never waits out a used-up plan", async () => {
    const still = answers(...Array.from({ length: 6 }, () => busy()));
    await expect(houseModel(at, still, noWait)(request)).rejects.toThrow("Brainstorm AI is busy.");
    expect(still.sent).toHaveLength(6);
    const spent = answers(busy("30", "ai-token-quota"));
    await expect(houseModel(at, spent, noWait)(request)).rejects.toThrow("You've used the Brainstorm AI");
    expect(spent.sent).toHaveLength(1);
  });

  it.each(["ai-reader-busy", "ai-gateway-busy"])(
    "asks again in a moment, unsaid, where a call still runs (%s)",
    async (why) => {
      const waited: number[] = [];
      const told: (number | null)[] = [];
      const fetcher = answers(busy("30", why), says("Hi."));
      const model = houseModel(at, fetcher, async (ms) => void waited.push(ms));
      expect((await model(request, { waiting: (s) => told.push(s) })).text).toBe("Hi.");
      expect(waited).toEqual([2000]);
      expect(told).toEqual([]);
    },
  );

  it("goes on with an answer in words that was cut off, from its last whole sentence", async () => {
    const fetcher = answers(says("Once upon a time. There wa", "length"), says("There was a relay."));
    expect((await houseModel(at, fetcher, noWait)(request)).text).toBe("Once upon a time. There was a relay.");
    const [, second] = fetcher.sent;
    expect(second.messages.at(-2)).toMatchObject({ role: "assistant", content: "Once upon a time. " });
    expect(second.messages.at(-1)).toMatchObject({
      role: "user",
      content: expect.stringContaining("Once upon a time."),
    });
  });

  it("lets go of what was left unfinished: a line, a sentence, or a word where those are far back", () => {
    expect(toLastWhole("a = 1\nif x:\n    retu")).toBe("a = 1\nif x:\n");
    expect(toLastWhole("It's lit. The light")).toBe("It's lit. ");
    expect(toLastWhole("灯塔。光")).toBe("灯塔。");
    expect(toLastWhole("the light")).toBe("the ");
    const far = `Done. ${"word ".repeat(200)}`;
    expect(toLastWhole(`${far}hal`)).toBe(far);
    // A text with nothing to go by is gone on with as it stands.
    expect(toLastWhole("字".repeat(60))).toBe("字".repeat(60));
  });

  it("joins what goes on: over words it repeats, keeping a line's indent", () => {
    expect(joined("black waves crash against ", "crash against the rocks.")).toBe(
      "black waves crash against the rocks.",
    );
    expect(joined("than the pivot. ", " The sub-arrays")).toBe("than the pivot. The sub-arrays");
    expect(joined("if x:\n", "    return")).toBe("if x:\n    return");
    expect(joined("字字", "字")).toBe("字字字");
    expect(joined("", "gm")).toBe("gm");
  });

  it("says so at the end of one still cut off after that", async () => {
    const fetcher = answers(says("a", "length"), says("b", "length"), says("c", "length"));
    const { text } = await houseModel(at, fetcher, noWait)(request);
    expect(text).toMatch(/^abc\n\n\(This ran past/);
  });

  it("never runs half of a tool call that was cut off: another provider's is asked for again with more room", async () => {
    const own = answers(cutCall);
    await expect(houseModel(at, own, noWait)(request)).rejects.toThrow("too long to write");
    // All the room there is, from the first.
    expect(own.sent.map((b) => b.max_tokens)).toEqual([32_000]);
    const claude = { url: "https://api.anthropic.com/v1", key: "k", model: "m" };
    const fetcher = answers(cutCall, says("Drafted."));
    expect(await chatCompletionsModel(claude, fetcher)(request)).toEqual({ text: "Drafted.", toolCalls: [] });
    expect(fetcher.sent.map((b) => b.max_tokens)).toEqual([4096, 32_000]);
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
    const fetcher = answers(busy("30", "ai-reader-rate"), says("Hi."));
    const asked = houseModel(at, fetcher)(request, { signal: stop.signal, waiting: () => stop.abort() });
    await expect(asked).rejects.toThrow();
    expect(fetcher.sent).toHaveLength(1);
  });
});
