// @vitest-environment jsdom
/**
 * Where the assistant's model comes from: Brainstorm AI, or a key the person saved in their AI
 * model settings and a model for it, picked from the provider's own list. No key is typed here.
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

import { FEATURES } from "@/config/featureFlags";
import { useModelSource, useSavedKeyModels } from "./modelSource";

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  listModels.mockReset();
});
afterEach(() => {
  vi.useRealTimers();
});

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
    // No model of ours is chosen for this provider: one is picked from its list.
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

describe("saved keys that can't be used yet", () => {
  it("says where the saved keys stand, and unlocks them only when the person asks", () => {
    const reveal = vi.fn();
    const { result } = renderHook(() => useModelSource("me", { status: "locked", reveal }));
    expect(result.current.saved.status).toBe("locked");
    expect(result.current.saved.keys).toEqual([]);
    expect(result.current.using).toEqual({ from: "none" });
    expect(result.current.connected).toBe(false);
    expect(() => result.current.connection()).toThrow();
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

  it("reads the models of a runner saved with no key, asking with none", async () => {
    vi.useFakeTimers();
    listModels.mockResolvedValue({ status: "ready", models: [{ id: "qwen4", name: "qwen4" }], key: "unchecked" });
    const { result } = renderHook(() => useSavedKeyModels({ key: "", url: "http://localhost:11434/v1" }));
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(listModels.mock.calls).toEqual([[{ url: "http://localhost:11434/v1", key: "", keyless: true }]]);
    expect(result.current.models).toEqual([{ id: "qwen4", name: "qwen4" }]);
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

  it("asks the model made for each job, where the server has them; a saved key's one does them all", () => {
    const house = { ...HOUSE, agent: "brainstorm-chat-agent", quick: "brainstorm-chat" };
    const { result } = renderHook(() => useModelSource("me", nothingSaved, house));
    expect(result.current.model).toBe("brainstorm-chat-agent");
    expect(result.current.connection().model).toBe("brainstorm-chat-agent");
    expect(result.current.connection("words").model).toBe("brainstorm-chat");
    expect(result.current.connection("words").instead).toBe("brainstorm-observer");
    expect(result.current.connection("photo")).not.toHaveProperty("instead");
    expect(result.current.connection("photo").model).toBe("brainstorm-observer");

    const saved = savedKeys({ key: "saved-key-0001", url: "https://openrouter.ai/api/v1" });
    const own = renderHook(() => useModelSource("me", saved, house)).result.current;
    expect(own.connection("words")).toEqual(own.connection());
  });

  it("thinks longer where the server has a model for it, for the chat alone and the account that asked", () => {
    const house = { ...HOUSE, agent: "brainstorm-chat-agent", quick: "brainstorm-chat", reasoning: "brainstorm-deep" };
    const at = (owner: string, now: Parameters<typeof useModelSource>[2] = house) => ({ owner, now });
    const { result, rerender } = renderHook(({ owner, now }) => useModelSource(owner, nothingSaved, now), {
      initialProps: at("me"),
    });
    expect(result.current.thinking?.on).toBe(false);
    act(() => result.current.thinking!.set(true));
    expect(result.current.model).toBe("brainstorm-deep");
    expect(result.current.connection()).toMatchObject({ model: "brainstorm-deep", instead: "brainstorm-observer" });
    expect(result.current.connection("words").model).toBe("brainstorm-chat");
    expect(result.current.connection("photo").model).toBe("brainstorm-observer");
    rerender(at("someone-else"));
    expect(result.current.thinking?.on).toBe(false);
    expect(result.current.connection().model).toBe("brainstorm-chat-agent");
    // A server without it, now: no button, and the chat goes on with the model it has.
    rerender(at("me", { ...HOUSE, agent: "brainstorm-chat-agent" }));
    expect(result.current.thinking).toBeNull();
    expect(result.current.connection().model).toBe("brainstorm-chat-agent");
  });

  it("offers no thinking longer with a saved key, nor where it is switched off", () => {
    const house = { ...HOUSE, reasoning: "brainstorm-deep" };
    const saved = savedKeys({ key: "saved-key-0001", url: "https://openrouter.ai/api/v1" });
    expect(renderHook(() => useModelSource("me", saved, house)).result.current.thinking).toBeNull();
    const flags = FEATURES as { chatReasoning: boolean };
    const was = flags.chatReasoning;
    flags.chatReasoning = false;
    try {
      expect(renderHook(() => useModelSource("me", nothingSaved, house)).result.current.thinking).toBeNull();
    } finally {
      flags.chatReasoning = was;
    }
  });

  it("waits for the saved keys before it answers: a saved key may be on its way", () => {
    const loading = { status: "loading" as const, keys: [], reveal: vi.fn() };
    const { result } = renderHook(() => useModelSource("me", loading, HOUSE));
    expect(result.current.using.from).toBe("none");
    expect(result.current.connected).toBe(false);
  });

  it("gives way to a saved key", () => {
    const saved = savedKeys({ key: "saved-key-0001", url: "https://openrouter.ai/api/v1" });
    const { result } = renderHook(() => useModelSource("me", saved, HOUSE));
    expect(result.current.using.from).toBe("saved");
  });

  it("waits for a saved key that is locked, or whose signer didn't answer, until asked for by name", () => {
    for (const status of ["locked", "failed"] as const) {
      // Asking for it by name is remembered: each status starts from no choice.
      localStorage.clear();
      const saved = { status, error: "x", reveal: vi.fn() } as never;
      const { result } = renderHook(() => useModelSource("me", saved, HOUSE));
      expect(result.current.using.from).toBe("none");
      expect(result.current.connected).toBe(false);
      act(() => result.current.pickHouse());
      expect(result.current.using).toEqual({ from: "house", model: "brainstorm-observer" });
    }
  });

  it("answers over an old choice of a model typed into the chat, which the chat no longer takes", () => {
    localStorage.setItem("brainstorm_add_by_asking_model", JSON.stringify({ provider: "ollama", model: "llama3" }));
    sessionStorage.setItem(
      "brainstorm_add_by_asking_dev_key",
      JSON.stringify({ key: "sk-typed", provider: "openrouter", address: "" }),
    );
    const { result } = renderHook(() => useModelSource("me", nothingSaved, HOUSE));
    expect(result.current.using).toEqual({ from: "house", model: "brainstorm-observer" });
  });

  it("answers for a person whose saved keys this account can't read", () => {
    const saved = { status: "unreadable" as const, reveal: vi.fn() };
    const { result } = renderHook(() => useModelSource("me", saved, HOUSE));
    expect(result.current.using.from).toBe("house");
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
      expect(result.current.using.from).toBe("none");
      expect(result.current.connected).toBe(false);
    }
  });
});
