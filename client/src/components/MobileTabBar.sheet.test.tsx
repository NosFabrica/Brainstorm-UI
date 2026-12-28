// @vitest-environment jsdom
/** "You" on a phone whose code can't be fetched says so each time it is tapped, and leaves the bar standing. */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

const toast = vi.hoisted(() => vi.fn());
vi.mock("@/hooks/use-toast", () => ({ toast }));
vi.mock("@/hooks/useActiveAccountDisplay", () => ({
  useActiveAccountDisplay: () => ({ pubkey: "a".repeat(64), displayName: "Ana" }),
}));
vi.mock("@/components/messages/MessagesNavButton", () => ({ DmBadge: () => null }));
vi.mock("@/components/MobileAccountSheetBody", () => ({
  get MobileAccountSheetBody() {
    throw new Error("Failed to fetch dynamically imported module");
  },
}));

import { CHUNK_RELOAD_FLAG } from "@/lib/lazyWithReload";
import { MobileTabBar } from "./MobileTabBar";

let width: PropertyDescriptor | undefined;
beforeEach(() => {
  width = Object.getOwnPropertyDescriptor(window, "innerWidth");
  Object.defineProperty(window, "innerWidth", { configurable: true, value: 390 });
  // The one reload has been spent.
  sessionStorage.setItem(CHUNK_RELOAD_FLAG, String(Date.now()));
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  if (width) Object.defineProperty(window, "innerWidth", width);
  vi.restoreAllMocks();
});

it("says so, each time", async () => {
  render(<MobileTabBar />);
  for (const times of [1, 2]) {
    fireEvent.click(screen.getByTestId("tab-you"));
    await waitFor(() => expect(toast).toHaveBeenCalledTimes(times));
  }
  expect(toast.mock.calls[0][0]).toMatchObject({ variant: "destructive", title: "Your menu didn't load" });
  expect(screen.getByTestId("mobile-tab-bar")).toBeInTheDocument();
});
