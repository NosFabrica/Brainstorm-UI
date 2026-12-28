// @vitest-environment jsdom
/** A link's page and data are fetched as someone reaches for it, and for nothing they merely scroll past. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ConnectionSpeed } from "@/lib/connection";
import { watchLinkIntent } from "./linkIntent";

const event = { preload: vi.fn(async () => {}) };
const network = { preload: vi.fn(async () => {}) };
const warmData = vi.fn();
let speed: ConnectionSpeed = "normal";
let stop: () => void;

const pointer = (el: Element, type: string, pointerType = "mouse", relatedTarget: Element | null = null) => {
  const e = new MouseEvent(type, { bubbles: true, relatedTarget });
  Object.defineProperty(e, "pointerType", { value: pointerType });
  el.dispatchEvent(e);
};
const at = (id: string) => document.getElementById(id)!;

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  speed = "normal";
  document.body.innerHTML = `
    <a id="post" href="/e/note1abc"><b id="inner">gm</b></a>
    <a id="other" href="/e/note1xyz">gn</a>
    <a id="away" href="https://example.com/e/note1abc">out</a>
    <a id="tab" href="/e/note1abc" target="_blank">new tab</a>
    <a id="here" href="#top">here</a>
    <button id="nav" data-to="/network">Network</button>`;
  stop = watchLinkIntent({
    pages: [
      [/^\/e\//, event],
      [/^\/network$/, network],
    ],
    warmData,
    speed: () => speed,
  });
});
afterEach(() => {
  stop();
  vi.useRealTimers();
});

describe("a mouse", () => {
  it("fetches a link it rests on, once, whatever part of it", () => {
    pointer(at("inner"), "pointerover");
    vi.advanceTimersByTime(149);
    expect(event.preload).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(event.preload).toHaveBeenCalledOnce();
    expect(warmData).toHaveBeenCalledExactlyOnceWith("/e/note1abc");
    pointer(at("post"), "pointerdown");
    pointer(at("post"), "pointerover");
    vi.advanceTimersByTime(500);
    expect(warmData).toHaveBeenCalledOnce();
  });

  it("fetches nothing it passes over", () => {
    pointer(at("post"), "pointerover");
    vi.advanceTimersByTime(100);
    pointer(at("post"), "pointerout", "mouse", at("other"));
    pointer(at("other"), "pointerover");
    vi.advanceTimersByTime(150);
    expect(warmData).toHaveBeenCalledExactlyOnceWith("/e/note1xyz");
  });

  it("isn't done with a link by moving between its parts", () => {
    pointer(at("post"), "pointerover");
    pointer(at("post"), "pointerout", "mouse", at("inner"));
    vi.advanceTimersByTime(150);
    expect(warmData).toHaveBeenCalledOnce();
  });

  it("leaves alone another site, another tab and this very page", () => {
    for (const id of ["away", "tab", "here"]) {
      pointer(at(id), "pointerover");
      vi.advanceTimersByTime(200);
      pointer(at(id), "pointerdown");
    }
    expect(event.preload).not.toHaveBeenCalled();
    expect(warmData).not.toHaveBeenCalled();
  });
});

describe("a finger", () => {
  it("fetches a link it presses, a moment in", () => {
    pointer(at("post"), "pointerover", "touch");
    pointer(at("post"), "pointerdown", "touch");
    vi.advanceTimersByTime(59);
    expect(warmData).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(warmData).toHaveBeenCalledExactlyOnceWith("/e/note1abc");
  });

  it.each(["pointercancel", "scroll"])("fetches nothing where the press becomes a scroll (%s)", (type) => {
    pointer(at("post"), "pointerdown", "touch");
    at("post").dispatchEvent(new Event(type, { bubbles: true }));
    vi.advanceTimersByTime(200);
    expect(event.preload).not.toHaveBeenCalled();
    expect(warmData).not.toHaveBeenCalled();
  });
});

describe("a navigation button", () => {
  it("fetches its page's code the moment it is reached for, and no data", () => {
    pointer(at("nav"), "pointerover");
    expect(network.preload).toHaveBeenCalledOnce();
    expect(warmData).not.toHaveBeenCalled();
  });
});

it("fetches nothing on Data Saver or a slow connection", () => {
  for (const slow of ["slow", "very-slow"] as const) {
    speed = slow;
    pointer(at("nav"), "pointerdown");
    pointer(at("post"), "pointerdown");
  }
  expect(network.preload).not.toHaveBeenCalled();
  expect(warmData).not.toHaveBeenCalled();
});

it("hears nothing once stopped", () => {
  pointer(at("post"), "pointerover");
  stop();
  vi.advanceTimersByTime(200);
  pointer(at("nav"), "pointerdown");
  expect(event.preload).not.toHaveBeenCalled();
  expect(network.preload).not.toHaveBeenCalled();
});
