import { beforeEach, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { Assistant } from "@/hooks/useAssistant";
import { CHUNK_RELOAD_FLAG } from "@/lib/lazyWithReload";
import { AssistantProvider, useAssistant } from "./AssistantProvider";

vi.mock("@/hooks/useActiveAccountDisplay", () => ({
  useActiveAccountDisplay: () => ({ pubkey: "a".repeat(64), isAdmin: true }),
}));
vi.mock("@/components/items/assistant/AssistantDrawer", () => ({
  get AssistantDrawer() {
    throw new Error("Failed to fetch dynamically imported module");
  },
}));
const toast = vi.hoisted(() => vi.fn());
vi.mock("@/hooks/use-toast", () => ({ toast }));

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  // A page that reloaded for missing code moments ago: failing again throws (lib/lazyWithReload).
  sessionStorage.setItem(CHUNK_RELOAD_FLAG, String(Date.now()));
});

it("leaves the page as it was when the chat can't be fetched, says so, and lets go of whoever asked for help", async () => {
  let assistant: Assistant | null = null;
  const Page = () => ((assistant = useAssistant()), (<p>the page</p>));
  render(
    <AssistantProvider>
      <Page />
    </AssistantProvider>,
  );
  fireEvent.click(screen.getByTestId("add-by-asking-open"));
  await waitFor(() => expect(toast).toHaveBeenCalledOnce());
  expect(screen.getByText("the page")).toBeInTheDocument();
  expect(screen.getByTestId("add-by-asking-open")).toBeInTheDocument();

  const ask = { how: "shorter", as: "reply", text: "gm all", on: { event: {} as never, author: "Ana" } } as const;
  let help!: Promise<unknown>;
  act(() => void (help = assistant!.help(ask, new AbortController().signal)));
  await expect(help).rejects.toThrow();
});
