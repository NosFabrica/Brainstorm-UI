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

  it("asks a provider run on this computer as it is: a key sent there leaves by no wire", async () => {
    const fetcher = provider({ "/v1/models": { body: models } });
    const list = await listModels({ url: "http://127.0.0.1:8080/v1", key: "sk-test" }, fetcher);
    expect(list.status).toBe("ready");
    expect(fetcher.sent).toEqual([
      { url: "http://127.0.0.1:8080/v1/models", headers: { Authorization: "Bearer sk-test" } },
    ]);
  });

  it("asks a runner that takes no key with none, and says nothing of a key", async () => {
    const fetcher = provider({ "/v1/models": { body: models } });
    const list = await listModels({ url: "http://localhost:11434/v1", key: "", keyless: true }, fetcher);
    expect(list).toMatchObject({ status: "ready", key: "unchecked" });
    expect(fetcher.sent).toEqual([{ url: "http://localhost:11434/v1/models", headers: {} }]);
    // Without being told it takes none, a provider asked with no key is one that needs it.
    expect(await listModels({ url: "http://localhost:11434/v1", key: "" }, fetcher)).toEqual({ status: "needs-key" });
  });

  it("doesn't say a key was taken at an address that may list its models for anyone", async () => {
    // Only the provider's own address is known to list for a key alone: anywhere else, a list proves nothing of the key.
    const fetcher = provider({ "/v1/models": { body: models } });
    expect(await listModels({ url: "https://models.example.com/v1", key: "anything-at-all" }, fetcher)).toMatchObject({
      status: "ready",
      key: "unchecked",
    });
    const here = provider({ "/v1/models": { body: models } });
    expect(await listModels({ url: "http://127.0.0.1:8080/v1", key: "anything-at-all" }, here)).toMatchObject({
      status: "ready",
      key: "unchecked",
    });
  });

  it("never sends a Cashu token to be asked about, whatever the address is called: it is money", async () => {
    const open = provider({ "/v1/models": { body: models } });
    expect(
      await listModels({ url: "https://node.example.com/v1", key: "cashuBo2FteCJodHRwczovL21pbnQ" }, open),
    ).toEqual({
      status: "ready",
      models: [
        { id: "chat-model-newer", name: "chat-model-newer" },
        { id: "chat-model-older", name: "chat-model-older" },
      ],
      key: "unchecked",
    });
    expect(open.sent).toEqual([{ url: "https://node.example.com/v1/models", headers: {} }]);

    // Where the list is kept for a key, there is none to show: no key was refused, and none was sent.
    const shut = provider({ "/v1/models": { status: 401 } });
    expect(
      await listModels({ url: "https://node.example.com/v1", key: "cashuAeyJ0b2tlbiI6W3sibWludCI6" }, shut),
    ).toEqual({
      status: "ready",
      models: [],
      key: "unchecked",
    });
    expect(shut.sent).toEqual([{ url: "https://node.example.com/v1/models", headers: {} }]);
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

describe("listModels, a Routstr node", () => {
  const NODE = "https://node.example.com/v1";
  // The shape a node answers GET /v1/models in (read from live nodes, 2026-12-02): no "object", and
  // each model with the name people know it by.
  const models = {
    data: [
      { id: "glm-5.3", name: "GLM 5.3", created: 1790000000, enabled: true, sats_pricing: { prompt: 0.004 } },
      { id: "retired-model", name: "Retired", created: 1700000000, enabled: false },
      { id: "nomic-embed-text", name: "Nomic Embed", created: 1750000000, enabled: true },
      { id: "claude-opus-4.8", name: "Claude Opus 4.8", created: 1780000000, enabled: true },
    ],
  };

  it("lists the models a node offers to talk to, with no key and none sent: its list is anyone's to read", async () => {
    const fetcher = provider({ "/v1/models": { body: models } });
    expect(await listModels({ url: NODE, key: "", as: "routstr" }, fetcher)).toEqual({
      status: "ready",
      models: [
        { id: "glm-5.3", name: "GLM 5.3" },
        { id: "claude-opus-4.8", name: "Claude Opus 4.8" },
      ],
      key: "unchecked",
    });
    expect(fetcher.sent).toEqual([{ url: `${NODE}/models`, headers: {} }]);
  });

  it("asks the node whether it holds a balance for the key, and says when it doesn't know the key", async () => {
    const holds = provider({ "/v1/models": { body: models }, "/v1/balance/info": { body: { balance: 21000 } } });
    expect(await listModels({ url: NODE, key: "sk-held", as: "routstr" }, holds)).toMatchObject({
      status: "ready",
      key: "accepted",
    });
    // The key goes to the one route that answers about it, and not with the list.
    expect(holds.sent).toEqual([
      { url: `${NODE}/models`, headers: {} },
      { url: `${NODE}/balance/info`, headers: { Authorization: "Bearer sk-held" } },
    ]);

    // A key from another node is nothing to this one.
    const unknown = provider({ "/v1/models": { body: models }, "/v1/balance/info": { status: 401 } });
    expect(await listModels({ url: NODE, key: "sk-elsewhere", as: "routstr" }, unknown)).toEqual({
      status: "refused",
    });
  });

  it("never sends a Cashu token to be asked about: a node takes all of one the first time it sees it", async () => {
    const fetcher = provider({ "/v1/models": { body: models }, "/v1/balance/info": { body: { balance: 21000 } } });
    const list = await listModels({ url: NODE, key: "cashuAeyJ0b2tlbiI6W119", as: "routstr" }, fetcher);
    expect(list).toMatchObject({ status: "ready", key: "unchecked" });
    expect(fetcher.sent).toEqual([{ url: `${NODE}/models`, headers: {} }]);
  });
});
