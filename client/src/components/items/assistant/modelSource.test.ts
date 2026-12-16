// @vitest-environment jsdom
/**
 * Where the assistant's model comes from: a provider, a model already chosen
 * for it so a key is all a person must bring, and the provider's own list to
 * pick another from.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import type { AgentKey } from "@/lib/agentKeys";
import type { ModelList } from "@/services/modelCatalog";

const { listModels } = vi.hoisted(() => ({
  listModels: vi.fn<(at: { url: string; key: string; as?: "routstr"; keyless?: boolean }) => Promise<ModelList>>(),
}));
// The provider is asked over the network (services/modelCatalog, tested there).
vi.mock("@/services/modelCatalog", () => ({ listModels }));

import { AGENT_PRESETS } from "@/lib/agentKeys";
import { PROVIDERS, providerOf, useModelSource, useProviderModels, useSavedKeyModels } from "./modelSource";

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  listModels.mockReset();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("useModelSource", () => {
  it("starts on a model for the provider, so a key is all that's asked for", () => {
    const { result } = renderHook(() => useModelSource("me"));
    expect(result.current.provider).toBe("openrouter");
    expect(result.current.model).toBe("anthropic/claude-opus-5.5");
    expect(result.current.connected).toBe(false);

    act(() => result.current.setKey("sk-test"));
    expect(result.current.connected).toBe(true);
    expect(result.current.connection()).toEqual({
      url: "https://openrouter.ai/api/v1",
      key: "sk-test",
      model: "anthropic/claude-opus-5.5",
    });
  });

  it("takes the next provider's own model when the provider changes: one provider's name for a model isn't another's", () => {
    const { result } = renderHook(() => useModelSource("me"));
    act(() => result.current.setProvider("anthropic"));
    expect(result.current.model).toBe("claude-opus-5-5");
    // A provider with no model chosen for it starts with none: one is picked from its list.
    act(() => result.current.setProvider("openai"));
    expect(result.current.model).toBe("");
  });

  it("starts on the model last used here, over the one chosen for the provider", () => {
    localStorage.setItem(
      "brainstorm_add_by_asking_model",
      JSON.stringify({ provider: "anthropic", model: "claude-haiku-5-5" }),
    );
    const { result } = renderHook(() => useModelSource("me"));
    expect(result.current.provider).toBe("anthropic");
    expect(result.current.model).toBe("claude-haiku-5-5");
  });
});

/** The person's AI model keys as hooks/useAgentKeys hands them over, read and decrypted. */
const savedKeys = (...keys: AgentKey[]) => ({ status: "ready" as const, keys, reveal: vi.fn() });

