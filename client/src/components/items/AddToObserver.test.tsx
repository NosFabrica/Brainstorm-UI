// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, screen } from "@testing-library/react";
import { renderWithProviders } from "@/test/utils";
import type { TaskTags } from "@/lib/scheduledTasks";
import { emptyObserverSchedule } from "@/lib/frontPage/observerSchedule";
import { observerList, withObserverList, withObserverMasthead } from "@/lib/frontPage/readerSettings";

const state = vi.hoisted(() => ({
  reader: "a".repeat(64) as string | null,
  schedule: { status: "none" } as { status: string; doc?: unknown },
  reveal: vi.fn(),
  opened: vi.fn(),
  update: vi.fn(),
}));
vi.mock("@/hooks/useActiveAccountDisplay", () => ({
  useActiveAccountDisplay: () => (state.reader ? { pubkey: state.reader, isAdmin: false } : null),
}));
vi.mock("@/hooks/useObserverSchedule", () => ({
  useObserverSchedule: (opts: unknown) => {
    state.opened(opts);
    return { ...state.schedule, reveal: state.reveal };
  },
}));
vi.mock("@/services/observerSchedule", () => ({ updateObserverSchedule: state.update }));

import { AddToObserver } from "./AddToObserver";

const doc = (teams: string[], name: string | null = "The Daily Me") =>
  withObserverMasthead(withObserverList(emptyObserverSchedule(), "teams", teams), name);
/** The service, taking every edit: `held` is what the relays have. */
const saves = (held: TaskTags) =>
  state.update.mockImplementation(async (change: (d: TaskTags) => TaskTags) => ({ success: true, doc: change(held) }));
const press = async (name: string | RegExp) => {
  await act(async () => fireEvent.click(screen.getByRole("button", { name })));
};

beforeEach(() => {
  state.reader = "a".repeat(64);
  state.schedule = { status: "none" };
  state.reveal.mockReset();
  state.update.mockReset();
});

describe("Add to my Observer", () => {
  it("names the reader's paper, adds the team to it and says so", async () => {
    const held = doc(["Chicago Bulls"]);
    state.schedule = { status: "ready", doc: held };
    saves(held);
    renderWithProviders(<AddToObserver team="Benfica" />);
    await press("Add to The Daily Me");
    const [change, opts] = state.update.mock.calls[0];
    expect(observerList(change(held), "teams")).toEqual(["Chicago Bulls", "Benfica"]);
    // Only ever a change to a paper they have: never a reason to make one.
    expect(opts).toEqual({ existingOnly: true });
    expect(screen.getByRole("status")).toHaveTextContent("In The Daily Me");
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByRole("link", { name: "Your paper" })).toHaveAttribute("href", "/front-page");
  });

  it("a paper with no name of its own is the reader's Observer", () => {
    state.schedule = { status: "ready", doc: doc([], null) };
    renderWithProviders(<AddToObserver team="Benfica" />);
    expect(screen.getByRole("button", { name: "Add to my Observer" })).toBeEnabled();
  });

  it("says when it is there already, and offers nothing to press", () => {
    state.schedule = { status: "ready", doc: doc(["benfica"]) };
    renderWithProviders(<AddToObserver team="Benfica" />);
    expect(screen.getByRole("status")).toHaveTextContent("In The Daily Me");
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("with five already, says so and where to make room", () => {
    state.schedule = { status: "ready", doc: doc(["A", "B", "C", "D", "E"]) };
    renderWithProviders(<AddToObserver team="Benfica" />);
    expect(screen.getByRole("status")).toHaveTextContent("The Daily Me follows five teams already.");
    expect(screen.getByRole("link", { name: "Make room" })).toHaveAttribute("href", "/front-page");
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("a locked paper isn't opened until it's pressed, and may turn out to have it, or no room", async () => {
    state.schedule = { status: "locked" };
    saves(doc(["A", "B", "C", "D", "E"]));
    renderWithProviders(<AddToObserver team="Benfica" />);
    // Opening a team's page asks no signer for the paper.
    expect(state.opened).toHaveBeenLastCalledWith({ mayAsk: false });
    expect(state.reveal).not.toHaveBeenCalled();
    await press("Add to my Observer");
    expect(state.update).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("status")).toHaveTextContent("The Daily Me follows five teams already.");
  });

  it("a save that didn't take says why, and can be pressed again", async () => {
    state.schedule = { status: "ready", doc: doc([]) };
    state.update.mockResolvedValue({ success: false, error: "Only 1 of your 4 write relays answered." });
    renderWithProviders(<AddToObserver team="Benfica" />);
    await press("Add to The Daily Me");
    expect(screen.getByRole("alert")).toHaveTextContent("Only 1 of your 4 write relays answered.");
    expect(screen.getByRole("button", { name: "Add to The Daily Me" })).toBeEnabled();
  });

  it("a declined signature is the reader's own no: nothing is said", async () => {
    state.schedule = { status: "ready", doc: doc([]) };
    state.update.mockResolvedValue({ success: false, cancelled: true, error: "Cancelled" });
    renderWithProviders(<AddToObserver team="Benfica" />);
    await press("Add to The Daily Me");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("a reader with no paper is shown the way to one", () => {
    renderWithProviders(<AddToObserver team="Benfica" />);
    expect(screen.getByRole("link", { name: "Set up my Observer" })).toHaveAttribute("href", "/front-page");
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("shows nothing signed out, while the paper is looked for, or when this account can't read it", () => {
    state.reader = null;
    const { unmount } = renderWithProviders(<AddToObserver team="Benfica" />);
    expect(screen.queryByTestId("add-to-observer")).toBeNull();
    unmount();
    state.reader = "a".repeat(64);
    for (const status of ["loading", "unreadable"]) {
      state.schedule = { status };
      const shown = renderWithProviders(<AddToObserver team="Benfica" />);
      expect(screen.queryByTestId("add-to-observer")).toBeNull();
      shown.unmount();
    }
  });

  it("another team's page starts from its own answer, not the last one's", async () => {
    state.schedule = { status: "locked" };
    saves(doc([]));
    const { rerender } = renderWithProviders(<AddToObserver team="Benfica" />);
    await press("Add to my Observer");
    expect(screen.getByRole("status")).toHaveTextContent("In The Daily Me");
    rerender(<AddToObserver team="Porto" />);
    expect(screen.getByRole("button", { name: "Add to my Observer" })).toBeEnabled();
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
  });
});
