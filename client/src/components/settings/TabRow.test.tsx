// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { TabRow } from "./TabRow";

const TABS = [
  { key: "profile", label: "Profile" },
  { key: "messages", label: "Messages" },
  { key: "billing", label: "Billing" },
];

/** A 300px wide row with 200px a tab: only the first and half of the second are in sight. */
function onAPhone() {
  const spies = [
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(300),
    vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockReturnValue(600),
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(200),
    vi.spyOn(HTMLElement.prototype, "offsetLeft", "get").mockImplementation(function (this: HTMLElement) {
      return (
        Math.max(
          0,
          TABS.findIndex((t) => this.dataset.testid === `tab-${t.key}`),
        ) * 200
      );
    }),
  ];
  return () => spies.forEach((s) => s.mockRestore());
}

const show = (active: string, onPick = vi.fn()) =>
  render(<TabRow label="Settings" tabs={TABS} active={active} onPick={onPick} testId="row" tabTestId="tab-" />);

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("a row of tabs", () => {
  it("says which one is open, and opens the one pressed", () => {
    const onPick = vi.fn();
    show("messages", onPick);
    expect(screen.getByRole("navigation", { name: "Settings" })).toBeTruthy();
    expect(screen.getByRole("button", { current: "page" }).textContent).toBe("Messages");
    fireEvent.click(screen.getByRole("button", { name: "Billing" }));
    expect(onPick).toHaveBeenCalledWith("billing");
  });

  it("brings the open tab into sight where the row is wider than the screen", () => {
    onAPhone();
    show("billing");
    // The last tab, 400 to 600, in a 300 wide row: scrolled to its end.
    expect(screen.getByTestId("row").scrollLeft).toBeGreaterThanOrEqual(300);
  });

  it("leaves the row alone when the open tab is already in sight", () => {
    onAPhone();
    show("profile");
    expect(screen.getByTestId("row").scrollLeft).toBe(0);
  });

  it("brings it back into sight when the tabs grow, as they do once the fonts arrive", () => {
    let grown = () => {};
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(done: () => void) {
          grown = done;
        }
        observe() {}
        disconnect() {}
      },
    );
    show("billing");
    expect(screen.getByTestId("row").scrollLeft).toBe(0);
    onAPhone();
    act(() => grown());
    expect(screen.getByTestId("row").scrollLeft).toBeGreaterThanOrEqual(300);
    vi.unstubAllGlobals();
  });

  it("shows on which side there is more", () => {
    onAPhone();
    show("profile");
    const row = screen.getByTestId("row");
    expect(row.dataset.more).toBe("after");
    row.scrollLeft = 150;
    fireEvent.scroll(row);
    expect(row.dataset.more).toBe("both");
    row.scrollLeft = 300;
    fireEvent.scroll(row);
    expect(row.dataset.more).toBe("before");
  });

  it("shows nothing at its edges where all of it fits", () => {
    show("profile");
    expect(screen.getByTestId("row").dataset.more).toBe("none");
  });
});