describe("a saved AI model key", () => {
  it("is what the chat uses when nothing is pasted: a key saved once is not asked for again", () => {
    const saved = savedKeys({ key: "saved-key-0001", url: "https://openrouter.ai/api/v1" });
    const { result } = renderHook(() => useModelSource("me", saved));
    expect(result.current.using).toEqual({
      from: "saved",
      key: { key: "saved-key-0001", url: "https://openrouter.ai/api/v1" },
    });
    expect(result.current.connected).toBe(true);
    expect(result.current.connection()).toEqual({
      url: "https://openrouter.ai/api/v1",
      key: "saved-key-0001",
      model: "anthropic/claude-opus-5.5",
    });
  });

  it("keeps the model picked for it in this browser, for that account and that provider", () => {
    const saved = savedKeys({ key: "saved-key-0001", url: "https://api.mistral.ai/v1" });
    const first = renderHook(() => useModelSource("me", saved));
    // No model of ours is chosen for this provider: one is picked, as for a key that's typed.
    expect(first.result.current.model).toBe("");
    expect(first.result.current.connected).toBe(false);

    act(() => first.result.current.setModel("mistral-large-latest"));
    expect(first.result.current.connected).toBe(true);
    expect(first.result.current.connection().model).toBe("mistral-large-latest");
    first.unmount();

    expect(renderHook(() => useModelSource("me", saved)).result.current.model).toBe("mistral-large-latest");
    // Another account's choice is its own, and so is another provider's.
    expect(renderHook(() => useModelSource("someone-else", saved)).result.current.model).toBe("");
    const elsewhere = savedKeys({ key: "saved-key-0001", url: "https://api.groq.com/openai/v1" });
    expect(renderHook(() => useModelSource("me", elsewhere)).result.current.model).toBe("");
  });

  it("passes on that the saved keys are found and waiting on the signer, apart from still looked for", () => {
    const looking = { status: "loading" as const, reveal: vi.fn() };
    expect(renderHook(() => useModelSource("me", looking)).result.current.saved.opening).toBe(false);
    const waiting = { status: "loading" as const, opening: true, reveal: vi.fn() };
    expect(renderHook(() => useModelSource("me", waiting)).result.current.saved.opening).toBe(true);
  });

  it("keeps none of a short saved key: four characters would be a good part of it", () => {
    const cheap = { key: "saved-key-cheap-0001", url: "https://api.groq.com/openai/v1" };
    const short = { key: "pin-4821", url: "https://llm.example.com/v1" };
    const first = renderHook(() => useModelSource("me", savedKeys(cheap, short)));
    act(() => first.result.current.pickSaved(short));
    first.unmount();

    expect(JSON.stringify({ ...localStorage })).not.toContain("4821");
    // Remembered by where it's for alone, which is enough to find it again.
    const again = renderHook(() => useModelSource("me", savedKeys(cheap, short)));
    expect(again.result.current.using).toEqual({ from: "saved", key: short });
  });

  it("starts on the first of several, as other apps do, and goes on with another once the person picks it", () => {
    const cheap = { key: "saved-key-cheap-0001", url: "https://api.groq.com/openai/v1" };
    const strong = { key: "saved-key-strong-0002", url: "https://openrouter.ai/api/v1" };
    const first = renderHook(() => useModelSource("me", savedKeys(cheap, strong)));
    expect(first.result.current.using).toEqual({ from: "saved", key: cheap });

    act(() => first.result.current.pickSaved(strong));
    expect(first.result.current.using).toEqual({ from: "saved", key: strong });
    expect(first.result.current.connection().key).toBe("saved-key-strong-0002");
    first.unmount();

    // Remembered in this browser by where it's for and how it ends: the key itself is kept nowhere.
    const again = renderHook(() => useModelSource("me", savedKeys(cheap, strong)));
    expect(again.result.current.using).toEqual({ from: "saved", key: strong });
    const kept = Array.from({ length: localStorage.length }, (_, i) => localStorage.getItem(localStorage.key(i)!));
    expect(kept.join()).not.toContain("saved-key-strong");
    // Taken off the list since, in Settings or another app: the first again.
    expect(renderHook(() => useModelSource("me", savedKeys(cheap))).result.current.using).toEqual({
      from: "saved",
      key: cheap,
    });
  });
});

describe("two saved keys that look alike", () => {
  it("are each the one picked: told apart by the key itself while both are in hand", () => {
    // Two at one provider that end the same, as two made the same day may. What this browser keeps
    // of a pick (where it's for and its last four) can't tell them apart; the pick just made can.
    const first = { key: "saved-key-first-a1b2", url: "https://openrouter.ai/api/v1" };
    const second = { key: "saved-key-second-a1b2", url: "https://openrouter.ai/api/v1" };
    const { result } = renderHook(() => useModelSource("me", savedKeys(first, second)));
    expect(result.current.using).toEqual({ from: "saved", key: first });

    act(() => result.current.pickSaved(second));
    expect(result.current.using).toEqual({ from: "saved", key: second });
    expect(result.current.connection().key).toBe("saved-key-second-a1b2");
  });
});

