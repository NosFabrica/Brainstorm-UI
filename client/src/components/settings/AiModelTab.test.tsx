/**
 * Settings › Assistants › AI model: what a reader sees of their saved keys (never the
 * key itself), that a key tests itself as it is typed, and that Save is offered only
 * for something the provider didn't reject.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import type { AgentKeysState } from "@/hooks/useAgentKeys";

const state = vi.fn<() => AgentKeysState>();
const reveal = vi.fn();
const updateAgentKeys = vi.fn();
const testAgentKey = vi.fn();
const startOpenRouterConnect = vi.fn();

vi.mock("@/hooks/useAgentKeys", () => ({ useAgentKeys: () => ({ ...state(), reveal }) }));
// The Assistant's keys have their own tests (AssistantKeys.test.tsx).
vi.mock("@/hooks/useAssistantAgentKeys", () => ({
  useAssistantAgentKeys: () => ({ status: "unavailable", reveal: vi.fn(), reload: vi.fn(), wrote: vi.fn() }),
}));
vi.mock("@/services/agentKeys", () => ({
  updateAgentKeys: (...args: unknown[]) => updateAgentKeys(...args),
  testAgentKey: (...args: unknown[]) => testAgentKey(...args),
}));
vi.mock("@/services/openRouterOAuth", () => ({
  startOpenRouterConnect: () => startOpenRouterConnect(),
}));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
// Whether Brainstorm AI is offered (hooks/useHouseModel, tested with lib/houseModel): not, unless a test says.
const house = vi.hoisted(() => ({ current: { status: "off" } as { status: string; model?: string } }));
vi.mock("@/hooks/useHouseModel", () => ({ useHouseModel: () => house.current }));
vi.mock("@/hooks/useActiveAccountDisplay", () => ({ useActiveAccountDisplay: () => ({ pubkey: "ab".repeat(32) }) }));
const ME = "ab".repeat(32);
vi.mock("@/accounts/signing", () => ({ activeAccount: () => ({ pubkey: ME }) }));

import { clearHandoff, handOff, peekHandoff } from "@/lib/openRouterOAuth";
import { AiModelTab } from "./AiModelTab";
import info from "@/lib/__fixtures__/routstr/info.json";

const SECRET = "sk-or-v1-0123456789abcdef";
const OPENROUTER = "https://openrouter.ai/api/v1";

beforeEach(() => {
  vi.clearAllMocks();
  house.current = { status: "off" };
  updateAgentKeys.mockResolvedValue({ success: true });
  testAgentKey.mockResolvedValue({ status: "ok", models: 3 });
  clearHandoff();
});

afterEach(() => {
  vi.useRealTimers();
});

function pick(id: string) {
  fireEvent.click(screen.getByTestId("ai-model-other-providers"));
  fireEvent.click(screen.getByTestId(`ai-model-tile-${id}`));
}

describe("AiModelTab", () => {
  it("lists saved keys masked, the first one starred and named in the hero", () => {
    state.mockReturnValue({
      status: "ready",
      keys: [
        { key: SECRET, url: OPENROUTER },
        { key: "", url: "http://localhost:11434/v1" },
      ],
    });
    render(<AiModelTab />);

    const rows = screen.getAllByTestId("ai-model-key-row");
    expect(rows).toHaveLength(2);
    expect(within(rows[0]).getByText("OpenRouter")).toBeTruthy();
    expect(within(rows[0]).getByTestId("ai-model-preferred")).toBeTruthy();
    expect(within(rows[1]).queryByTestId("ai-model-preferred")).toBeNull();
    expect(within(rows[1]).getByTestId("ai-model-make-preferred")).toBeTruthy();
    expect(screen.getByTestId("ai-model-status").textContent).toContain("Using OpenRouter");
    // A key-less local runner says where it runs instead of a blank second line.
    expect(within(rows[1]).getByText("Local · no key")).toBeTruthy();
    expect(document.body.textContent).not.toContain(SECRET);
    expect(document.body.textContent).toContain("sk-or-…cdef");
  });

  it("makes a key preferred from its star", async () => {
    state.mockReturnValue({
      status: "ready",
      keys: [
        { key: SECRET, url: OPENROUTER },
        { key: "sk-ant-0123456789", url: "https://api.anthropic.com/v1" },
      ],
    });
    render(<AiModelTab />);

    fireEvent.click(within(screen.getAllByTestId("ai-model-key-row")[1]).getByTestId("ai-model-make-preferred"));
    await vi.waitFor(() => expect(updateAgentKeys).toHaveBeenCalledTimes(1));
    const change = updateAgentKeys.mock.calls[0][0] as (keys: unknown[]) => { url: string }[];
    expect(
      change([
        { key: SECRET, url: OPENROUTER },
        { key: "sk-ant-0123456789", url: "https://api.anthropic.com/v1" },
      ])[0].url,
    ).toBe("https://api.anthropic.com/v1");
  });

  it("starts empty with a Connect OpenRouter call to action", async () => {
    state.mockReturnValue({ status: "none" });
    startOpenRouterConnect.mockResolvedValue(true);
    render(<AiModelTab />);

    expect(screen.getByTestId("ai-model-status").textContent).toContain("Not connected");
    expect(screen.queryByTestId("ai-model-add")).toBeNull();
    fireEvent.click(screen.getByTestId("ai-model-openrouter-connect"));
    await vi.waitFor(() => expect(startOpenRouterConnect).toHaveBeenCalledTimes(1));
  });

  it("asks before decrypting a locked account's keys", () => {
    state.mockReturnValue({ status: "locked" });
    render(<AiModelTab />);

    fireEvent.click(screen.getByTestId("ai-model-reveal"));
    expect(reveal).toHaveBeenCalled();
    expect(screen.queryByTestId("ai-model-other-providers")).toBeNull();
    expect(screen.queryByTestId("ai-model-add")).toBeNull();
  });

  it("tests a typed key once typing stops, then offers Save", async () => {
    vi.useFakeTimers();
    state.mockReturnValue({ status: "none" });
    render(<AiModelTab />);
    pick("openrouter");

    const save = screen.getByTestId("ai-model-save") as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    expect(screen.getByTestId("ai-model-get-key").getAttribute("href")).toBe("https://openrouter.ai/keys");

    fireEvent.change(screen.getByTestId("ai-model-key"), { target: { value: SECRET } });
    expect(testAgentKey).not.toHaveBeenCalled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(700);
    });
    expect(testAgentKey).toHaveBeenCalledWith({ key: SECRET, url: OPENROUTER });
    expect(screen.getByTestId("ai-model-test-result").textContent).toBe("Works · 3 models");
    expect(save.disabled).toBe(false);

    vi.useRealTimers();
    fireEvent.click(save);
    await vi.waitFor(() => expect(updateAgentKeys).toHaveBeenCalledTimes(1));
    const change = updateAgentKeys.mock.calls[0][0] as (keys: unknown[]) => unknown[];
    expect(change([])).toEqual([{ key: SECRET, url: OPENROUTER }]);
  });

  it("folds the grid away once a provider is picked, and Change brings it back empty", () => {
    state.mockReturnValue({ status: "none" });
    render(<AiModelTab />);
    pick("openai");

    expect(screen.queryByTestId("ai-model-provider")).toBeNull();
    fireEvent.change(screen.getByTestId("ai-model-key"), { target: { value: "sk-typed" } });
    fireEvent.click(screen.getByTestId("ai-model-change"));

    expect(screen.getByTestId("ai-model-provider")).toBeTruthy();
    expect(screen.queryByTestId("ai-model-key")).toBeNull();
    expect(screen.getByTestId("ai-model-tile-openai").getAttribute("aria-checked")).toBe("false");
    fireEvent.click(screen.getByTestId("ai-model-tile-openai"));
    expect((screen.getByTestId("ai-model-key") as HTMLInputElement).value).toBe("");
  });

  it("won't save a key the provider rejected", async () => {
    testAgentKey.mockResolvedValue({ status: "rejected" });
    state.mockReturnValue({ status: "none" });
    render(<AiModelTab />);
    pick("openai");

    const field = screen.getByTestId("ai-model-key");
    fireEvent.paste(field);
    fireEvent.change(field, { target: { value: "sk-wrong" } });
    expect(await screen.findByText("Key rejected")).toBeTruthy();
    expect((screen.getByTestId("ai-model-save") as HTMLButtonElement).disabled).toBe(true);
  });

  it("shows the main six first, the rest behind More providers, local runners apart", () => {
    state.mockReturnValue({ status: "none" });
    render(<AiModelTab />);
    fireEvent.click(screen.getByTestId("ai-model-other-providers"));

    for (const id of [
      "openrouter",
      "anthropic",
      "openai",
      "gemini",
      "routstr",
      "ppq",
      "ollama",
      "lmstudio",
      "custom",
    ]) {
      expect(screen.getByTestId(`ai-model-tile-${id}`)).toBeTruthy();
    }
    expect(screen.queryByTestId("ai-model-tile-groq")).toBeNull();
    fireEvent.click(screen.getByTestId("ai-model-more-open"));
    expect(within(screen.getByTestId("ai-model-more")).getByTestId("ai-model-tile-groq")).toBeTruthy();
    // Two letters each, so OpenRouter, OpenAI and Ollama no longer share an "O".
    expect(screen.getByTestId("ai-model-tile-openrouter").textContent).toContain("OR");
    expect(screen.getByTestId("ai-model-tile-openai").textContent).toContain("OA");
    expect(screen.getByTestId("ai-model-tile-ollama").textContent).toContain("OL");
  });

  it("tests a local runner as soon as it is picked, with no key field", async () => {
    state.mockReturnValue({ status: "none" });
    render(<AiModelTab />);
    pick("ollama");

    expect(screen.queryByTestId("ai-model-key")).toBeNull();
    expect(screen.getByTestId("ai-model-local")).toBeTruthy();
    await vi.waitFor(() => expect(testAgentKey).toHaveBeenCalledWith({ key: "", url: "http://localhost:11434/v1" }));
  });

  it("doesn't offer editing over keys it can't read", () => {
    state.mockReturnValue({ status: "unreadable" });
    render(<AiModelTab />);

    expect(screen.getByTestId("ai-model-unreadable")).toBeTruthy();
    expect(screen.queryByTestId("ai-model-other-providers")).toBeNull();
  });

  it("fills and tests a key OpenRouter handed over, and leaves saving to the user", async () => {
    handOff({ key: SECRET }, ME);
    state.mockReturnValue({ status: "none" });
    render(<AiModelTab />);

    expect((screen.getByTestId("ai-model-key") as HTMLInputElement).value).toBe(SECRET);
    await vi.waitFor(() => expect(testAgentKey).toHaveBeenCalledWith({ key: SECRET, url: OPENROUTER }));
    expect((await screen.findByTestId("ai-model-test-result")).textContent).toContain("Works");
    expect(updateAgentKeys).not.toHaveBeenCalled();
    expect(peekHandoff(ME)).toBeNull();
    expect((screen.getByTestId("ai-model-save") as HTMLButtonElement).disabled).toBe(false);
  });

  it("says why when OpenRouter didn't hand a key over", () => {
    handOff({ error: "declined" }, ME);
    state.mockReturnValue({ status: "none" });
    render(<AiModelTab />);

    expect(screen.getByTestId("ai-model-test-result").textContent).toContain("didn't give Brainstorm a key");
    expect(testAgentKey).not.toHaveBeenCalled();
  });

  it("never shows another account the key OpenRouter handed over", () => {
    handOff({ key: SECRET }, "cd".repeat(32));
    state.mockReturnValue({ status: "none" });
    render(<AiModelTab />);

    expect(screen.queryByTestId("ai-model-key")).toBeNull();
    expect(document.body.textContent).not.toContain(SECRET);
  });

  it("calls a custom address only once it has been typed, never a half-typed host", async () => {
    vi.useFakeTimers();
    state.mockReturnValue({ status: "none" });
    render(<AiModelTab />);
    pick("custom");

    const address = screen.getByTestId("ai-model-url");
    fireEvent.change(screen.getByTestId("ai-model-key"), { target: { value: SECRET } });
    for (const partial of ["https://ev", "https://evil", "https://llm.example.org/v1"]) {
      fireEvent.change(address, { target: { value: partial } });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1000);
      });
    }
    expect(testAgentKey).not.toHaveBeenCalled();
    expect(screen.getByTestId("ai-model-url-test")).toBeTruthy();

    fireEvent.blur(address);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(testAgentKey).toHaveBeenCalledTimes(1);
    expect(testAgentKey).toHaveBeenCalledWith({ key: SECRET, url: "https://llm.example.org/v1" });
  });

  it("won't send a key to a plain-http address off this computer", async () => {
    vi.useFakeTimers();
    state.mockReturnValue({ status: "none" });
    render(<AiModelTab />);
    pick("custom");

    fireEvent.change(screen.getByTestId("ai-model-key"), { target: { value: SECRET } });
    const address = screen.getByTestId("ai-model-url");
    fireEvent.change(address, { target: { value: "http://llm.example.org/v1" } });
    fireEvent.keyDown(address, { key: "Enter" });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(testAgentKey).not.toHaveBeenCalled();
    expect(screen.getByTestId("ai-model-url-error").textContent).toContain("https://");
    expect((screen.getByTestId("ai-model-save") as HTMLButtonElement).disabled).toBe(true);
  });
});

describe("removing a Routstr key (audit, 2026-11-20)", () => {
  const NODE = "https://routstr.example.org/v1";
  const BOUGHT = `sk-${"c".repeat(64)}`;
  const TOKEN = "cashuBrefundrefundrefundrefund";

  it("says what it holds, that those sats go with it, and refunds them first behind a confirm", async () => {
    // Every node call this screen makes, answered here: no network.
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url.endsWith("/v1/balance/info")) return new Response(JSON.stringify({ balance: 21_000 }), { status: 200 });
        if (url.endsWith("/v1/balance/refund"))
          return new Response(JSON.stringify({ token: TOKEN, sats: "21" }), { status: 200 });
        if (url.endsWith("/v1/info")) return new Response(JSON.stringify(info), { status: 200 });
        if (url.endsWith("/v1/models")) return new Response(JSON.stringify({ data: [] }), { status: 200 });
        return new Response("{}", { status: 404 });
      }),
    );
    try {
      const { markRoutstr } = await import("@/services/routstr");
      markRoutstr(NODE);
      state.mockReturnValue({ status: "ready", keys: [{ key: BOUGHT, url: NODE }] });
      render(<AiModelTab />);
      fireEvent.click(screen.getByRole("button", { name: /Remove the .* key/ }));
      await vi.waitFor(() => expect(screen.getByTestId("ai-model-remove-routstr")).toHaveTextContent("21 sats"), {
        timeout: 3000,
      });
      const warning = screen.getByTestId("ai-model-remove-routstr");
      expect(warning).toHaveTextContent(/you lose them/);
      fireEvent.click(screen.getByTestId("ai-model-refund"));
      await act(async () => fireEvent.click(screen.getByTestId("ai-model-refund-confirm")));
      const dialog = screen.getByRole("alertdialog");
      expect(await within(dialog).findByTestId("routstr-change")).toHaveTextContent("Your refund: 21 sat");
      expect(within(dialog).getByDisplayValue(TOKEN)).toBeTruthy();
      // Kept on this device until it is taken.
      expect(JSON.stringify(localStorage)).toContain(TOKEN);
    } finally {
      vi.unstubAllGlobals();
      localStorage.clear();
    }
  });
});

describe("with Brainstorm AI offered", () => {
  it("says it thinks for the reader while no key is saved, and a key is theirs to add if they want", () => {
    house.current = { status: "ready", model: "brainstorm-observer" };
    state.mockReturnValue({ status: "none" });
    render(<AiModelTab />);
    expect(screen.getByTestId("ai-model-status")).toHaveTextContent("Using Brainstorm AI");
    expect(screen.getByTestId("ai-model-lede")).toHaveTextContent("Brainstorm AI comes with your plan");
    expect(screen.getByTestId("ai-model-other-providers")).toBeInTheDocument();
  });

  it("names the saved key's provider over it", () => {
    house.current = { status: "ready", model: "brainstorm-observer" };
    state.mockReturnValue({ status: "ready", keys: [{ key: SECRET, url: OPENROUTER }] });
    render(<AiModelTab />);
    expect(screen.getByTestId("ai-model-status")).toHaveTextContent("Using OpenRouter");
    expect(screen.getByTestId("ai-model-lede")).toHaveTextContent("Add a key for the AI model you want to use");
  });

  it("doesn't say it while a saved key is locked, or still being read", () => {
    house.current = { status: "ready", model: "brainstorm-observer" };
    for (const keys of [{ status: "locked" }, { status: "loading" }] as const) {
      state.mockReturnValue(keys);
      const { unmount } = render(<AiModelTab />);
      expect(screen.getByTestId("ai-model-status")).not.toHaveTextContent("Brainstorm AI");
      unmount();
    }
  });

  describe("named as the model in use, beside the saved keys (ADR 0014)", () => {
    const SECOND = "sk-ant-api03-0123456789zz";
    const ANTHROPIC = "https://api.anthropic.com/v1";
    beforeEach(() => {
      localStorage.clear();
      house.current = { status: "ready", model: "brainstorm-observer" };
      state.mockReturnValue({
        status: "ready",
        keys: [
          { key: SECRET, url: OPENROUTER },
          { key: SECOND, url: ANTHROPIC },
        ],
      });
    });

    it("lists it beside the keys, says it counts against the plan, and uses it once chosen", () => {
      const { unmount } = render(<AiModelTab />);
      const row = screen.getByTestId("ai-model-house");
      expect(row).toHaveTextContent("Comes with your plan and counts against its tokens");
      expect(screen.getByTestId("ai-model-status")).toHaveTextContent("Using OpenRouter");
      expect(screen.getAllByTestId("ai-model-preferred")).toHaveLength(1);

      fireEvent.click(screen.getByTestId("ai-model-house-on"));
      expect(screen.getByTestId("ai-model-status")).toHaveTextContent("Using Brainstorm AI");
      expect(screen.getByTestId("ai-model-lede")).toHaveTextContent(
        "Brainstorm uses Brainstorm AI, on your plan. Your keys stay saved for your other apps.",
      );
      expect(screen.getByTestId("ai-model-house")).toHaveTextContent("In use");
      // No key is in use: each is there to pick.
      expect(screen.queryByTestId("ai-model-preferred")).toBeNull();
      expect(screen.getAllByTestId("ai-model-make-preferred")).toHaveLength(2);
      // Kept on this device for this account, nowhere else: nothing was written to the key list.
      expect(updateAgentKeys).not.toHaveBeenCalled();
      unmount();
      render(<AiModelTab />);
      expect(screen.getByTestId("ai-model-status")).toHaveTextContent("Using Brainstorm AI");
    });

    it("is let go when a key is picked, the first without rewriting the list", () => {
      render(<AiModelTab />);
      fireEvent.click(screen.getByTestId("ai-model-house-on"));
      fireEvent.click(screen.getAllByTestId("ai-model-make-preferred")[0]);
      expect(screen.getByTestId("ai-model-status")).toHaveTextContent("Using OpenRouter");
      expect(screen.getByTestId("ai-model-house-on")).toBeInTheDocument();
      expect(updateAgentKeys).not.toHaveBeenCalled();

      fireEvent.click(screen.getByTestId("ai-model-house-on"));
      fireEvent.click(screen.getByTestId("ai-model-house-off"));
      expect(screen.getByTestId("ai-model-status")).toHaveTextContent("Using OpenRouter");
    });

    it("isn't listed where it isn't offered", () => {
      house.current = { status: "off" };
      render(<AiModelTab />);
      expect(screen.queryByTestId("ai-model-house")).toBeNull();
    });
  });

  it("says nothing is connected where it isn't offered", () => {
    state.mockReturnValue({ status: "none" });
    render(<AiModelTab />);
    expect(screen.getByTestId("ai-model-status")).toHaveTextContent("Not connected");
  });
});
