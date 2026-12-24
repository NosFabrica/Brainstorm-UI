// @vitest-environment jsdom
import { afterEach, expect, it } from "vitest";
import { demoDisplayRequested, forgetDemoDisplay } from "./demoDisplay";

afterEach(() => {
  window.history.replaceState(null, "", "/");
  localStorage.clear();
});

it("is off without the link, on and remembered with it, and off again once dismissed", () => {
  expect(demoDisplayRequested()).toBe(false);
  window.history.replaceState(null, "", "/?demo=display");
  expect(demoDisplayRequested()).toBe(true);
  window.history.replaceState(null, "", "/");
  expect(demoDisplayRequested()).toBe(true);
  forgetDemoDisplay();
  expect(demoDisplayRequested()).toBe(false);
});
