// @vitest-environment jsdom
/**
 * One ledger for what occupies the bottom of the window — the phone tab bar,
 * the now-playing bar — so pages get room under all of it and every floating,
 * bottom-anchored thing (back to top, the scoring pill) sits above the stack
 * instead of on it.
 */
import { afterEach, describe, expect, it } from "vitest";
import {
  bottomChromeTotal,
  cornerDock,
  offerCornerDock,
  registerBottomChrome,
  registerCornerChrome,
  stepTabBarAside,
  tabBarAside,
  watchTabBarAside,
  watchCornerDock,
  __resetBottomChrome,
} from "./bottomChrome";

const root = () => document.documentElement.style;

describe("bottomChrome — the stack of things at the bottom of the window", () => {
  afterEach(() => __resetBottomChrome());

  it("publishes each part and the total, and pads the page by the total", () => {
    // jsdom re-serialises calc(), so the total is read back from the ledger and
    // the CSS variables are checked for presence and parts.
    const offTab = registerBottomChrome("tabbar", "calc(4rem + env(safe-area-inset-bottom))");
    expect(root().getPropertyValue("--bs-chrome-tabbar")).toContain("4rem");
    expect(bottomChromeTotal()).toBe("calc(0px + calc(4rem + env(safe-area-inset-bottom)))");
    const offPlayer = registerBottomChrome("player", "56px");
    expect(root().getPropertyValue("--bs-chrome-player")).toBe("56px");
    expect(bottomChromeTotal()).toBe("calc(0px + calc(4rem + env(safe-area-inset-bottom)) + 56px)");
    expect(root().getPropertyValue("--bs-bottom-chrome")).toContain("56px");
    expect(document.body.style.paddingBottom).toContain("56px");
    offPlayer();
    expect(root().getPropertyValue("--bs-chrome-player")).toBe("");
    expect(bottomChromeTotal()).toBe("calc(0px + calc(4rem + env(safe-area-inset-bottom)))");
    expect(root().getPropertyValue("--bs-bottom-chrome")).not.toContain("56px");
    offTab();
    expect(bottomChromeTotal()).toBe("");
    expect(root().getPropertyValue("--bs-bottom-chrome")).toBe("");
    expect(document.body.style.paddingBottom).toBe("");
  });

  it("says how much of the corner is taken, apart from the stack: only what floats there moves for it", () => {
    // A button that floats in the bottom corner on every page. What is anchored across the foot
    // (a bar, the page's own padding) has nothing to make room for.
    const off = registerCornerChrome("3.5rem");
    expect(root().getPropertyValue("--bs-corner-chrome")).toBe("3.5rem");
    expect(bottomChromeTotal()).toBe("");
    expect(document.body.style.paddingBottom).toBe("");
    off();
    expect(root().getPropertyValue("--bs-corner-chrome")).toBe("");
  });

  it("leaves the corner to whoever took it last", () => {
    const first = registerCornerChrome("3.5rem");
    registerCornerChrome("4rem");
    first();
    expect(root().getPropertyValue("--bs-corner-chrome")).toBe("4rem");
  });

  it("lets a page offer the corner's button a place of its own, and says so to whoever is watching", () => {
    // A page that fills the window with something to read has no corner to spare: the button
    // would stand over the text. The page offers a place in its own bar and the button goes there.
    const place = document.createElement("span");
    let told = 0;
    const unwatch = watchCornerDock(() => told++);
    expect(cornerDock()).toBeNull();
    const withdraw = offerCornerDock(place);
    expect(cornerDock()).toBe(place);
    expect(told).toBe(1);
    withdraw();
    expect(cornerDock()).toBeNull();
    expect(told).toBe(2);
    unwatch();
    offerCornerDock(place)();
    expect(told).toBe(2);
  });

  it("leaves the dock to the page that offered last", () => {
    const first = document.createElement("span");
    const second = document.createElement("span");
    const withdrawFirst = offerCornerDock(first);
    offerCornerDock(second);
    withdrawFirst();
    expect(cornerDock()).toBe(second);
  });

  it("re-registering a key replaces its height", () => {
    registerBottomChrome("player", "56px");
    registerBottomChrome("player", "64px");
    expect(bottomChromeTotal()).toBe("calc(0px + 64px)");
  });

  it("lets the tab bar step aside for a page being read, without moving the page", () => {
    registerBottomChrome("tabbar", "64px");
    const padded = document.body.style.paddingBottom;
    let told = 0;
    const off = watchTabBarAside(() => told++);
    const back = stepTabBarAside();
    expect(tabBarAside()).toBe(true);
    expect(root().getPropertyValue("--bs-aside")).toContain("--bs-chrome-tabbar");
    expect(document.body.style.paddingBottom).toBe(padded);
    back();
    back();
    expect(tabBarAside()).toBe(false);
    expect(root().getPropertyValue("--bs-aside")).toBe("");
    expect(told).toBe(2);
    off();
  });
});
