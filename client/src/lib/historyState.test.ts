// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cameFrom,
  hasHopped,
  historyDepth,
  installHistory,
  markHopped,
  openOverlay,
  readView,
  stepBack,
  writeView,
} from "./historyState";

let uninstall: () => void;
const here = () => window.location.pathname + window.location.search;
/** jsdom, like a browser, travels a task later. */
const settle = () => new Promise((r) => setTimeout(r, 90));
const back = async () => {
  // eslint-disable-next-line no-restricted-syntax -- the reader's Back
  window.history.back();
  await settle();
};

beforeEach(() => {
  window.history.pushState(null, "", "/start");
  uninstall = installHistory();
});
afterEach(() => uninstall());

describe("entries", () => {
  it("counts the in-app entries behind this one, whatever else the tab has visited", async () => {
    expect(window.history.length).toBeGreaterThan(1);
    expect(historyDepth()).toBe(0);
    window.history.pushState({}, "", "/a");
    window.history.pushState({}, "", "/b");
    expect(historyDepth()).toBe(2);
    await back();
    expect(historyDepth()).toBe(1);
    // A push after going back adds nothing to history.length, and still counts.
    window.history.pushState({}, "", "/c");
    expect(historyDepth()).toBe(2);
  });

  it("keeps a redirect as deep as the entry it replaced", () => {
    window.history.pushState({}, "", "/p/npub1");
    window.history.replaceState(null, "", "/e/nevent1");
    expect(historyDepth()).toBe(1);
  });

  it("knows the address a page was opened from", () => {
    expect(cameFrom()).toBeNull();
    window.history.pushState({}, "", "/messages/ada");
    expect(cameFrom()).toBe("/start");
  });

  it("marks a hop on the entry, not the session", async () => {
    markHopped();
    expect(hasHopped()).toBe(true);
    window.history.pushState({}, "", "/p/npub1");
    expect(hasHopped()).toBe(false);
    await back();
    expect(hasHopped()).toBe(true);
  });
});

describe("a page's state on its entry", () => {
  it("is there on Back, follows a change of tab, and stays off other pages", async () => {
    writeView("sort", "az");
    window.history.pushState({}, "", "/start?tab=two");
    expect(readView("sort")).toBe("az");
    writeView("sort", "new");
    window.history.pushState({}, "", "/other");
    expect(readView("sort")).toBeUndefined();
    await back();
    expect(readView("sort")).toBe("new");
    await back();
    expect(readView("sort")).toBe("az");
  });
});

describe("something open over the page", () => {
  /** An overlay as a component has it: closing it also takes it off the page. */
  const open = () => {
    let gone = () => {};
    const close = vi.fn(() => gone());
    gone = openOverlay(close);
    return { close, shut: () => gone() };
  };

  it("is what Back closes, leaving the page where it was", async () => {
    window.history.pushState({}, "", "/page");
    const dialog = open();
    await settle();
    await back();
    expect(dialog.close).toHaveBeenCalledOnce();
    expect(here()).toBe("/page");
    await back();
    expect(here()).toBe("/start");
  });

  it("closed any other way, leaves no step behind", async () => {
    window.history.pushState({}, "", "/page");
    const dialog = open();
    await settle();
    dialog.shut();
    await settle();
    await back();
    expect(here()).toBe("/start");
    expect(dialog.close).not.toHaveBeenCalled();
  });

  it("closes one at a time, topmost first", async () => {
    const lower = open();
    const upper = open();
    await settle();
    await back();
    expect(upper.close).toHaveBeenCalledOnce();
    expect(lower.close).not.toHaveBeenCalled();
    await back();
    expect(lower.close).toHaveBeenCalledOnce();
    expect(here()).toBe("/start");
  });

  it("gives its entry to a page opened from it", async () => {
    const menu = open();
    await settle();
    menu.shut();
    window.history.pushState({}, "", "/chosen");
    await settle();
    expect(here()).toBe("/chosen");
    expect(historyDepth()).toBe(1);
    await back();
    expect(here()).toBe("/start");
  });

  it("holds a navigation asked for while the closed entry is being stepped over", async () => {
    const menu = open();
    await settle();
    menu.shut();
    await new Promise((r) => setTimeout(r, 0));
    window.history.pushState({}, "", "/chosen");
    await settle();
    expect(here()).toBe("/chosen");
    await back();
    expect(here()).toBe("/start");
  });

  it("takes the page with it when it replaces the page: signing in from a dialog", async () => {
    window.history.pushState({}, "", "/login");
    const form = open();
    await settle();
    window.history.replaceState({}, "", "/dashboard");
    form.shut();
    await settle();
    expect(here()).toBe("/dashboard");
    await back();
    expect(here()).toBe("/start");
  });

  it("keeps what the page noted while it was open", async () => {
    const sheet = open();
    await settle();
    writeView("filter", "verified");
    sheet.shut();
    await settle();
    expect(readView("filter")).toBe("verified");
  });

  it("stays when it refuses to close, and Back asks again", async () => {
    window.history.pushState({}, "", "/page");
    const close = vi.fn();
    const release = openOverlay(close);
    await settle();
    await back();
    await settle();
    await back();
    expect(close).toHaveBeenCalledTimes(2);
    expect(here()).toBe("/page");
    release();
  });

  it("is stepped over by the app's own Back button", async () => {
    window.history.pushState({}, "", "/page");
    open();
    await settle();
    stepBack();
    await settle();
    expect(here()).toBe("/start");
  });
});
