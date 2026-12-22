// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { followPaper, type PaperRoom } from "./reading";

/** A frame whose paper is 5,000 tall in a window of 800, scrolled by hand. */
function paperFrame() {
  const frame = document.createElement("iframe");
  document.body.append(frame);
  const view = frame.contentWindow! as Window;
  let y = 0;
  Object.defineProperty(view, "scrollY", { configurable: true, get: () => y });
  Object.defineProperty(view, "innerHeight", { configurable: true, value: 800 });
  Object.defineProperty(view.document.documentElement, "scrollHeight", { configurable: true, value: 5000 });
  return { frame, root: view.document.documentElement, to: (next: number) => (y = next) };
}

describe("following a paper as it is read", () => {
  const room: PaperRoom = { top: 104, bottom: 64, bars: 104, foot: 64 };
  let paper: ReturnType<typeof paperFrame>;
  let turns: boolean[];
  let read: number[];
  let follow: ReturnType<typeof followPaper>;
  /** Scrolls by steps a finger makes, each seen. */
  const scroll = (from: number, to: number) => {
    for (let i = 1; i <= 10; i++) {
      paper.to(from + ((to - from) * i) / 10);
      vi.advanceTimersByTime(120);
    }
  };
  beforeEach(() => {
    vi.useFakeTimers();
    paper = paperFrame();
    turns = [];
    read = [];
    follow = followPaper(paper.frame, {
      room: () => room,
      onTurn: (down) => turns.push(down),
      onRead: (part) => read.push(part),
    });
    vi.advanceTimersByTime(120);
    turns.length = 0;
  });
  afterEach(() => {
    follow.stop();
    paper.frame.remove();
    vi.useRealTimers();
  });
  const now = () => turns[turns.length - 1];

  it("says when the reader reads on, and when they turn back, however little", () => {
    scroll(0, 1000);
    expect(now()).toBe(true);
    scroll(1000, 980);
    expect(now()).toBe(false);
  });

  it("takes no jitter for a direction", () => {
    scroll(0, 1000);
    turns.length = 0;
    scroll(1000, 996);
    expect(turns).toEqual([]);
  });

  it("is never reading on near the top, nor at the end of the paper", () => {
    scroll(0, 60);
    expect(turns).not.toContain(true);
    scroll(60, 4200);
    expect(now()).toBe(false);
  });

  it("takes a jump to a section for a visit, not for reading on: the bars stay with the heading they are over", () => {
    paper.to(2500);
    vi.advanceTimersByTime(120);
    expect(now()).toBe(false);
  });

  it("says how much of the paper is read", () => {
    scroll(0, 2100);
    expect(read[read.length - 1]).toBeCloseTo(0.5);
    scroll(2100, 9000);
    expect(read[read.length - 1]).toBe(1);
  });

  it("keeps the paper clear of the bars over it, and says so again when they change", () => {
    const said = (name: string) => paper.root.style.getPropertyValue(name);
    expect(said("--bs-room-top")).toBe("104px");
    expect(said("--bs-room-bottom")).toBe("64px");
    expect(said("--bs-bars")).toBe("104px");
    room.bars = 0;
    room.foot = 0;
    follow.settle();
    expect(said("--bs-bars")).toBe("0px");
    expect(said("--bs-foot")).toBe("0px");
    expect(said("--bs-room-top")).toBe("104px");
  });

  it("stops when told to", () => {
    follow.stop();
    scroll(0, 1000);
    expect(turns).toEqual([]);
  });
});
