import { describe, expect, it } from "vitest";
import type { ModelRequest } from "@/lib/assistant";
import { chatCompletionsModel } from "./model";

const request: ModelRequest = {
  system: "You help someone add one thing to a list.",
  tools: [
    {
      name: "draft_item",
      description: "Draft one item.",
      inputSchema: { type: "object", properties: { values: { type: "object" } }, required: ["values"] },
    },
  ],
  messages: [
    { role: "user", text: "add octocat" },
    {
      role: "assistant",
      text: null,
      toolCalls: [{ id: "call-1", name: "draft_item", input: { values: { "github-username": "octocat" } } }],
    },
    { role: "tool", callId: "call-1", name: "draft_item", output: { status: "drafted" } },
  ],
};

/** A provider that answers every request the same way, and keeps what it was sent. */
function provider(answer: unknown, status = 200) {
  const sent: { url: string; headers: Record<string, string>; body: Record<string, unknown> }[] = [];
  const fetcher = async (url: string | URL | Request, init?: RequestInit) => {
    sent.push({
      url: String(url),
      headers: init?.headers as Record<string, string>,
      body: JSON.parse(String(init?.body)),
    });
    return new Response(JSON.stringify(answer), { status, headers: { "Content-Type": "application/json" } });
  };
  return Object.assign(fetcher, { sent });
}

const saying = (message: unknown) => ({ choices: [{ message }] });

