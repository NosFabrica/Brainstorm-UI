import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ saved: false, pressed: [] as object[], on: true }));
vi.mock("@/config/featureFlags", () => ({
  FEATURES: {
    get savedSearches() {
      return state.on;
    },
  },
}));
vi.mock("@/hooks/useSavedSearches", () => ({
  useSaveSearch: (search: object) => ({
    saved: state.saved,
    busy: false,
    toggle: () => state.pressed.push(search),
  }),
}));
import { SaveSearch } from "./SaveSearch";

beforeEach(() => Object.assign(state, { saved: false, pressed: [], on: true }));

describe("saving a search from where it was run", () => {
  it("saves its words and tab, and says whether it is saved", () => {
    const { rerender } = render(<SaveSearch query="honey sort:rank" tab="shop" />);
    const button = screen.getByRole("button", { name: "Save this search to your dashboard" });
    expect(button).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(button);
    expect(state.pressed).toEqual([{ query: "honey", tab: "shop" }]);
    state.saved = true;
    rerender(<SaveSearch query="honey" tab="shop" />);
    expect(screen.getByRole("button")).toHaveAttribute("aria-pressed", "true");
  });

  it("isn't there where there is no search to keep, or where it is switched off", () => {
    const { container, rerender } = render(<SaveSearch query="ana" tab="people" />);
    expect(container).toBeEmptyDOMElement();
    rerender(<SaveSearch query="" tab="all" />);
    expect(container).toBeEmptyDOMElement();
    state.on = false;
    rerender(<SaveSearch query="honey" tab="all" />);
    expect(container).toBeEmptyDOMElement();
  });
});
