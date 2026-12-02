/**
 * Where the assistant's model comes from: a provider, a model already chosen
 * for it so a key is all a person must bring, and the provider's own list to
 * pick another from.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import type { ModelList } from "@/services/modelCatalog";

const { listModels } = vi.hoisted(() => ({
  listModels: vi.fn<(at: { url: string; key: string }) => Promise<ModelList>>(),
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
