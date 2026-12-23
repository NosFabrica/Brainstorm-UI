import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import type { Assistant, HelpRequest } from "@/hooks/useAssistant";
import { useAssistantPage, type AssistantPage } from "@/hooks/useAssistantPage";
import { AssistantProvider, useAssistant } from "./AssistantProvider";

const me = vi.hoisted(() => ({ value: null as { pubkey: string; isAdmin?: boolean } | null }));
vi.mock("@/hooks/useActiveAccountDisplay", () => ({ useActiveAccountDisplay: () => me.value }));
// The Assistant's chat for every signed-in reader, on or off for this deployment (VITE_FEATURE_ASSISTANT_FOR_ALL).
const features = vi.hoisted(() => ({ assistantForAll: false }));
vi.mock("@/config/featureFlags", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/config/featureFlags")>()),
  FEATURES: features,
}));
const drawer = vi.hoisted(() => ({
  helping: null as HelpRequest | null,
  isOpen: false,
  slot: null as HTMLElement | null,
}));
vi.mock("@/components/items/assistant/AssistantDrawer", () => ({
  AssistantDrawer: (props: typeof drawer) => {
    Object.assign(drawer, props);
    return <div data-testid="assistant-drawer" />;
  },
}));

function Probe() {
  return <span data-testid="has-assistant">{useAssistant() ? "yes" : "no"}</span>;
}

function show() {
  return render(
    <AssistantProvider>
      <Probe />
    </AssistantProvider>,
  );
}

const READER = "a".repeat(64);

describe("who has the Assistant", () => {
  beforeEach(() => {
    me.value = null;
    features.assistantForAll = false;
  });

  it("is an admin's only, where it isn't open to all", async () => {
    me.value = { pubkey: READER, isAdmin: false };
    const reader = show();
    expect(screen.getByTestId("has-assistant")).toHaveTextContent("no");
    expect(screen.queryByTestId("assistant-drawer")).toBeNull();
    reader.unmount();

    me.value = { pubkey: READER, isAdmin: true };
    show();
    expect(screen.getByTestId("has-assistant")).toHaveTextContent("yes");
    expect(await screen.findByTestId("assistant-drawer")).toBeTruthy();
  });

  it("is every signed-in reader's where it is open to all", async () => {
    features.assistantForAll = true;
    me.value = { pubkey: READER, isAdmin: false };
    show();
    expect(screen.getByTestId("has-assistant")).toHaveTextContent("yes");
    expect(await screen.findByTestId("assistant-drawer")).toBeTruthy();
  });

  it("is nobody's signed out, open to all or not", () => {
    features.assistantForAll = true;
    show();
    expect(screen.getByTestId("has-assistant")).toHaveTextContent("no");
    expect(screen.queryByTestId("assistant-drawer")).toBeNull();
  });
});

describe("help with the words of an answer", () => {
  const ask = { how: "shorter", as: "reply", text: "gm all", on: { event: {} as never, author: "Ana" } } as const;
  let assistant: Assistant | null = null;
  function Hold() {
    assistant = useAssistant();
    return null;
  }
  beforeEach(async () => {
    me.value = { pubkey: READER, isAdmin: true };
    render(
      <AssistantProvider>
        <Hold />
      </AssistantProvider>,
    );
    await screen.findByTestId("assistant-drawer");
  });

  it("goes to whoever has the model, and its answer back to whoever asked", async () => {
    let help!: ReturnType<Assistant["help"]>;
    act(() => void (help = assistant!.help(ask, new AbortController().signal)));
    expect(drawer.helping?.ask).toEqual(ask);
    drawer.helping!.done({ text: "gm" });
    await expect(help).resolves.toEqual({ text: "gm" });
  });

  it("ends when it's stopped, answered or not", async () => {
    const stop = new AbortController();
    let help!: ReturnType<Assistant["help"]>;
    act(() => void (help = assistant!.help(ask, stop.signal)));
    stop.abort();
    await expect(help).rejects.toThrow("Stopped");
  });
});

describe("beside a page's own work", () => {
  it("opens in the room the page gives it, and as a drawer again once the page is left", async () => {
    features.assistantForAll = true;
    me.value = { pubkey: READER };
    let [assistant, page] = [null as Assistant | null, null as AssistantPage | null];
    const Both = () => ((assistant = useAssistant()), (page = useAssistantPage()), null);
    render(
      <AssistantProvider>
        <Both />
      </AssistantProvider>,
    );
    await screen.findByTestId("assistant-drawer");
    const element = document.createElement("div");
    const room = { element: null, open: vi.fn(), close: vi.fn(), show: vi.fn() };
    act(() => page!.beside(room));
    act(() => assistant!.open());
    expect(room.open).toHaveBeenCalledOnce();
    act(() => page!.beside({ ...room, element }));
    expect(drawer).toMatchObject({ isOpen: false, slot: element });
    act(() => page!.beside(null));
    act(() => assistant!.open());
    expect(room.open).toHaveBeenCalledOnce();
    expect(drawer).toMatchObject({ isOpen: true, slot: null });
  });
});
