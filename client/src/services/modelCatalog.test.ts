/**
 * The models a provider offers, asked of the provider itself so the list is
 * never ours to keep up, and whether it takes the person's key: both known
 * before the first thing is said to a model.
 */
import { describe, expect, it } from "vitest";
import { listModels } from "./modelCatalog";

/** A provider that answers each path its own way, and keeps what it was sent. */
function provider(routes: Record<string, { status?: number; body?: unknown }>) {
  const sent: { url: string; headers: Record<string, string> }[] = [];
  const fetcher = async (url: string | URL | Request, init?: RequestInit) => {
    sent.push({ url: String(url), headers: (init?.headers ?? {}) as Record<string, string> });
    const route = routes[new URL(String(url)).pathname];
    if (!route) return new Response("", { status: 404 });
    return new Response(JSON.stringify(route.body ?? {}), {
      status: route.status ?? 200,
      headers: { "Content-Type": "application/json" },
    });
  };
  return Object.assign(fetcher, { sent });
}

describe("listModels, OpenRouter", () => {
  const OPENROUTER = "https://openrouter.ai/api/v1";
  // As openrouter.ai/api/v1/models answered on 2026-12-02, trimmed to what is read.
  const models = {
    data: [
      {
        id: "anthropic/claude-opus-5.5",
        name: "Anthropic: Claude Opus 5.5",
        supported_parameters: ["tools", "max_tokens"],
      },
      { id: "some/embedder", name: "Some: Embedder", supported_parameters: ["max_tokens"] },
      { id: "z-ai/glm-5.4", name: "Z.ai: GLM 5.4", supported_parameters: ["tools"] },
    ],
  };

  it("lists the models that can do what the assistant asks of one, with no key and none sent", async () => {
    const fetcher = provider({ "/api/v1/models": { body: models } });
    expect(await listModels({ url: OPENROUTER, key: "" }, fetcher)).toEqual({
      status: "ready",
      // The assistant drafts by calling a tool: a model that can't isn't offered.
      models: [
        { id: "anthropic/claude-opus-5.5", name: "Anthropic: Claude Opus 5.5" },
        { id: "z-ai/glm-5.4", name: "Z.ai: GLM 5.4" },
      ],
      key: "unchecked",
    });
    expect(fetcher.sent).toEqual([{ url: `${OPENROUTER}/models`, headers: {} }]);
  });

  it("asks whether the key is taken, where one was given: its list is anyone's to read", async () => {
    const good = provider({ "/api/v1/models": { body: models }, "/api/v1/key": { body: { data: { label: "k" } } } });
    expect(await listModels({ url: OPENROUTER, key: "sk-test" }, good)).toMatchObject({
      status: "ready",
      key: "accepted",
    });
    expect(good.sent.find((s) => s.url.endsWith("/key"))?.headers).toEqual({ Authorization: "Bearer sk-test" });
    // The list is asked for without the key.
    expect(good.sent.find((s) => s.url.endsWith("/models"))?.headers).toEqual({});

    const bad = provider({ "/api/v1/models": { body: models }, "/api/v1/key": { status: 401 } });
    expect(await listModels({ url: OPENROUTER, key: "sk-bad" }, bad)).toEqual({ status: "refused" });
  });
});

describe("listModels, Anthropic", () => {
  const ANTHROPIC = "https://api.anthropic.com/v1";
  // The shape of GET /v1/models (platform.claude.com/docs), trimmed to what is read.
  const models = {
    data: [
      { type: "model", id: "claude-opus-5-5", display_name: "Claude Opus 5.5" },
      { type: "model", id: "claude-haiku-5-5", display_name: "Claude Haiku 5.5" },
    ],
    has_more: false,
  };

  it("lists the models the key can use, asked the way Anthropic asks a web page to", async () => {
    const fetcher = provider({ "/v1/models": { body: models } });
    expect(await listModels({ url: ANTHROPIC, key: " sk-test " }, fetcher)).toEqual({
      status: "ready",
      models: [
        { id: "claude-opus-5-5", name: "Claude Opus 5.5" },
        { id: "claude-haiku-5-5", name: "Claude Haiku 5.5" },
      ],
      // It listed them for this key: the key is taken.
      key: "accepted",
    });
    expect(fetcher.sent).toEqual([
      {
        url: `${ANTHROPIC}/models?limit=100`,
        headers: {
          "x-api-key": "sk-test",
          "anthropic-version": "2023-06-01",
          "anthropic-dangerous-direct-browser-access": "true",
        },
      },
    ]);
  });

  it("asks nothing without a key, and says so when the key is refused", async () => {
    const fetcher = provider({ "/v1/models": { status: 401 } });
    expect(await listModels({ url: ANTHROPIC, key: "  " }, fetcher)).toEqual({ status: "needs-key" });
    expect(fetcher.sent).toEqual([]);
    expect(await listModels({ url: ANTHROPIC, key: "sk-bad" }, fetcher)).toEqual({ status: "refused" });
  });
});

describe("listModels, OpenAI and any provider that answers as it does", () => {
  const OPENAI = "https://api.openai.com/v1";
  // The shape of GET /v1/models: every model the key can reach, whatever it is for.
  const models = {
    object: "list",
    data: [
      { id: "text-embedding-9-large", object: "model", created: 1700000000 },
      { id: "chat-model-older", object: "model", created: 1750000000 },
      { id: "whisper-9", object: "model", created: 1760000000 },
      { id: "chat-model-newer", object: "model", created: 1790000000 },
      { id: "gpt-image-9", object: "model", created: 1791000000 },
      { id: "tts-9-hd", object: "model", created: 1792000000 },
    ],
  };

  it("lists the models to talk to, newest first, and none that are for sound, pictures or embeddings", async () => {
    const fetcher = provider({ "/v1/models": { body: models } });
    expect(await listModels({ url: OPENAI, key: "sk-test" }, fetcher)).toEqual({
      status: "ready",
      models: [
        { id: "chat-model-newer", name: "chat-model-newer" },
        { id: "chat-model-older", name: "chat-model-older" },
      ],
      key: "accepted",
    });
    expect(fetcher.sent).toEqual([{ url: `${OPENAI}/models`, headers: { Authorization: "Bearer sk-test" } }]);
  });

  it("doesn't call a key refused that only may not read the list: it may talk to a model all the same", async () => {
    // A key made to do some things and not others is answered 403 where one that's wrong is answered 401.
    const fetcher = provider({ "/v1/models": { status: 403 } });
    expect(await listModels({ url: OPENAI, key: "sk-narrow" }, fetcher)).toEqual({ status: "unreachable" });
  });

  it("says the provider couldn't be asked, which is not it having no models, and never asks over plain http", async () => {
    const down = async () => {
      throw new TypeError("Failed to fetch");
    };
    expect(await listModels({ url: OPENAI, key: "sk-test" }, down)).toEqual({ status: "unreachable" });
    const erring = provider({ "/v1/models": { status: 500 } });
    expect(await listModels({ url: OPENAI, key: "sk-test" }, erring)).toEqual({ status: "unreachable" });

    const plain = provider({ "/v1/models": { body: models } });
    expect(await listModels({ url: "http://api.openai.com/v1", key: "sk-test" }, plain)).toEqual({
      status: "unreachable",
    });
    expect(plain.sent).toEqual([]);
  });
});
