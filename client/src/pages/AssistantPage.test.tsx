// @vitest-environment jsdom
/**
 * The Brainstorm Assistant's own page: one screen for it to draw itself on,
 * and a way out for anyone who has no assistant.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { AssistantPageContext } from "@/hooks/useAssistantPage";

const display = vi.hoisted(() => ({ current: { pubkey: "1".repeat(64), isAdmin: true } as object | null }));
vi.mock("@/hooks/useActiveAccountDisplay", () => ({ useActiveAccountDisplay: () => display.current }));
// The app's header needs the app's providers; its own tests cover it.
vi.mock("@/components/AppHeader", () => ({ AppHeader: () => <header>the app's header</header> }));

import AssistantPage from "./AssistantPage";

beforeEach(() => {
  window.history.replaceState({}, "", "/assistant");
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
});
