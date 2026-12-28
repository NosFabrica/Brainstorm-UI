import { useState } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { installHistory, stepBack } from "@/lib/historyState";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { UpLink } from "@/components/UpLink";
import { useBackSteps } from "./useBackToClose";
import { useEntryState } from "./useEntryState";
import { useUrlParam } from "./useUrlParam";

let uninstall: () => void;
const settle = () => act(() => new Promise((r) => setTimeout(r, 90)));
const back = async () => {
  // Act holds React's updates until it ends, and a dialog still open 50ms after Back asked it
  // to close counts as one that refused: so a short act, then the wait.
  await act(async () => {
    // eslint-disable-next-line no-restricted-syntax -- the reader's Back
    window.history.back();
    await new Promise((r) => setTimeout(r, 20));
  });
  await settle();
};
const here = () => window.location.pathname + window.location.search;

beforeEach(() => {
  window.history.pushState(null, "", "/before");
  uninstall = installHistory();
  window.history.pushState(null, "", "/page?keep=1");
});
afterEach(() => {
  cleanup();
  uninstall();
  window.history.replaceState(null, "", "/");
});

it("useUrlParam: a tab is a step Back undoes, and leaves the rest of the address alone", async () => {
  const { result } = renderHook(() => useUrlParam("tab", ["one", "two"], "one"));
  act(() => result.current[1]("two"));
  expect(result.current[0]).toBe("two");
  expect(here()).toBe("/page?keep=1&tab=two");
  // Pressing the open tab adds nothing.
  act(() => result.current[1]("two"));
  await back();
  expect(result.current[0]).toBe("one");
  expect(here()).toBe("/page?keep=1");
});

it("useEntryState: found as it was left on the way back, fresh on a new visit", async () => {
  const use = () => useEntryState("test.sort", "new");
  const first = renderHook(use);
  act(() => first.result.current[1]("az"));
  first.unmount();
  act(() => window.history.pushState(null, "", "/elsewhere"));
  expect(renderHook(use).result.current[0]).toBe("new");
  cleanup();
  await back();
  expect(renderHook(use).result.current[0]).toBe("az");
});

it("useEntryState: one page drawn for two addresses keeps a value for each", async () => {
  const { result } = renderHook(() => useEntryState("test.sort", "new"));
  act(() => result.current[1]("az"));
  act(() => window.history.pushState(null, "", "/page?keep=1&tab=two"));
  expect(result.current[0]).toBe("az");
  act(() => window.history.pushState(null, "", "/another"));
  expect(result.current[0]).toBe("new");
  await back();
  expect(result.current[0]).toBe("az");
});

it("a Dialog closes on Back and stays on its page", async () => {
  render(
    <Dialog>
      <DialogTrigger>Open</DialogTrigger>
      <DialogContent>
        <DialogTitle>Hello</DialogTitle>
        <DialogDescription>There</DialogDescription>
      </DialogContent>
    </Dialog>,
  );
  fireEvent.click(screen.getByText("Open"));
  expect(screen.getByRole("dialog")).toBeInTheDocument();
  await settle();
  await back();
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(here()).toBe("/page?keep=1");
});

it("useBackSteps: goes back through a wizard before leaving the page", async () => {
  const { result } = renderHook(() => {
    const [step, setStep] = useState(2);
    useBackSteps(step, () => setStep((n) => n - 1));
    return step;
  });
  await settle();
  await back();
  expect(result.current).toBe(1);
  await back();
  expect(result.current).toBe(0);
  expect(here()).toBe("/page?keep=1");
  await back();
  expect(here()).toBe("/before");
});

it("UpLink: steps back to the page it names when that is where the reader came from", async () => {
  render(<UpLink href="/before">Up</UpLink>);
  fireEvent.click(screen.getByText("Up"));
  await settle();
  expect(here()).toBe("/before");
  expect(window.history.state.bsDepth).toBe(0);
});

it("UpLink: otherwise takes this page's place, so Back never returns to it", async () => {
  render(<UpLink href="/list">Up</UpLink>);
  fireEvent.click(screen.getByText("Up"));
  expect(here()).toBe("/list");
  await back();
  expect(here()).toBe("/before");
});

it("a page's own way back, taken from a dialog that closes as it goes, takes one step", async () => {
  window.history.pushState(null, "", "/child");
  const { result, unmount } = renderHook(() => useBackSteps(1, () => {}));
  void result;
  await settle();
  act(() => stepBack());
  unmount();
  await settle();
  await settle();
  expect(here()).toBe("/page?keep=1");
});

it("closing what is open over a page is no news to the page", async () => {
  const heard = vi.fn();
  window.addEventListener("popstate", heard);
  const { unmount } = renderHook(() => useBackSteps(1, () => {}));
  await settle();
  unmount();
  await settle();
  window.removeEventListener("popstate", heard);
  expect(here()).toBe("/page?keep=1");
  expect(heard).not.toHaveBeenCalled();
});

it("useEntryState: a page that opened on a kept value starts the next address afresh", async () => {
  const use = () => useEntryState("test.sort", "new");
  const first = renderHook(use);
  act(() => first.result.current[1]("az"));
  first.unmount();
  const again = renderHook(use);
  expect(again.result.current[0]).toBe("az");
  act(() => window.history.pushState(null, "", "/another"));
  expect(again.result.current[0]).toBe("new");
});

it("useEntryState: typing in a filter writes nothing to history", () => {
  const { result } = renderHook(() => useEntryState("test.query", ""));
  const wrote = vi.fn();
  window.addEventListener("replaceState", wrote);
  for (const text of ["b", "bi", "bit"]) act(() => result.current[1](text));
  window.removeEventListener("replaceState", wrote);
  expect(wrote).not.toHaveBeenCalled();
});
