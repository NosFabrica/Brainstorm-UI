import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import type { Assistant, HelpRequest } from "@/hooks/useAssistant";
import { useAssistantPage, type AssistantPage } from "@/hooks/useAssistantPage";
import { AssistantProvider, useAssistant } from "./AssistantProvider";
import { chatListRow } from "./KeptWaiting";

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
  onWaiting: undefined as ((waiting: number | null) => void) | undefined,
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
const BUTTON = "add-by-asking-open";

describe("who has the Assistant", () => {
  beforeEach(() => {
    me.value = null;
    features.assistantForAll = false;
  });

  it("is an admin's only, where it isn't open to all", async () => {
    me.value = { pubkey: READER, isAdmin: false };
    const reader = show();
    expect(screen.getByTestId("has-assistant")).toHaveTextContent("no");
    expect(screen.queryByTestId(BUTTON)).toBeNull();
    reader.unmount();

    me.value = { pubkey: READER, isAdmin: true };
    show();
    expect(screen.getByTestId("has-assistant")).toHaveTextContent("yes");
    expect(screen.getByTestId(BUTTON)).toBeTruthy();
  });

  it("is every signed-in reader's where it is open to all", async () => {
    features.assistantForAll = true;
    me.value = { pubkey: READER, isAdmin: false };
    show();
    expect(screen.getByTestId("has-assistant")).toHaveTextContent("yes");
    expect(screen.getByTestId(BUTTON)).toBeTruthy();
  });

  it("is nobody's signed out, open to all or not", () => {
    features.assistantForAll = true;
    show();
    expect(screen.getByTestId("has-assistant")).toHaveTextContent("no");
    expect(screen.queryByTestId(BUTTON)).toBeNull();
  });
});

describe("the chat behind the button", () => {
  beforeEach(() => {
    localStorage.clear();
    me.value = { pubkey: READER, isAdmin: true };
  });

  it("isn't drawn until it is opened, and stays once it is shut", async () => {
    show();
    await act(async () => {});
    expect(screen.queryByTestId("assistant-drawer")).toBeNull();
    fireEvent.click(screen.getByTestId(BUTTON));
    expect(await screen.findByTestId("assistant-drawer")).toBeTruthy();
    expect(drawer.isOpen).toBe(true);
    act(() => (drawer as unknown as { onOpenChange: (open: boolean) => void }).onOpenChange(false));
    expect(screen.getByTestId("assistant-drawer")).toBeTruthy();
  });

  it("is not the next account's to find already there", async () => {
    const app = (
      <AssistantProvider>
        <Probe />
      </AssistantProvider>
    );
    const { rerender } = render(app);
    fireEvent.click(screen.getByTestId(BUTTON));
    await screen.findByTestId("assistant-drawer");
    act(() => (drawer as unknown as { onOpenChange: (open: boolean) => void }).onOpenChange(false));
    me.value = { pubkey: "b".repeat(64), isAdmin: true };
    rerender(<AssistantProvider>{null}</AssistantProvider>);
    expect(screen.queryByTestId("assistant-drawer")).toBeNull();
    expect(screen.getByTestId(BUTTON)).toBeTruthy();
  });

  it("is drawn in its own page's room, with no button over it", async () => {
    let page: AssistantPage | null = null;
    const Page = () => ((page = useAssistantPage()), null);
    render(
      <AssistantProvider>
        <Page />
      </AssistantProvider>,
    );
    const element = document.createElement("div");
    act(() => page!.hold(element));
    expect(await screen.findByTestId("assistant-drawer")).toBeTruthy();
    expect(drawer.slot).toBe(element);
    expect(screen.queryByTestId(BUTTON)).toBeNull();
  });

  it("counts on the button what waits in the last conversation, then what the chat itself counts", async () => {
    localStorage.setItem(
      chatListRow(READER),
      JSON.stringify([
        { id: "last", title: "Trams", at: 2, drafts: 3 },
        { id: "before", title: "Books", at: 1, drafts: 4 },
      ]),
    );
    show();
    expect(screen.getByTestId("assistant-waiting")).toHaveTextContent("3");
    fireEvent.click(screen.getByTestId(BUTTON));
    await screen.findByTestId("assistant-drawer");
    act(() => drawer.onWaiting!(1));
    expect(screen.getByTestId("assistant-waiting")).toHaveTextContent("1");
    act(() => drawer.onWaiting!(0));
    expect(screen.queryByTestId("assistant-waiting")).toBeNull();
  });

  it("carries on with the button where the kept list can't be read", () => {
    localStorage.setItem(chatListRow(READER), "{not json");
    show();
    expect(screen.getByTestId(BUTTON)).toBeTruthy();
    expect(screen.queryByTestId("assistant-waiting")).toBeNull();
  });
});

describe("help with the words of an answer", () => {
  const ask = { how: "shorter", as: "reply", text: "gm all", on: { event: {} as never, author: "Ana" } } as const;
  let assistant: Assistant | null = null;
  function Hold() {
    assistant = useAssistant();
    return null;
  }
  beforeEach(() => {
    me.value = { pubkey: READER, isAdmin: true };
    render(
      <AssistantProvider>
        <Hold />
      </AssistantProvider>,
    );
  });

  it("goes to whoever has the model, brought in for it, and its answer back to whoever asked", async () => {
    let help!: ReturnType<Assistant["help"]>;
    act(() => void (help = assistant!.help(ask, new AbortController().signal)));
    await screen.findByTestId("assistant-drawer");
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
    const element = document.createElement("div");
    const room = { element: null, open: vi.fn(), close: vi.fn(), show: vi.fn() };
    act(() => page!.beside(room));
    act(() => assistant!.open());
    expect(room.open).toHaveBeenCalledOnce();
    act(() => page!.beside({ ...room, element }));
    await screen.findByTestId("assistant-drawer");
    expect(drawer).toMatchObject({ isOpen: false, slot: element });
    act(() => page!.beside(null));
    act(() => assistant!.open());
    expect(room.open).toHaveBeenCalledOnce();
    expect(drawer).toMatchObject({ isOpen: true, slot: null });
  });
});
