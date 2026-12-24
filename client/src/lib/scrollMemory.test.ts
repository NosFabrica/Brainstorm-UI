// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { isRestoringScroll, rememberScroll, restoreScroll } from "./scrollMemory";

let height = 0;
const frame = () => new Promise((r) => setTimeout(r, 40));
let grew: () => void = () => {};

beforeEach(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(cb: () => void) {
        grew = cb;
      }
      observe() {}
      disconnect() {
        grew = () => {};
      }
    },
  );
  Object.defineProperty(document.documentElement, "scrollHeight", { configurable: true, get: () => height });
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  vi.stubGlobal("scrollY", 1500);
  rememberScroll("list");
});
afterEach(() => {
  window.dispatchEvent(new Event("wheel"));
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("waits for the page to be tall enough, then puts the reader back", async () => {
  height = 800;
  restoreScroll("list");
  await frame();
  expect(window.scrollTo).not.toHaveBeenCalled();
  expect(isRestoringScroll()).toBe(true);
  height = 4000;
  grew();
  await frame();
  expect(window.scrollTo).toHaveBeenLastCalledWith(expect.objectContaining({ top: 1500 }));
  expect(isRestoringScroll()).toBe(false);
});

it("gives up as soon as the reader scrolls for themselves", async () => {
  height = 800;
  restoreScroll("list");
  await frame();
  window.dispatchEvent(new Event("wheel"));
  height = 4000;
  grew();
  await frame();
  expect(window.scrollTo).not.toHaveBeenCalled();
});

it("does nothing for an entry never scrolled", () => {
  restoreScroll("new");
  expect(isRestoringScroll()).toBe(false);
});