describe("a saved key beside one typed for this session", () => {
  it("gives way to the typed one while that box is filled, and answers again once it's empty", () => {
    const saved = savedKeys({ key: "saved-key-0001", url: "https://openrouter.ai/api/v1" });
    const { result } = renderHook(() => useModelSource("me", saved));
    act(() => result.current.setProvider("anthropic"));
    act(() => result.current.setKey("typed-for-now"));
    expect(result.current.using).toEqual({ from: "typed" });
    expect(result.current.connection()).toEqual({
      url: "https://api.anthropic.com/v1",
      key: "typed-for-now",
      model: "claude-opus-5-5",
    });

    act(() => result.current.setKey(""));
    expect(result.current.using.from).toBe("saved");
    expect(result.current.connection()).toEqual({
      url: "https://openrouter.ai/api/v1",
      key: "saved-key-0001",
      model: "anthropic/claude-opus-5.5",
    });
  });

  it("keeps a model named for a session's key apart from the saved key's, before that key is typed", () => {
    const saved = savedKeys({ key: "saved-key-0001", url: "https://openrouter.ai/api/v1" });
    const { result } = renderHook(() => useModelSource("me", saved));
    act(() => result.current.setOwn(true));
    act(() => result.current.setProvider("openai"));
    act(() => result.current.setModel("gpt-5"));
    // The card for the session's key shows what was named on it.
    expect(result.current.modelOnCard).toBe("gpt-5");
    // The saved key answers until the other is whole, and with its own model still.
    expect(result.current.using.from).toBe("saved");
    expect(result.current.model).toBe("anthropic/claude-opus-5.5");
    expect(result.current.connection().model).toBe("anthropic/claude-opus-5.5");

    act(() => result.current.setKey("typed-for-now"));
    expect(result.current.connection()).toEqual({
      url: "https://api.openai.com/v1",
      key: "typed-for-now",
      model: "gpt-5",
    });
    // Let go, the saved key answers again as it did.
    act(() => result.current.setOwn(false));
    expect(result.current.modelOnCard).toBe("anthropic/claude-opus-5.5");
    expect(result.current.connection().model).toBe("anthropic/claude-opus-5.5");
  });

  it("says where the saved keys stand, and unlocks them only when the person asks", () => {
    const reveal = vi.fn();
    const { result } = renderHook(() => useModelSource("me", { status: "locked", reveal }));
    expect(result.current.saved.status).toBe("locked");
    expect(result.current.saved.keys).toEqual([]);
    expect(result.current.using).toEqual({ from: "typed" });
    expect(reveal).not.toHaveBeenCalled();

    act(() => result.current.saved.unlock());
    expect(reveal).toHaveBeenCalledTimes(1);
  });
});

describe("useSavedKeyModels", () => {
  it("reads a saved key's models where the key is for, at once: nothing is being typed", async () => {
    vi.useFakeTimers();
    listModels.mockResolvedValue({
      status: "ready",
      models: [{ id: "mistral-large-latest", name: "Mistral Large" }],
      key: "accepted",
    });
    const { result } = renderHook(() =>
      useSavedKeyModels({ key: "saved-key-0001", url: "https://api.mistral.ai/v1/" }),
    );
    expect(result.current.status).toBe("loading");
    await act(() => vi.advanceTimersByTimeAsync(0));

    expect(listModels.mock.calls).toEqual([[{ url: "https://api.mistral.ai/v1", key: "saved-key-0001" }]]);
    expect(result.current).toEqual({
      status: "ready",
      models: [{ id: "mistral-large-latest", name: "Mistral Large" }],
      key: "accepted",
    });
  });

  it("asks a Routstr node as a node answers", async () => {
    vi.useFakeTimers();
    listModels.mockResolvedValue({ status: "ready", models: [], key: "unchecked" });
    renderHook(() => useSavedKeyModels({ key: "saved-key-0001", url: "https://api.routstr.com/v1" }));
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(listModels.mock.calls).toEqual([
      [{ url: "https://api.routstr.com/v1", key: "saved-key-0001", as: "routstr" }],
    ]);
  });

  it("asks nothing while there is no saved key in use", async () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useSavedKeyModels(null));
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(listModels).not.toHaveBeenCalled();
    expect(result.current).toEqual({ status: "needs-key", models: [], key: "unchecked" });
  });
});

