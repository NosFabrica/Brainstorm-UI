import { describe, expect, it } from "vitest";
import { taggedWindows, taggedWithin } from "./taggedWhen";

const NOW = 1_800_000_000;
const DAY = 86_400;
const ago = (days: number) => ({ addedAt: NOW - days * DAY });

describe("taggedWithin", () => {
  it("keeps a thing tagged inside the window, and not one before it", () => {
    expect(taggedWithin(ago(0.5), "day", NOW)).toBe(true);
    expect(taggedWithin(ago(2), "day", NOW)).toBe(false);
    expect(taggedWithin(ago(2), "week", NOW)).toBe(true);
  });

  it("keeps no thing whose tagging date isn't known", () => {
    expect(taggedWithin({ addedAt: 0 }, "year", NOW)).toBe(false);
  });
});

describe("taggedWindows", () => {
  it("offers each window that keeps something new, with how many it keeps", () => {
    expect(taggedWindows([ago(0.5), ago(3), ago(20), ago(400)], NOW)).toEqual([
      { key: "day", label: "Past day", count: 1 },
      { key: "week", label: "Past week", count: 2 },
      { key: "month", label: "Past month", count: 3 },
    ]);
  });

  it("skips a window that keeps the same things as the one before it", () => {
    expect(taggedWindows([ago(3), ago(400)], NOW).map((w) => w.key)).toEqual(["week"]);
  });

  it("still offers the window that holds them all: News's two stories, both tagged this week", () => {
    expect(taggedWindows([ago(4), ago(4.1)], NOW)).toEqual([{ key: "week", label: "Past week", count: 2 }]);
  });

  it("offers none when every thing was tagged over a year ago", () => {
    expect(taggedWindows([ago(400), ago(500)], NOW)).toEqual([]);
  });
});
