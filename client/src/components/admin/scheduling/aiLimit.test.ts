import { describe, it, expect } from "vitest";
import { formatAiLimit } from "./aiLimit";

describe("formatAiLimit", () => {
  it.each([
    [undefined, undefined, "—"],
    [null, 2592000, "No limit"],
    [0, 2592000, "Off"],
    [200000, 2592000, "200K tokens / 30d"],
    [1500000, 86400, "1.5M tokens / 1d"],
    [950, 3600, "950 tokens / 1h"],
    [5000, undefined, "5K tokens"],
  ])("%s over %s reads %s", (limit, window, text) => {
    expect(formatAiLimit(limit, window)).toBe(text);
  });
});