describe("a route of the person's own", () => {
  it("is reached at the address they give: nothing is connected until there is one", () => {
    const { result } = renderHook(() => useModelSource("me"));
    act(() => result.current.setProvider("custom"));
    act(() => result.current.setModel("local-model"));
    act(() => result.current.setKey("sk-test"));
    // A model and a key, and nowhere to send them.
    expect(result.current.connected).toBe(false);

    act(() => result.current.setAddress("https://models.example.com/v1"));
    act(() => result.current.setKey("sk-test"));
    expect(result.current.connected).toBe(true);
    expect(result.current.connection()).toEqual({
      url: "https://models.example.com/v1",
      key: "sk-test",
      model: "local-model",
    });
  });

  it("asks for the key again when the address changes: a key typed for one place is never sent to another", () => {
    const { result } = renderHook(() => useModelSource("me"));
    act(() => result.current.setProvider("custom"));
    act(() => result.current.setAddress("https://models.example.com/v1"));
    act(() => result.current.setKey("sk-for-example"));

    act(() => result.current.setAddress("https://elsewhere.example.org/v1"));
    expect(result.current.key).toBe("");
    expect(result.current.connected).toBe(false);
    expect(JSON.stringify({ ...sessionStorage })).not.toContain("sk-for-example");
  });

  it("asks for the key again for another path at the same host, and not for a space typed after the address", () => {
    const { result } = renderHook(() => useModelSource("me"));
    act(() => result.current.setProvider("custom"));
    act(() => result.current.setAddress("https://models.example.com/v1"));
    act(() => result.current.setKey("sk-for-example"));

    // The same place, as far as anything is sent: the key stays.
    act(() => result.current.setAddress("https://models.example.com/v1 "));
    expect(result.current.key).toBe("sk-for-example");
    // One host may serve many people's routes, each at its own path.
    act(() => result.current.setAddress("https://models.example.com/someone-else/v1"));
    expect(result.current.key).toBe("");
  });

  it("takes no address that carries a ? or a #: what follows one is not part of where a model is", () => {
    const { result } = renderHook(() => useModelSource("me"));
    act(() => result.current.setProvider("custom"));
    act(() => result.current.setModel("local-model"));
    for (const address of ["https://models.example.com/v1?api_key=sk-secret", "https://models.example.com/v1#top"]) {
      act(() => result.current.setAddress(address));
      act(() => result.current.setKey("sk-test"));
      expect(result.current.addressProblem, address).toBe("extra");
      expect(result.current.connected, address).toBe(false);
    }
  });

  it("keeps a key through a reload, in a development build, only for the provider and address it was typed for", () => {
    const first = renderHook(() => useModelSource("me"));
    act(() => first.result.current.setProvider("custom"));
    act(() => first.result.current.setAddress("https://models.example.com/v1"));
    act(() => first.result.current.setModel("local-model"));
    act(() => first.result.current.setKey("sk-for-example"));
    act(() => void first.result.current.connection());
    first.unmount();
    // Reloaded as it was: the tab still has the key.
    const same = renderHook(() => useModelSource("me"));
    expect(same.result.current.key).toBe("sk-for-example");
    expect(same.result.current.connected).toBe(true);

    // Another address typed, and its key, and a reload before anything was said there: what is
    // remembered is the first address, and the key in the tab is not that one's.
    act(() => same.result.current.setAddress("https://elsewhere.example.org/v1"));
    act(() => same.result.current.setKey("sk-for-elsewhere"));
    same.unmount();
    const { result } = renderHook(() => useModelSource("me"));
    expect(result.current.address).toBe("https://models.example.com/v1");
    expect(result.current.key).toBe("");
    expect(result.current.connected).toBe(false);
  });

  it("starts on the address last used here, and still asks for the key", () => {
    const first = renderHook(() => useModelSource("me"));
    act(() => first.result.current.setProvider("custom"));
    act(() => first.result.current.setAddress("https://models.example.com/v1"));
    act(() => first.result.current.setModel("local-model"));
    act(() => first.result.current.setKey("sk-test"));
    act(() => void first.result.current.connection());
    first.unmount();
    // As any build but a development one has it: nothing kept the key.
    sessionStorage.clear();

    const { result } = renderHook(() => useModelSource("me"));
    expect(result.current.provider).toBe("custom");
    expect(result.current.address).toBe("https://models.example.com/v1");
    expect(result.current.model).toBe("local-model");
    expect(result.current.key).toBe("");
    expect(JSON.stringify({ ...localStorage })).not.toContain("sk-test");
  });

  it("takes only an address a key is safe to send to, and says what is wrong with one that isn't", () => {
    const { result } = renderHook(() => useModelSource("me"));
    act(() => result.current.setProvider("custom"));
    act(() => result.current.setModel("local-model"));
    const at = (address: string) => {
      act(() => result.current.setAddress(address));
      act(() => result.current.setKey("sk-test"));
      return { connected: result.current.connected, wrong: result.current.addressProblem };
    };
    // Nothing typed yet is nothing wrong yet.
    expect(at("")).toEqual({ connected: false, wrong: null });
    // In cleartext, a key is given to everyone on the way.
    expect(at("http://models.example.com/v1")).toEqual({ connected: false, wrong: "insecure" });
    // A name and password in an address are kept wherever the address is.
    expect(at("https://someone:secret@models.example.com/v1")).toEqual({ connected: false, wrong: "credentials" });
    expect(at("not an address")).toEqual({ connected: false, wrong: "unreadable" });
    expect(at("https://models.example.com/v1")).toEqual({ connected: true, wrong: null });
  });

  it("takes an address on this computer as it is: a key sent there leaves by no wire", () => {
    const { result } = renderHook(() => useModelSource("me"));
    act(() => result.current.setProvider("custom"));
    act(() => result.current.setModel("local-model"));
    const connects = (address: string) => {
      act(() => result.current.setAddress(address));
      act(() => result.current.setKey("sk-test"));
      return result.current.connected;
    };
    expect(connects("http://127.0.0.1:8080/v1")).toBe(true);
    expect(connects("http://localhost:11434/v1")).toBe(true);
    expect(connects("http://[::1]:8080/v1")).toBe(true);
    // A name under .localhost is this computer too: a proxy given a name of its own there.
    expect(connects("http://llm.localhost:8080/v1")).toBe(true);
    // A name that only looks like this computer's is somewhere else.
    expect(connects("http://localhost.example.com/v1")).toBe(false);
    expect(connects("http://127.0.0.1.example.com/v1")).toBe(false);
  });
});

