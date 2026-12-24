// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import { closePlayer, toggleTrack } from "@/lib/audioPlayer";
import { CHUNK_RELOAD_FLAG } from "@/lib/lazyWithReload";

/** The bar's code out of reach: offline, or gone in a deploy since the page loaded. */
const net = vi.hoisted(() => ({ down: true, asked: 0 }));
vi.mock("./NowPlayingBar", () => ({
  get NowPlayingBar() {
    net.asked++;
    if (net.down) throw new Error("Failed to fetch dynamically imported module");
    return () => <div data-testid="bar" />;
  },
}));
import { NowPlaying } from "./NowPlaying";

const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 20))));
const play = async (id: string) => {
  act(() => toggleTrack(id, `https://cdn/${id}.mp3`, { title: id }));
  await settle();
};
beforeEach(() => {
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  sessionStorage.clear();
});
afterEach(() => vi.restoreAllMocks());

it("never reloads or blanks the page for a bar it can't fetch, and asks again at the next play", async () => {
  // A page that reloaded for missing code moments ago: failing again throws (lib/lazyWithReload).
  const justReloaded = String(Date.now());
  sessionStorage.setItem(CHUNK_RELOAD_FLAG, justReloaded);
  render(
    <>
      <p>the page</p>
      <NowPlaying />
    </>,
  );
  await play("t1");
  expect(screen.getByText("the page")).toBeInTheDocument();
  expect(net.asked).toBe(1);
  sessionStorage.clear();
  act(() => closePlayer());
  await play("t2");
  // The flag is set just before a reload.
  expect(sessionStorage.getItem(CHUNK_RELOAD_FLAG)).toBeNull();
  expect(net.asked).toBe(2);
  net.down = false;
  await play("t3");
  expect(screen.getByTestId("bar")).toBeInTheDocument();
});
