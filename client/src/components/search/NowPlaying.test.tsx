// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import { closePlayer, toggleTrack } from "@/lib/audioPlayer";

const fetched = vi.fn();
vi.mock("./NowPlayingBar", () => {
  fetched();
  return { NowPlayingBar: () => <div data-testid="bar" /> };
});
import { NowPlaying } from "./NowPlaying";

beforeEach(() => {
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
  act(() => closePlayer());
});
afterEach(() => vi.restoreAllMocks());

it("fetches the bar when something first plays, and keeps it after", async () => {
  render(<NowPlaying />);
  expect(screen.queryByTestId("bar")).toBeNull();
  expect(fetched).not.toHaveBeenCalled();
  act(() => toggleTrack("t1", "https://cdn/a.mp3", { title: "Two Ships" }));
  expect(await screen.findByTestId("bar")).toBeInTheDocument();
  act(() => closePlayer());
  expect(screen.getByTestId("bar")).toBeInTheDocument();
});
