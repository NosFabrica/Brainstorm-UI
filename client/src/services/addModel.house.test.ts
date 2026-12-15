// @vitest-environment jsdom
// Brainstorm AI's address is the server this build names, read from the page (test/setup.ts).
import { describe, expect, it } from "vitest";
import type { ModelRequest } from "@/lib/addAgent";
import { chatCompletionsModel } from "./addModel";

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
