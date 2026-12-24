// @vitest-environment jsdom
/** Back and Forward open a page where it was left; a new navigation opens at the top. */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { __resetScrollRestore, placeScroll, trackScroll } from "./scrollRestore";

let y = 0;
let height = 5000;
let stopTracking: () => void;
let stopPlacing: () => void = () => {};

const drawn = () => {
  stopPlacing();
  stopPlacing = placeScroll();
};
/** What wouter's navigate does: the entry, then the event it announces it with, then the new page. */
const go = (path: string, how: "pushState" | "replaceState" = "pushState") => {
  window.history[how](null, "", path);
  window.dispatchEvent(new Event(how));
  drawn();
};
const back = (state: unknown, path: string) => {
  window.history.replaceState(state, "", path);
  window.dispatchEvent(new PopStateEvent("popstate"));
  drawn();
};
const frames = (ms: number) => vi.advanceTimersByTime(ms);

beforeEach(() => {
  vi.useFakeTimers();
  __resetScrollRestore();
  y = 0;
  height = 5000;
  window.history.replaceState(null, "", "/network");
  vi.stubGlobal("innerHeight", 800);
  Object.defineProperty(window, "scrollY", { configurable: true, get: () => y });
  Object.defineProperty(document.documentElement, "scrollHeight", { configurable: true, get: () => height });
  // A browser's: never past the end of the page.
  vi.stubGlobal("scrollTo", (to: { top: number }) => (y = Math.min(to.top, Math.max(0, height - 800))));
  stopTracking = trackScroll();
});
afterEach(() => {
  stopPlacing();
  stopTracking();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("opens a new page at its top, and goes back to where the last was left", () => {
  y = 1200;
  const list = window.history.state;
  go("/p/npub1");
  expect(y).toBe(0);
  frames(100);
  back(list, "/network");
  expect(y).toBe(1200);
});

it("waits for a page still growing", () => {
  y = 3000;
  const list = window.history.state;
  go("/p/npub1");
  height = 900;
  back(list, "/network");
  frames(300);
  expect(y).toBe(0);
  height = 5000;
  frames(50);
  expect(y).toBe(3000);
});

it("lets go of a page that stays short, and of one the reader has begun to scroll", () => {
  y = 3000;
  const list = window.history.state;
  go("/p/npub1");
  height = 900;
  back(list, "/network");
  frames(1500);
  height = 5000;
  frames(500);
  expect(y).toBe(0);

  y = 3000;
  go("/p/npub1");
  height = 900;
  back(list, "/network");
  window.dispatchEvent(new Event("wheel"));
  y = 40;
  height = 5000;
  frames(500);
  expect(y).toBe(40);
});

it("knows a page by its entry though it rewrote its own address, and a redirect as another", () => {
  y = 1200;
  window.history.replaceState({}, "", "/network?group=muting");
  window.dispatchEvent(new Event("replaceState"));
  const list = window.history.state;
  go("/p/old");
  y = 500;
  go("/p/npub1", "replaceState");
  expect(y).toBe(0);
  back(list, "/network?group=muting");
  expect(y).toBe(1200);
});

it("leaves the search results to place themselves", () => {
  go("/?q=trams");
  y = 900;
  const results = window.history.state;
  go("/p/npub1");
  back(results, "/?q=trams");
  expect(y).toBe(0);
});

it.each([null, "pointerdown", "keydown"])(
  "remembers where a page was left before it had grown back (left by %s)",
  (by) => {
    y = 1200;
    const list = window.history.state;
    go("/p/npub1");
    const person = window.history.state;
    height = 900;
    back(list, "/network");
    frames(200);
    if (by) window.dispatchEvent(new Event(by));
    back(person, "/p/npub1");
    height = 5000;
    back(list, "/network");
    expect(y).toBe(1200);
  },
);

it("but not once the reader has settled at its top", () => {
  y = 1200;
  const list = window.history.state;
  go("/p/npub1");
  height = 900;
  back(list, "/network");
  frames(5000);
  go("/p/npub2");
  height = 5000;
  back(list, "/network");
  expect(y).toBe(0);
});
