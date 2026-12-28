// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Suspense, lazy } from "react";
import { render, screen, waitFor } from "@testing-library/react";
import app from "../App.tsx?raw";
import { QuietBoundary } from "./QuietBoundary";

beforeEach(() => void vi.spyOn(console, "error").mockImplementation(() => {}));
afterEach(() => vi.restoreAllMocks());

it("draws nothing for a part whose code can't be fetched, and leaves the page beside it", async () => {
  const Gone = lazy(() => Promise.reject(new Error("offline")));
  const onCrash = vi.fn();
  render(
    <>
      <QuietBoundary onCrash={onCrash}>
        <Suspense fallback={null}>
          <Gone />
        </Suspense>
      </QuietBoundary>
      <p>the page</p>
    </>,
  );
  await waitFor(() => expect(onCrash).toHaveBeenCalledOnce());
  expect(screen.getByText("the page")).toBeInTheDocument();
});

it("is around every lazy part App mounts beside its pages", () => {
  const lazyParts = [...app.matchAll(/^const (\w+) = lazyWithReload/gm)].map((m) => m[1]);
  const beside = lazyParts.filter((name) => new RegExp(`^(?!.*<Route).*<${name}\\b`, "m").test(app));
  expect(beside).toContain("PrintJobHost");
  const guarded = [...app.matchAll(/<QuietBoundary>\s*<(\w+)/g)].map((m) => m[1]);
  expect(guarded).toEqual(expect.arrayContaining([...beside, "NowPlaying", "CommandPalette"]));
});