describe("an address kept from when a provider took one of the person's choosing", () => {
  const keep = (kept: object) => localStorage.setItem("brainstorm_add_by_asking_model", JSON.stringify(kept));

  it("stays the person's own route: their key is never sent to our address in place of theirs", () => {
    // Routstr and Maple were once reached at an address the person gave. Each now has one of its own.
    keep({ provider: "routstr", model: "some-model", address: "https://my-node.example/v1" });
    const { result } = renderHook(() => useModelSource("me"));
    expect(result.current.provider).toBe("custom");
    expect(result.current.address).toBe("https://my-node.example/v1");
    expect(result.current.model).toBe("some-model");
    act(() => result.current.setKey("sk-test"));
    expect(result.current.connection().url).toBe("https://my-node.example/v1");
  });

  it("is the provider still where the address kept is the provider's own", () => {
    keep({ provider: "routstr", model: "some-model", address: "https://api.routstr.com/v1/" });
    const { result } = renderHook(() => useModelSource("me"));
    expect(result.current.provider).toBe("routstr");
    expect(result.current.address).toBe("");
  });
});

describe("the providers offered for a session's key", () => {
  it("are the ones the AI model settings offer, in their order: one list, kept in one place", () => {
    expect(PROVIDERS.map((p) => p.id)).toEqual(AGENT_PRESETS.map((p) => p.id));
    expect(PROVIDERS.map((p) => p.name)).toEqual(AGENT_PRESETS.map((p) => p.name));
  });
});

describe("Maple", () => {
  it("is reached through its own proxy on this computer, at the proxy's usual address", () => {
    const { result } = renderHook(() => useModelSource("me"));
    act(() => result.current.setProvider("maple"));
    act(() => result.current.setModel("gpt-oss-120b"));
    act(() => result.current.setKey("maple-key"));
    expect(result.current.connection()).toEqual({
      url: "http://127.0.0.1:8080/v1",
      key: "maple-key",
      model: "gpt-oss-120b",
    });
    // The proxy at another address is a route of the person's own.
    expect(providerOf("maple").note).toContain("choose Custom");
  });
});

describe("Routstr", () => {
  it("is the node the AI model settings name, its list read as a node answers, before a key is typed", async () => {
    vi.useFakeTimers();
    listModels.mockResolvedValue({ status: "ready", models: [{ id: "glm-5.3", name: "GLM 5.3" }], key: "unchecked" });
    const source = renderHook(() => useModelSource("me"));
    act(() => source.result.current.setProvider("routstr"));
    // A node names its models as it likes: none is chosen for a person.
    expect(source.result.current.model).toBe("");

    const { result } = renderHook(() => useProviderModels({ provider: "routstr", key: "" }));
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(listModels.mock.calls).toEqual([[{ url: "https://api.routstr.com/v1", key: "", as: "routstr" }]]);
    expect(result.current.models).toEqual([{ id: "glm-5.3", name: "GLM 5.3" }]);
    // Another node is a route of the person's own.
    expect(providerOf("routstr").note).toContain("choose Custom");
  });
});

