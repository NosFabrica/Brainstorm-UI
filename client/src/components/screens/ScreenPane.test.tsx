import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

const { runScreen } = vi.hoisted(() => ({ runScreen: vi.fn() }));
vi.mock("@/services/assistant/screens", () => ({ runScreen }));

import { keptScreens } from "@/lib/assistant/screens/kept";
import type { Control, ScreenRun } from "@/lib/assistant/screens/view";
import { ProgramFailed } from "@/lib/assistant/screens/screens";
import { ScreenPane } from "./ScreenPane";

const ME = "e".repeat(64);
const source = { id: "screen-1", title: "Mine", code: "show.text('x')", values: { replies: false } };
const run: ScreenRun = {
  blocks: [
    { type: "text", text: "<b>Ranked</b>" },
    {
      type: "tabs",
      tabs: [
        { title: "Hot", blocks: [{ type: "stats", items: [{ label: "Posts", value: "12" }] }] },
        { title: "New", blocks: [] },
      ],
    },
  ],
  controls: [{ type: "toggle", name: "replies", label: "With replies", start: false, value: false }],
  posts: [],
  names: {},
  logs: [],
  at: 1,
};

describe("a screen", () => {
  beforeEach(() => {
    localStorage.clear();
    runScreen.mockReset();
  });

  it("shows its words as words, its tabs, and its program when asked", () => {
    render(<ScreenPane me={ME} screen={source} run={run} onRan={() => {}} />);
    expect(screen.getByText("<b>Ranked</b>")).toBeInTheDocument();
    expect(screen.getByText("Posts")).toBeInTheDocument();
    expect(screen.getAllByTestId("screen-tab").map((t) => t.textContent)).toEqual(["Hot", "New"]);
    fireEvent.click(screen.getByTestId("screen-code"));
    expect(screen.getByTestId("code-screen")).toHaveTextContent("show.text('x')");
  });

  it("runs again with its controls as they were set, asking no model", async () => {
    runScreen.mockResolvedValue({ ...run, controls: [{ ...run.controls[0], value: true } as Control] });
    const onRan = vi.fn();
    render(<ScreenPane me={ME} screen={source} run={run} onRan={onRan} />);
    fireEvent.click(screen.getByRole("switch", { name: "With replies" }));
    fireEvent.click(screen.getByTestId("screen-run"));
    await waitFor(() => expect(onRan).toHaveBeenCalledWith(expect.anything(), { replies: true }));
    expect(runScreen.mock.calls[0].slice(0, 2)).toEqual([{ code: source.code, values: { replies: true } }, ME]);
  });

  it("says why it failed", async () => {
    runScreen.mockRejectedValue(new Error("no relay answered"));
    render(<ScreenPane me={ME} screen={source} run={null} onRan={() => {}} autoRun />);
    expect(await screen.findByTestId("screen-error")).toHaveTextContent("no relay answered");
  });

  it("keeps what was changed while it ran", async () => {
    let done = (_: ScreenRun) => {};
    runScreen.mockReturnValue(new Promise<ScreenRun>((r) => (done = r)));
    const onRan = vi.fn();
    render(<ScreenPane me={ME} screen={source} run={run} onRan={onRan} />);
    fireEvent.click(screen.getByTestId("screen-run"));
    fireEvent.click(screen.getByRole("switch", { name: "With replies" }));
    done(run);
    await waitFor(() => expect(onRan).toHaveBeenCalled());
    expect(screen.getByRole("switch", { name: "With replies" })).toBeChecked();
  });

  it("has its controls where it failed before it showed anything, to put right the value that did it", async () => {
    runScreen.mockRejectedValue(new ProgramFailed("boom", 1, [], [{ ...run.controls[0], value: true } as Control]));
    render(<ScreenPane me={ME} screen={source} run={null} onRan={() => {}} autoRun />);
    fireEvent.click(await screen.findByRole("switch", { name: "With replies" }));
    fireEvent.click(screen.getByTestId("screen-run"));
    expect(runScreen.mock.calls[1][0].values).toEqual({ replies: true });
  });

  it("is kept for the account, and stopped once it is off screen", async () => {
    runScreen.mockReturnValue(new Promise(() => {}));
    const { unmount } = render(<ScreenPane me={ME} screen={source} run={run} onRan={() => {}} />);
    fireEvent.click(screen.getByTestId("screen-keep"));
    expect(screen.getByTestId("screen-keep")).toHaveTextContent("Kept");
    expect(keptScreens(ME)).toMatchObject([source]);
    fireEvent.click(screen.getByTestId("screen-run"));
    unmount();
    expect(runScreen.mock.calls[0][2].aborted).toBe(true);
  });
});
