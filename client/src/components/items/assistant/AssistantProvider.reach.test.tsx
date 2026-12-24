import { expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { CHUNK_RELOAD_FLAG } from "@/lib/lazyWithReload";
import { WarmAssistant } from "@/lib/warmRoutes";
import { AssistantProvider } from "./AssistantProvider";
import { chatListRow } from "./KeptWaiting";

vi.mock("@/hooks/useActiveAccountDisplay", () => ({
  useActiveAccountDisplay: () => ({ pubkey: "a".repeat(64), isAdmin: true }),
}));
/** The chat's code out of reach: offline, or gone in a deploy since the page loaded. */
const net = vi.hoisted(() => ({ down: true, open: true, asked: 0 }));
vi.mock("@/components/items/assistant/AssistantDrawer", () => ({
  get AssistantDrawer() {
    net.asked++;
    if (net.down) throw new Error("Failed to fetch dynamically imported module");
    return ({ isOpen }: { isOpen: boolean }) => ((net.open = isOpen), (<div data-testid="assistant-drawer" />));
  },
}));

it("is warmed only for someone with a conversation kept on this device", async () => {
  net.down = false;
  net.asked = 0;
  render(<AssistantProvider>the page</AssistantProvider>);
  await WarmAssistant.preload();
  expect(net.asked).toBe(0);
  net.down = true;
  localStorage.setItem(chatListRow("a".repeat(64)), JSON.stringify([{ id: "last", title: "Trams", at: 2 }]));
  await WarmAssistant.preload();
  expect(net.asked).toBe(1);
  localStorage.clear();
});

it("fetches the chat as a hand reaches for its button, and never reloads the page if it can't", async () => {
  render(<AssistantProvider>the page</AssistantProvider>);
  const reach = async () => {
    fireEvent.pointerEnter(screen.getByTestId("add-by-asking-open"));
    await act(async () => void (await new Promise((r) => setTimeout(r, 20))));
  };
  await reach();
  // The flag is set just before a reload.
  expect(sessionStorage.getItem(CHUNK_RELOAD_FLAG)).toBeNull();
  expect(screen.queryByTestId("assistant-drawer")).toBeNull();
  net.down = false;
  await reach();
  expect(screen.getByTestId("assistant-drawer")).toBeInTheDocument();
  expect(net.open).toBe(false);
});
