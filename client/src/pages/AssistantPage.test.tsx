// @vitest-environment jsdom
/**
 * The Brainstorm Assistant's own page: one screen for it to draw itself on,
 * and a way out for anyone who has no assistant.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { AssistantPageContext } from "@/hooks/useAssistantPage";

const display = vi.hoisted(() => ({
  current: { pubkey: "1".repeat(64), isAdmin: true } as object | null,
  hasSession: true,
}));
vi.mock("@/hooks/useActiveAccountDisplay", () => ({ useActiveAccountDisplay: () => display.current }));
vi.mock("@/hooks/useHasSession", () => ({ useHasSession: () => display.hasSession }));
vi.mock("@/components/RouteFallback", () => ({ RouteFallback: () => <p data-testid="route-loading">Loading</p> }));
// The app's header needs the app's providers; its own tests cover it.
vi.mock("@/components/AppHeader", () => ({ AppHeader: () => <header>the app's header</header> }));

import AssistantPage from "./AssistantPage";

beforeEach(() => {
  window.history.replaceState({}, "", "/assistant");
  display.hasSession = true;
});

describe("AssistantPage", () => {
  it("hands the assistant the page to draw on, under the app's header", () => {
    const hold = vi.fn();
    const { unmount } = render(
      <AssistantPageContext.Provider value={{ hold }}>
        <AssistantPage />
      </AssistantPageContext.Provider>,
    );
    expect(screen.getByText("the app's header")).toBeInTheDocument();
    expect(hold).toHaveBeenCalledWith(screen.getByTestId("page-assistant"));
    // And takes it back when the page is left.
    unmount();
    expect(hold).toHaveBeenLastCalledWith(null);
  });

  it("sends someone with no assistant to the dashboard", async () => {
    render(<AssistantPage />);
    await waitFor(() => expect(window.location.pathname).toBe("/dashboard"));
    expect(screen.queryByTestId("page-assistant")).toBeNull();
  });

  it("keeps the page while a Session is renewed: whose assistant it is can't be said until it's back", async () => {
    // The admin claim rides on the Session's token, so a token being renewed is an assistant unknown.
    display.hasSession = false;
    const hold = vi.fn();
    const { rerender } = render(<AssistantPage />);
    expect(screen.getByTestId("route-loading")).toBeInTheDocument();
    await new Promise((r) => setTimeout(r, 20));
    expect(window.location.pathname).toBe("/assistant");

    display.hasSession = true;
    rerender(
      <AssistantPageContext.Provider value={{ hold }}>
        <AssistantPage />
      </AssistantPageContext.Provider>,
    );
    expect(hold).toHaveBeenCalledWith(screen.getByTestId("page-assistant"));
  });
});