describe("a model run on this computer", () => {
  it("needs no key: with a model named it is connected, and no key is sent", () => {
    const { result } = renderHook(() => useModelSource("me"));
    act(() => result.current.setProvider("ollama"));
    expect(providerOf("ollama").keyless).toBe(true);
    expect(result.current.connected).toBe(false);
    act(() => result.current.setModel("qwen4"));
    expect(result.current.connected).toBe(true);
    expect(result.current.connection()).toEqual({ url: "http://localhost:11434/v1", key: "", model: "qwen4" });
  });

  it("is used over a saved key once it is asked for, having no key to be filled", () => {
    const saved = savedKeys({ key: "saved-key-0001", url: "https://openrouter.ai/api/v1" });
    const { result } = renderHook(() => useModelSource("me", saved));
    act(() => result.current.setProvider("ollama"));
    // Picked, and not yet asked for: the saved key goes on answering.
    expect(result.current.using.from).toBe("saved");

    act(() => result.current.setOwn(true));
    expect(result.current.using).toEqual({ from: "typed" });
    act(() => result.current.setModel("qwen4"));
    expect(result.current.connection()).toEqual({ url: "http://localhost:11434/v1", key: "", model: "qwen4" });
    act(() => result.current.setOwn(false));
    expect(result.current.using.from).toBe("saved");
  });

  it("has its models read with no key", async () => {
    vi.useFakeTimers();
    listModels.mockResolvedValue({ status: "ready", models: [{ id: "qwen4", name: "qwen4" }], key: "unchecked" });
    const { result } = renderHook(() => useProviderModels({ provider: "ollama", key: "" }));
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(listModels.mock.calls).toEqual([[{ url: "http://localhost:11434/v1", key: "", keyless: true }]]);
    expect(result.current.models).toEqual([{ id: "qwen4", name: "qwen4" }]);
  });
});

describe("useProviderModels", () => {
  const listed = (ids: string[], key: "accepted" | "unchecked" = "accepted"): ModelList => ({
    status: "ready",
    models: ids.map((id) => ({ id, name: id })),
    key,
  });

  it("asks the provider for its models once a key has stopped being typed, not at each letter", async () => {
    vi.useFakeTimers();
    listModels.mockResolvedValue(listed(["claude-opus-5-5", "claude-haiku-5-5"]));
    const { result, rerender } = renderHook(({ key }) => useProviderModels({ provider: "anthropic", key }), {
      initialProps: { key: "" },
    });
    // No key yet, and this provider lists nothing without one: nothing is asked.
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(listModels).not.toHaveBeenCalled();
    expect(result.current).toEqual({ status: "needs-key", models: [], key: "unchecked" });

    rerender({ key: "sk-t" });
    await act(() => vi.advanceTimersByTimeAsync(200));
    rerender({ key: "sk-test" });
    expect(result.current.status).toBe("loading");
    await act(() => vi.advanceTimersByTimeAsync(1000));

    expect(listModels.mock.calls).toEqual([[{ url: "https://api.anthropic.com/v1", key: "sk-test" }]]);
    expect(result.current).toEqual({
      status: "ready",
      models: [
        { id: "claude-opus-5-5", name: "claude-opus-5-5" },
        { id: "claude-haiku-5-5", name: "claude-haiku-5-5" },
      ],
      key: "accepted",
    });
  });

  it("reads a list that's anyone's to read at once, with no key, and says when a key is refused", async () => {
    vi.useFakeTimers();
    listModels.mockResolvedValue(listed(["anthropic/claude-opus-5.5"], "unchecked"));
    const { result, rerender } = renderHook(({ key }) => useProviderModels({ provider: "openrouter", key }), {
      initialProps: { key: "" },
    });
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(listModels.mock.calls).toEqual([[{ url: "https://openrouter.ai/api/v1", key: "" }]]);
    expect(result.current.models.map((m) => m.id)).toEqual(["anthropic/claude-opus-5.5"]);

    // A refused key: the models already listed stay to pick from.
    listModels.mockResolvedValue({ status: "refused" });
    rerender({ key: "sk-bad" });
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(result.current.status).toBe("refused");
    expect(result.current.models.map((m) => m.id)).toEqual(["anthropic/claude-opus-5.5"]);
  });

  it("asks a route of the person's own at the address they gave, and nothing while there's nowhere safe to ask", async () => {
    vi.useFakeTimers();
    listModels.mockResolvedValue(listed(["local-model"]));
    const { result, rerender } = renderHook(
      ({ address }) => useProviderModels({ provider: "custom", key: "sk-test", address }),
      { initialProps: { address: "" } },
    );
    await act(() => vi.advanceTimersByTimeAsync(1000));
    rerender({ address: "http://models.example.com/v1" });
    await act(() => vi.advanceTimersByTimeAsync(1000));
    // The key has gone nowhere.
    expect(listModels).not.toHaveBeenCalled();
    expect(result.current).toEqual({ status: "needs-address", models: [], key: "unchecked" });

    rerender({ address: "https://models.example.com/v1" });
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(listModels.mock.calls).toEqual([[{ url: "https://models.example.com/v1", key: "sk-test" }]]);
    expect(result.current.models.map((m) => m.id)).toEqual(["local-model"]);

    // Another address is another place: the last one's models aren't offered for it.
    listModels.mockResolvedValue({ status: "unreachable" });
    rerender({ address: "https://elsewhere.example.org/v1" });
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(result.current).toEqual({ status: "unreachable", models: [], key: "unchecked" });
  });

  it("offers one provider's answer for no other, though the address and key are the same", async () => {
    vi.useFakeTimers();
    listModels.mockResolvedValueOnce(listed(["local-model"]));
    const at = { key: "sk-test", address: "https://node.example.com/v1" };
    const { result, rerender } = renderHook(
      ({ provider }: { provider: "custom" | "routstr" }) => useProviderModels({ provider, ...at }),
      { initialProps: { provider: "custom" } },
    );
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(result.current.models.map((m) => m.id)).toEqual(["local-model"]);

    // The node hasn't answered as a node yet: what the other provider was told isn't said of this one.
    listModels.mockImplementation(() => new Promise(() => {}));
    rerender({ provider: "routstr" });
    expect(result.current).toEqual({ status: "loading", models: [], key: "unchecked" });
  });

  it("lets an answer that came for an earlier key go", async () => {
    vi.useFakeTimers();
    let first: (list: ModelList) => void = () => {};
    listModels
      .mockImplementationOnce(() => new Promise((resolve) => (first = resolve)))
      .mockResolvedValue(listed(["claude-haiku-5-5"]));
    const { result, rerender } = renderHook(({ key }) => useProviderModels({ provider: "anthropic", key }), {
      initialProps: { key: "sk-one" },
    });
    await act(() => vi.advanceTimersByTimeAsync(1000));
    rerender({ key: "sk-two" });
    await act(() => vi.advanceTimersByTimeAsync(1000));
    await act(async () => first({ status: "refused" }));
    expect(result.current.status).toBe("ready");
    expect(result.current.models.map((m) => m.id)).toEqual(["claude-haiku-5-5"]);
  });
});

