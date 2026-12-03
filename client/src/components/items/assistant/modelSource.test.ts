// @vitest-environment jsdom
/**
 * Where the assistant's model comes from: a provider, a model already chosen
 * for it so a key is all a person must bring, and the provider's own list to
 * pick another from.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import type { ModelList } from "@/services/modelCatalog";

const { listModels } = vi.hoisted(() => ({
  listModels: vi.fn<(at: { url: string; key: string; as?: "routstr" }) => Promise<ModelList>>(),
}));
// The provider is asked over the network (services/modelCatalog, tested there).
vi.mock("@/services/modelCatalog", () => ({ listModels }));

import { useModelSource, useProviderModels } from "./modelSource";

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
    // A name that only looks like this computer's is somewhere else.
    expect(connects("http://localhost.example.com/v1")).toBe(false);
    expect(connects("http://127.0.0.1.example.com/v1")).toBe(false);
  });
});

describe("Maple", () => {
  it("is reached through its own proxy on this computer: the address starts there, and is the person's to change", () => {
    const { result } = renderHook(() => useModelSource("me"));
    act(() => result.current.setProvider("maple"));
    expect(result.current.address).toBe("http://127.0.0.1:8080/v1");
    act(() => result.current.setModel("gpt-oss-120b"));
    act(() => result.current.setKey("maple-key"));
    expect(result.current.connection()).toEqual({
      url: "http://127.0.0.1:8080/v1",
      key: "maple-key",
      model: "gpt-oss-120b",
    });

    // The proxy on another port.
    act(() => result.current.setAddress("http://127.0.0.1:9090/v1"));
    act(() => result.current.setKey("maple-key"));
    expect(result.current.connection().url).toBe("http://127.0.0.1:9090/v1");

    // Another provider's address is its own: the last one's isn't carried over.
    act(() => result.current.setProvider("custom"));
    expect(result.current.address).toBe("");
  });
});

describe("Routstr", () => {
  it("is a node the person names: nothing is connected, and nothing asked, until there is one", async () => {
    vi.useFakeTimers();
    listModels.mockResolvedValue({ status: "ready", models: [{ id: "glm-5.3", name: "GLM 5.3" }], key: "unchecked" });
    const source = renderHook(() => useModelSource("me"));
    act(() => source.result.current.setProvider("routstr"));
    // No node is ours to choose for a person: each holds its own balances.
    expect(source.result.current.address).toBe("");
    expect(source.result.current.model).toBe("");

    const { result, rerender } = renderHook(
      ({ address }) => useProviderModels({ provider: "routstr", key: "", address }),
      { initialProps: { address: "" } },
    );
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(listModels).not.toHaveBeenCalled();

    // A node's list is anyone's to read, and read the way a node answers: before a key is typed.
    // Once the address has stopped being typed: each letter of one is some other host's name.
    rerender({ address: "https://node.example.co" });
    await act(() => vi.advanceTimersByTimeAsync(200));
    rerender({ address: "https://node.example.com/v1" });
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(listModels).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(listModels.mock.calls).toEqual([[{ url: "https://node.example.com/v1", key: "", as: "routstr" }]]);
    expect(result.current.models).toEqual([{ id: "glm-5.3", name: "GLM 5.3" }]);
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
