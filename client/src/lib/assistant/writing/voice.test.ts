/** The person's own posts, told to the model for how they write: through a turn, with a scripted model. */
import { afterEach, describe, expect, it, vi } from "vitest";
import { assistantTurn, type ModelReply, type ModelRequest, type TurnDeps } from "@/lib/assistant";

type Deps = TurnDeps<{ tags: string[][] }>;
const MINE = ["rain again", "gm,\n\ncoffee first", "the 28 was late", "ok see you there"];
const draft: ModelReply = { text: null, toolCalls: [{ id: "c1", name: "draft_post", input: { text: "gm" } }] };

async function turn(voice?: Deps["voice"], said = "post gm") {
  const asked: ModelRequest[] = [];
  const done = await assistantTurn([], said, {
    model: async (request) => {
      asked.push(structuredClone(request));
      return asked.length === 1 ? draft : { text: "Done.", toolCalls: [] };
    },
    lists: [],
    posting: true,
    tail: () => "t1",
    ...(voice && { voice }),
  } as Deps);
  return { ...done, asked };
}

afterEach(() => vi.useRealTimers());

describe("how the person writes", () => {
  it("is told last, laid out as they wrote it, and the draft says it was written by it", async () => {
    const { asked, posts } = await turn(async () => MINE);
    expect(asked[0].system).toMatch(
      /<post>\nrain again\n<\/post>\n<post>\ngm,\n\ncoffee first\n<\/post>\n[\s\S]*ok see you there\n<\/post>$/,
    );
    expect(posts).toEqual([{ key: "post-t1", text: "gm", voiced: true }]);
  });

  it("changes nothing where there is none, or it can't be read", async () => {
    const without = await turn();
    for (const voice of [async () => [], () => Promise.reject(new Error("no relay"))]) {
      const now = await turn(voice);
      expect(now.asked[0].system).toBe(without.asked[0].system);
      expect(now.posts).toEqual([{ key: "post-t1", text: "gm" }]);
    }
  });

  it("holds a turn a second at most where the relays are slow", async () => {
    vi.useFakeTimers();
    let done = false;
    const going = turn(() => new Promise(() => {})).then((r) => ((done = true), r));
    await vi.advanceTimersByTimeAsync(900);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(200);
    expect((await going).posts).toEqual([{ key: "post-t1", text: "gm" }]);
  });
});