describe("chatCompletionsModel", () => {
  it("says nothing of tools where there are none to offer: providers refuse an empty list", async () => {
    const fetcher = provider(saying({ role: "assistant", content: "Shorter." }));
    const model = chatCompletionsModel({ url: "https://openrouter.ai/api/v1", key: "sk-test", model: "m" }, fetcher);
    await model({ system: "s", tools: [], messages: [{ role: "user", text: "shorten" }] });
    expect(Object.keys(fetcher.sent[0].body).sort()).toEqual(["messages", "model"]);
  });

  it("shows the model a photo beside the words about it", async () => {
    const fetcher = provider(saying({ role: "assistant", content: "A tram." }));
    const model = chatCompletionsModel({ url: "https://openrouter.ai/api/v1", key: "sk-test", model: "m" }, fetcher);
    const photo = "data:image/jpeg;base64,AAAA";
    await model({ system: "s", tools: [], messages: [{ role: "user", text: "What is it?", photo }] });
    expect((fetcher.sent[0].body.messages as unknown[])[1]).toEqual({
      role: "user",
      content: [
        { type: "text", text: "What is it?" },
        { type: "image_url", image_url: { url: photo } },
      ],
    });
  });

  it("asks the provider as a chat completion, with the conversation and what the model can do", async () => {
    const fetcher = provider(saying({ role: "assistant", content: "Here's octocat." }));
    const model = chatCompletionsModel({ url: "https://openrouter.ai/api/v1/", key: "sk-test", model: "m" }, fetcher);

    expect(await model(request)).toEqual({ text: "Here's octocat.", toolCalls: [] });
    expect(fetcher.sent[0].url).toBe("https://openrouter.ai/api/v1/chat/completions");
    expect(fetcher.sent[0].headers).toEqual({ Authorization: "Bearer sk-test", "Content-Type": "application/json" });
    expect(fetcher.sent[0].body).toEqual({
      model: "m",
      tool_choice: "auto",
      tools: [
        {
          type: "function",
          function: {
            name: "draft_item",
            description: "Draft one item.",
            parameters: { type: "object", properties: { values: { type: "object" } }, required: ["values"] },
          },
        },
      ],
      messages: [
        { role: "system", content: "You help someone add one thing to a list." },
        { role: "user", content: "add octocat" },
        {
          role: "assistant",
          content: null,
          tool_calls: [
            {
              id: "call-1",
              type: "function",
              function: { name: "draft_item", arguments: '{"values":{"github-username":"octocat"}}' },
            },
          ],
        },
        { role: "tool", tool_call_id: "call-1", content: '{"status":"drafted"}' },
      ],
    });
  });

  it("reads back what the model asks to do", async () => {
    const fetcher = provider(
      saying({
        role: "assistant",
        content: null,
        tool_calls: [
          {
            id: "a",
            type: "function",
            function: { name: "draft_item", arguments: '{"values":{"github-username":"octocat"}}' },
          },
          { id: "b", type: "function", function: { name: "draft_item", arguments: "{not json" } },
        ],
      }),
    );
    const model = chatCompletionsModel({ url: "https://openrouter.ai/api/v1", key: "sk-test", model: "m" }, fetcher);

    expect(await model(request)).toEqual({
      text: null,
      toolCalls: [
        { id: "a", name: "draft_item", input: { values: { "github-username": "octocat" } } },
        // Arguments that aren't JSON reach the tool as nothing, and it says what to pass.
        { id: "b", name: "draft_item", input: null },
      ],
    });
  });

  it("calls Anthropic the way it asks a web page to", async () => {
    const fetcher = provider(saying({ role: "assistant", content: "Hi." }));
    const model = chatCompletionsModel(
      { url: "https://api.anthropic.com/v1", key: "sk-ant-test", model: "m" },
      fetcher,
    );
    await model(request);

    expect(fetcher.sent[0].headers).toMatchObject({
      Authorization: "Bearer sk-ant-test",
      "x-api-key": "sk-ant-test",
      "anthropic-version": "2023-06-01",
      "anthropic-dangerous-direct-browser-access": "true",
    });
    expect(fetcher.sent[0].body.max_tokens).toBe(4096);
  });

  it("never sends a key anywhere but over https", async () => {
    const fetcher = provider(saying({ role: "assistant", content: "Hi." }));
    const model = chatCompletionsModel({ url: "http://example.com/v1", key: "sk-test", model: "m" }, fetcher);

    await expect(model(request)).rejects.toThrow("Your AI provider's address must start with https://.");
    expect(fetcher.sent).toHaveLength(0);
  });

  it("reaches a model run on this computer as it is: a key sent there leaves by no wire", async () => {
    const fetcher = provider(saying({ role: "assistant", content: "Hi." }));
    const model = chatCompletionsModel({ url: "http://127.0.0.1:8080/v1", key: "sk-test", model: "m" }, fetcher);

    expect(await model(request)).toEqual({ text: "Hi.", toolCalls: [] });
    expect(fetcher.sent[0].url).toBe("http://127.0.0.1:8080/v1/chat/completions");
  });

  it("sends no key at all to a runner on this computer that needs none", async () => {
    const fetcher = provider(saying({ role: "assistant", content: "Hi." }));
    const model = chatCompletionsModel({ url: "http://localhost:11434/v1", key: "", model: "m" }, fetcher);

    expect(await model(request)).toEqual({ text: "Hi.", toolCalls: [] });
    expect(fetcher.sent[0].headers).not.toHaveProperty("Authorization");
  });

  it("says so when the provider refuses the key", async () => {
    const fetcher = provider({ error: { message: "invalid x-api-key" } }, 401);
    const model = chatCompletionsModel({ url: "https://openrouter.ai/api/v1", key: "sk-bad", model: "m" }, fetcher);
    await expect(model(request)).rejects.toThrow("Your AI provider refused that key.");
  });

  it("says a balance has run out as that, not as a key refused, in the provider's words where it has some", async () => {
    // A provider paid from a balance held against the key answers 402, and may say what is short.
    // A Routstr node says it under `detail` (docs.routstr.com/api/errors, read 2026-12-02).
    const short = provider(
      {
        detail: {
          error: { message: "Insufficient balance: 1200 msats required, 300 available", code: "insufficient_balance" },
        },
      },
      402,
    );
    const at = { url: "https://node.example.com/v1", key: "sk-test", model: "m" };
    await expect(chatCompletionsModel(at, short)(request)).rejects.toThrow(
      "The balance on your key won't cover this: Insufficient balance: 1200 msats required, 300 available",
    );
    await expect(chatCompletionsModel(at, provider(null, 402))(request)).rejects.toThrow(
      "The balance on your key won't cover this. Add to it with your AI provider, or pick a model that costs less.",
    );

    // A limit reached is answered 403 by some, with the reason: the key is good, so it isn't called refused.
    const spent = provider(
      { status: 403, message: "Usage limit reached", error: { message: "Usage limit reached" } },
      403,
    );
    await expect(chatCompletionsModel(at, spent)(request)).rejects.toThrow(
      "Your AI provider turned this down (403): Usage limit reached",
    );
    // The reason is passed on wherever the provider puts it: as `detail` in a line, or as `message` alone.
    await expect(
      chatCompletionsModel(at, provider({ detail: "Model not allowed for this key" }, 403))(request),
    ).rejects.toThrow("Your AI provider turned this down (403): Model not allowed for this key");
    await expect(chatCompletionsModel(at, provider({ message: "Plan limit reached" }, 403))(request)).rejects.toThrow(
      "Your AI provider turned this down (403): Plan limit reached",
    );
    await expect(chatCompletionsModel(at, provider({ detail: "Insufficient balance" }, 402))(request)).rejects.toThrow(
      "The balance on your key won't cover this: Insufficient balance",
    );
    // With no reason given, a 403 is still most likely the key.
    await expect(chatCompletionsModel(at, provider(null, 403))(request)).rejects.toThrow(
      "Your AI provider refused that key.",
    );
  });

  it("passes on what the provider says is wrong, for what the person can put right: a model it doesn't have", async () => {
    const fetcher = provider({ error: { message: "The model `gpt-9` does not exist.", type: "invalid_request" } }, 404);
    const model = chatCompletionsModel(
      { url: "https://openrouter.ai/api/v1", key: "sk-test", model: "gpt-9" },
      fetcher,
    );
    await expect(model(request)).rejects.toThrow(
      "Your AI provider answered with an error (404): The model `gpt-9` does not exist.",
    );

    // Nothing of the key, however the provider words its answer.
    const leaky = provider({ error: { message: "Bad request for key sk-test: " + "x".repeat(400) } }, 400);
    const said = await chatCompletionsModel(
      { url: "https://openrouter.ai/api/v1", key: "sk-test", model: "m" },
      leaky,
    )(request).catch((e: Error) => e.message);
    expect(said).not.toContain("sk-test");
    expect(String(said).length).toBeLessThan(260);

    // And with nothing said, the number alone.
    const silent = provider(null, 500);
    await expect(
      chatCompletionsModel({ url: "https://openrouter.ai/api/v1", key: "sk-test", model: "m" }, silent)(request),
    ).rejects.toThrow("Your AI provider answered with an error (500).");
  });

  it("says a model that can't use tools is that, and what to do, with the provider's words kept", async () => {
    const at = { url: "https://openrouter.ai/api/v1", key: "sk-test", model: "m" };
    // Adding to a list is done by tool calls, and not every model or provider takes them. Two ways
    // it is said: by a router with no host for the model that does, and by a runner on this computer.
    const noHost = provider({ error: { message: "No endpoints found that support tool use.", code: 404 } }, 404);
    await expect(chatCompletionsModel(at, noHost)(request)).rejects.toThrow(
      "This model can't use tools, and adding to a list needs them. Pick another model, or use another key. Your AI provider said: No endpoints found that support tool use.",
    );
    const local = { url: "http://localhost:11434/v1", key: "", model: "small" };
    const noTools = provider({ error: { message: "registry.example/library/small does not support tools" } }, 400);
    await expect(chatCompletionsModel(local, noTools)(request)).rejects.toThrow(
      "This model can't use tools, and adding to a list needs them.",
    );
    // An error that only mentions a tool is not that: it is passed on as it was.
    const other = provider({ error: { message: "Invalid schema for function 'draft_item'" } }, 400);
    await expect(chatCompletionsModel(at, other)(request)).rejects.toThrow(
      "Your AI provider answered with an error (400): Invalid schema for function 'draft_item'",
    );
  });

  it("passes on a refusal that isn't the model's, though it names tools and something unsupported", async () => {
    const at = { url: "https://openrouter.ai/api/v1", key: "sk-test", model: "m" };
    // The model takes tools; it is one keyword of a tool's description the provider won't have.
    const schema = provider(
      { error: { message: "'format' keyword is not supported in tools[0].function.parameters" } },
      400,
    );
    await expect(chatCompletionsModel(at, schema)(request)).rejects.toThrow(
      "Your AI provider answered with an error (400): 'format' keyword is not supported in tools[0].function.parameters",
    );
    // The model takes tools; the plan doesn't. Another model wouldn't help, so it isn't offered.
    const plan = provider({ error: { message: "Function calling is not supported on the free plan." } }, 403);
    await expect(chatCompletionsModel(at, plan)(request)).rejects.toThrow(
      "Your AI provider turned this down (403): Function calling is not supported on the free plan.",
    );
  });

  it("knows a model that can't use tools by each way providers say it", async () => {
    const at = { url: "https://openrouter.ai/api/v1", key: "sk-test", model: "m" };
    for (const [said, status] of [
      ["`tool_choice` is not supported with this model", 400],
      ["tools is not supported in this model", 400],
      ["This model doesn't support tool use.", 422],
      ["m does not support function calling", 400],
    ] as const) {
      await expect(
        chatCompletionsModel(at, provider({ error: { message: said } }, status))(request),
        said,
      ).rejects.toThrow("This model can't use tools, and adding to a list needs them.");
    }
  });

  it("says so when the provider can't be reached", async () => {
    const down = async () => {
      throw new TypeError("Failed to fetch");
    };
    const model = chatCompletionsModel({ url: "https://openrouter.ai/api/v1", key: "sk-test", model: "m" }, down);
    await expect(model(request)).rejects.toThrow("Couldn't reach your AI provider from this page.");
  });
});
