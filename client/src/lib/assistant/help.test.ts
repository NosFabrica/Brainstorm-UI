/** Help with an answer being written where a post is read (lib/assistant/help): one ask, words back. */
import { describe, expect, it, vi } from "vitest";
import type { Model } from "@/lib/assistant";
import { helpWrite, type HelpAsk } from "./help";

const ask = (more: Partial<HelpAsk> = {}): HelpAsk => ({
  how: "draft",
  as: "reply",
  text: "",
  on: { event: { kind: 1, content: "Does the 28 run late?", tags: [] } as never, author: "Ana" },
  ...more,
});
const answering = (text: string | null) => vi.fn<Model>(async () => ({ text, toolCalls: [] }));

describe("help with the words", () => {
  it("offers the model no tools, and gives it the post as somebody else's words", async () => {
    const model = answering("It does, until one.");
    expect(await helpWrite(model, ask())).toBe("It does, until one.");
    const [request] = model.mock.calls[0];
    expect(request.tools).toEqual([]);
    expect(request.messages).toHaveLength(1);
    expect(JSON.stringify(request.messages)).toContain("Does the 28 run late?");
    expect(request.system).not.toContain("Does the 28 run late?");
  });

  it("changes only what it's given: no words, nothing to shorten", async () => {
    const model = answering("x");
    await expect(helpWrite(model, ask({ how: "shorter", text: "  " }))).rejects.toThrow(/nothing/i);
    expect(model).not.toHaveBeenCalled();
  });

  it("takes off the quote marks a model puts around the whole of it", async () => {
    expect(await helpWrite(answering('"It does."\n'), ask())).toBe("It does.");
    expect(await helpWrite(answering('"Late" is relative, he said "one".'), ask())).toBe(
      '"Late" is relative, he said "one".',
    );
  });

  it("gives a long post's start, not the whole of it", async () => {
    const model = answering("ok");
    await helpWrite(
      model,
      ask({ on: { event: { kind: 30023, content: "a".repeat(90_000), tags: [] } as never, author: "Ana" } }),
    );
    expect(JSON.stringify(model.mock.calls[0][0].messages).length).toBeLessThan(10_000);
  });

  it("says so where nothing came back", async () => {
    await expect(helpWrite(answering("  "), ask())).rejects.toThrow(/didn't write anything/);
  });
});