describe("Brainstorm AI", () => {
  const HOUSE = { status: "ready" as const, model: "brainstorm-observer" };
  const nothingSaved = savedKeys();

  it("thinks for a person with no key of their own: connected, with no key, at the server's reader route", () => {
    const { result } = renderHook(() => useModelSource("me", nothingSaved, HOUSE));
    expect(result.current.using).toEqual({ from: "house", model: "brainstorm-observer" });
    expect(result.current.connected).toBe(true);
    expect(result.current.model).toBe("brainstorm-observer");
    expect(result.current.house).toBe("ready");
    expect(result.current.connection()).toEqual({
      url: "http://test.invalid/user/ai/v1",
      key: "",
      model: "brainstorm-observer",
    });
  });

  it("waits for the saved keys before it answers: a saved key may be on its way", () => {
    const loading = { status: "loading" as const, keys: [], reveal: vi.fn() };
    const { result } = renderHook(() => useModelSource("me", loading, HOUSE));
    expect(result.current.using.from).toBe("typed");
    expect(result.current.connected).toBe(false);
  });

  it("gives way to a saved key", () => {
    const saved = savedKeys({ key: "saved-key-0001", url: "https://openrouter.ai/api/v1" });
    const { result } = renderHook(() => useModelSource("me", saved, HOUSE));
    expect(result.current.using.from).toBe("saved");
  });

  it("gives way to a key for this session once one is asked for, and comes back when it is let go", () => {
    const { result } = renderHook(() => useModelSource("me", nothingSaved, HOUSE));
    act(() => result.current.setOwn(true));
    expect(result.current.using.from).toBe("typed");
    expect(result.current.connected).toBe(false);
    act(() => result.current.setKey("sk-test"));
    expect(result.current.connection()).toMatchObject({ url: "https://openrouter.ai/api/v1", key: "sk-test" });

    act(() => result.current.setOwn(false));
    expect(result.current.using).toEqual({ from: "house", model: "brainstorm-observer" });
  });

  it("gives way to a model chosen on this computer, which takes no key", () => {
    localStorage.setItem("brainstorm_add_by_asking_model", JSON.stringify({ provider: "ollama", model: "llama3" }));
    const { result } = renderHook(() => useModelSource("me", nothingSaved, HOUSE));
    expect(result.current.using.from).toBe("typed");
    expect(result.current.model).toBe("llama3");
    expect(result.current.connected).toBe(true);
  });

  it("waits for a saved key that is locked, or whose signer didn't answer, until asked for by name", () => {
    for (const status of ["locked", "failed"] as const) {
      // Asking for it by name is remembered: each status starts from no choice.
      localStorage.clear();
      const saved = { status, error: "x", reveal: vi.fn() } as never;
      const { result } = renderHook(() => useModelSource("me", saved, HOUSE));
      expect(result.current.using.from).toBe("typed");
      expect(result.current.connected).toBe(false);
      act(() => result.current.pickHouse());
      expect(result.current.using).toEqual({ from: "house", model: "brainstorm-observer" });
    }
  });

  it("answers for a person whose saved keys this account can't read", () => {
    const saved = { status: "unreadable" as const, reveal: vi.fn() };
    const { result } = renderHook(() => useModelSource("me", saved, HOUSE));
    expect(result.current.using.from).toBe("house");
  });

  it("forgets a model on this computer once Brainstorm AI is asked for, so the next visit is Brainstorm AI's", () => {
    localStorage.setItem("brainstorm_add_by_asking_model", JSON.stringify({ provider: "ollama", model: "llama3" }));
    const first = renderHook(() => useModelSource("me", nothingSaved, HOUSE));
    expect(first.result.current.using.from).toBe("typed");
    act(() => first.result.current.pickHouse());
    expect(first.result.current.using.from).toBe("house");
    first.unmount();
    const next = renderHook(() => useModelSource("me", nothingSaved, HOUSE));
    expect(next.result.current.using.from).toBe("house");
  });

  describe("named as the person's model, over their saved keys (ADR 0014)", () => {
    const OR = "https://openrouter.ai/api/v1";
    const saved = savedKeys({ key: "saved-key-0001", url: OR }, { key: "saved-key-0002", url: OR });

    it("answers over a saved key once asked for, in every visit on this device, until let go", () => {
      const first = renderHook(() => useModelSource("me", saved, HOUSE));
      expect(first.result.current.using.from).toBe("saved");
      expect(first.result.current.houseNamed).toBe(false);
      act(() => first.result.current.pickHouse());
      expect(first.result.current.using).toEqual({ from: "house", model: "brainstorm-observer" });
      expect(first.result.current.houseNamed).toBe(true);
      expect(first.result.current.connection()).toMatchObject({ url: "http://test.invalid/user/ai/v1", key: "" });
      first.unmount();

      const next = renderHook(() => useModelSource("me", saved, HOUSE));
      expect(next.result.current.using.from).toBe("house");
      // Another account on this device named nothing.
      const other = renderHook(() => useModelSource("you", saved, HOUSE));
      expect(other.result.current.using.from).toBe("saved");

      act(() => next.result.current.backToSaved());
      expect(next.result.current.using).toMatchObject({ from: "saved", key: { key: "saved-key-0001" } });
      expect(next.result.current.houseNamed).toBe(false);
    });

    it("is let go when one of the saved keys is picked", () => {
      const { result } = renderHook(() => useModelSource("me", saved, HOUSE));
      act(() => result.current.pickHouse());
      act(() => result.current.pickSaved({ key: "saved-key-0002", url: OR }));
      expect(result.current.using).toMatchObject({ from: "saved", key: { key: "saved-key-0002" } });
      expect(result.current.houseNamed).toBe(false);
    });

    it("gives way to a key typed for this session while it is typed", () => {
      const { result } = renderHook(() => useModelSource("me", saved, HOUSE));
      act(() => result.current.pickHouse());
      act(() => result.current.setKey("sk-or-v1-typed"));
      expect(result.current.using.from).toBe("typed");
      act(() => result.current.setOwn(false));
      expect(result.current.using.from).toBe("house");
    });

    it("leaves the saved key answering where Brainstorm AI isn't offered", () => {
      const named = renderHook(() => useModelSource("me", saved, HOUSE));
      act(() => named.result.current.pickHouse());
      named.unmount();
      for (const house of [{ status: "off" as const }, { status: "checking" as const }]) {
        const { result } = renderHook(() => useModelSource("me", saved, house));
        expect(result.current.using.from).toBe("saved");
      }
    });
  });

  it("is not used where it isn't offered, or while that is being asked", () => {
    for (const house of [{ status: "off" as const }, { status: "checking" as const }]) {
      const { result } = renderHook(() => useModelSource("me", nothingSaved, house));
      expect(result.current.using.from).toBe("typed");
      expect(result.current.connected).toBe(false);
    }
  });
});
