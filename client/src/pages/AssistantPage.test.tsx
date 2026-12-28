// @vitest-environment jsdom
/**
 * The Brainstorm Assistant's own page: one screen for it to draw itself on,
 * and a way out for anyone who has no assistant.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
import { SESSION_SIGN_TIMEOUT_MS } from "@/accounts/session";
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

/** The page as it is while there's no saying whose assistant it is: the same page, with none handed to it. */
const withoutAssistant = (
  <AssistantPageContext.Provider value={null}>
    <AssistantPage />
  </AssistantPageContext.Provider>
);

describe("AssistantPage", () => {
  it("hands the assistant the page to draw on, under the app's header", () => {
    const hold = vi.fn();
    const { unmount } = render(
      <AssistantPageContext.Provider value={{ hold, beside: vi.fn() }}>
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

  it("sends someone with no assistant and no Session there too: there's nothing here to wait for", async () => {
    // An Account that never had a Session isn't one whose Session is being renewed.
    display.hasSession = false;
    render(<AssistantPage />);
    await waitFor(() => expect(window.location.pathname).toBe("/dashboard"));
  });

  it("keeps the page while a Session is renewed: whose assistant it is can't be said until it's back", async () => {
    // The admin claim rides on the Session's token, so a token being renewed is an assistant unknown.
    const hold = vi.fn();
    const withAssistant = (
      <AssistantPageContext.Provider value={{ hold, beside: vi.fn() }}>
        <AssistantPage />
      </AssistantPageContext.Provider>
    );
    const { rerender } = render(withAssistant);
    expect(screen.getByTestId("page-assistant")).toBeInTheDocument();

    // The page stays where it is; it is the assistant that goes from under it.
    display.hasSession = false;
    rerender(withoutAssistant);
    expect(screen.getByTestId("route-loading")).toBeInTheDocument();
    await new Promise((r) => setTimeout(r, 20));
    expect(window.location.pathname).toBe("/assistant");

    display.hasSession = true;
    rerender(withAssistant);
    expect(hold).toHaveBeenLastCalledWith(screen.getByTestId("page-assistant"));
  });

  it("gives the page up when the Session isn't back after a while", async () => {
    vi.useFakeTimers();
    try {
      const { rerender } = render(
        <AssistantPageContext.Provider value={{ hold: vi.fn(), beside: vi.fn() }}>
          <AssistantPage />
        </AssistantPageContext.Provider>,
      );
      display.hasSession = false;
      rerender(withoutAssistant);
      // A signer may be asking the person to approve the renewal: it has as long as a signing has.
      await act(() => vi.advanceTimersByTimeAsync(SESSION_SIGN_TIMEOUT_MS));
      expect(window.location.pathname).toBe("/assistant");
      expect(screen.getByTestId("route-loading")).toBeInTheDocument();

      // Waiting for ever is no answer: the dashboard says what's wrong with the Session.
      await act(() => vi.advanceTimersByTimeAsync(6_000));
      expect(window.location.pathname).toBe("/dashboard");
    } finally {
      vi.useRealTimers();
    }
  });

  it("holds to what shows above a phone's keyboard while the message box has focus, as Messages does", () => {
    // A phone: a finger for a pointer, and a visual viewport the keyboard takes the foot of.
    const moved = new Set<() => void>();
    const vv = {
      offsetTop: 0,
      height: window.innerHeight,
      addEventListener: (_: string, fn: () => void) => moved.add(fn),
      removeEventListener: (_: string, fn: () => void) => moved.delete(fn),
    };
    vi.stubGlobal("visualViewport", vv);
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: q === "(pointer: coarse)" }));
    try {
      const box = document.createElement("textarea");
      const { container } = render(
        <AssistantPageContext.Provider value={{ hold: (el) => void el?.appendChild(box), beside: vi.fn() }}>
          <AssistantPage />
        </AssistantPageContext.Provider>,
      );
      const page = container.firstElementChild as HTMLElement;
      expect(page.style.position).toBe("");

      act(() => box.focus());
      vv.height = 400;
      vv.offsetTop = 120;
      act(() => moved.forEach((fn) => fn()));
      // iOS scrolls the document under the keyboard: the page stays where it can be seen.
      expect(page.style).toMatchObject({ position: "fixed", top: "120px", height: "400px" });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("holds above the keyboard again when the page comes back under a field that kept its focus", () => {
    const moved = new Set<() => void>();
    const vv = {
      offsetTop: 120,
      height: 400,
      addEventListener: (_: string, fn: () => void) => moved.add(fn),
      removeEventListener: (_: string, fn: () => void) => moved.delete(fn),
    };
    vi.stubGlobal("visualViewport", vv);
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: q === "(pointer: coarse)" }));
    // A field that keeps its focus while the Session is renewed under the page.
    const box = document.createElement("textarea");
    document.body.appendChild(box);
    try {
      const withAssistant = (
        <AssistantPageContext.Provider value={{ hold: vi.fn(), beside: vi.fn() }}>
          <AssistantPage />
        </AssistantPageContext.Provider>
      );
      const { container, rerender } = render(withAssistant);
      act(() => box.focus());
      expect((container.firstElementChild as HTMLElement).style.top).toBe("120px");

      display.hasSession = false;
      rerender(withoutAssistant);
      display.hasSession = true;
      rerender(withAssistant);
      // The page drawn now is a new one: it is that which is held, not the one that went.
      expect(screen.getByTestId("page-assistant").parentElement!.style).toMatchObject({
        position: "fixed",
        top: "120px",
        height: "400px",
      });
    } finally {
      box.remove();
      vi.unstubAllGlobals();
    }
  });
});
