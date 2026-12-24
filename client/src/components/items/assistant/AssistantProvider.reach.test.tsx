import { expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { CHUNK_RELOAD_FLAG } from "@/lib/lazyWithReload";
import { AssistantProvider } from "./AssistantProvider";

vi.mock("@/hooks/useActiveAccountDisplay", () => ({
  useActiveAccountDisplay: () => ({ pubkey: "a".repeat(64), isAdmin: true }),
}));
/** The chat's code out of reach: offline, or gone in a deploy since the page loaded. */
const net = vi.hoisted(() => ({ down: true, open: true }));
vi.mock("@/components/items/assistant/AssistantDrawer", () => ({
  get AssistantDrawer() {
    if (net.down) throw new Error("Failed to fetch dynamically imported module");
    return ({ isOpen }: { isOpen: boolean }) => ((net.open = isOpen), (<div data-testid="assistant-drawer" />));
  },
}));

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
