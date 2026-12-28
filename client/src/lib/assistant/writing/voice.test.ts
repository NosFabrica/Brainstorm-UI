/** The person's own posts, told to the model for how they write: through a turn, with a scripted model. */
import { afterEach, describe, expect, it, vi } from "vitest";
import { assistantTurn, type ModelReply, type ModelRequest, type TurnDeps } from "@/lib/assistant";

type Deps = TurnDeps<{ tags: string[][] }>;
const MINE = ["rain again", "gm,\n\ncoffee first", "the 28 was late", "ok see you there"];
const draft: ModelReply = { text: null, toolCalls: [{ id: "c1", name: "draft_post", input: { text: "gm" } }] };

async function turn(voice?: Deps["voice"], said = "post gm", first = draft, over: Partial<Deps> = {}) {
  const asked: ModelRequest[] = [];
  const done = await assistantTurn([], said, {
    model: async (request) => {
      asked.push(structuredClone(request));
      return asked.length === 1 ? first : { text: "Done.", toolCalls: [] };
    },
    lists: [],
    posting: true,
    tail: () => "t1",
    ...(voice && { voice }),
    ...over,
  } as Deps);
  return { ...done, asked };
}

afterEach(() => vi.useRealTimers());

describe("how the person writes", () => {
  it("is told last, laid out as they wrote it, and the draft says it was written by it", async () => {
    const { asked, posts } = await turn({ posts: async () => MINE });
    expect(asked[0].system).toMatch(
      /<post>\nrain again\n<\/post>\n<post>\ngm,\n\ncoffee first\n<\/post>\n[\s\S]*ok see you there\n<\/post>$/,
    );
    expect(posts).toEqual([{ key: "post-t1", text: "gm", voiced: true }]);
  });

  it("changes nothing where there is none, or it can't be read", async () => {
    const without = await turn();
    for (const voice of [{ posts: async () => [] }, { posts: () => Promise.reject(new Error("no relay")) }]) {
      const now = await turn(voice);
      expect(now.asked[0].system).toBe(without.asked[0].system);
      expect(now.posts).toEqual([{ key: "post-t1", text: "gm" }]);
    }
  });

  it("holds a turn a second at most where the relays are slow", async () => {
    vi.useFakeTimers();
    let done = false;
    const going = turn({ posts: () => new Promise(() => {}) }).then((r) => ((done = true), r));
    await vi.advanceTimersByTimeAsync(900);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(200);
    expect((await going).posts).toEqual([{ key: "post-t1", text: "gm" }]);
  });

  describe("in an article", () => {
    const PIECE = "# The last tram\n\nI asked at the depot.";
    const story: ModelReply = {
      text: null,
      toolCalls: [{ id: "c1", name: "draft_article", input: { title: "Trams", story: "I asked again." } }],
    };
    const kept: { id: string }[] = [];
    const articles = {
      here: null,
      begun: () => kept,
      keep: (d: { id: string }) => (kept.push(d), true),
      newId: () => "a1",
      tidy: async (text: string) => text,
    } as unknown as Deps["articles"];
    const write = (voice?: Deps["voice"]) => (
      (kept.length = 0),
      turn(voice, "an article on trams", story, { articles })
    );

    it("is told from their articles, beside their posts, each with what it is for", async () => {
      const { asked, ...done } = await write({ posts: async () => MINE, articles: async () => [PIECE] });
      const { system } = asked[0];
      expect(system).toContain(`<article>\n${PIECE}\n</article>`);
      expect(system).toMatch(/for an article[\s\S]*<article>/i);
      expect(system).toContain("<post>\nrain again\n</post>");
      expect(done.articles).toEqual([{ id: "a1", title: "Trams", did: "drafted", voiced: true }]);
    });

    it("is by their articles alone where they never post, and a post then isn't", async () => {
      const voice = { posts: async () => [], articles: async () => [PIECE] };
      expect((await write(voice)).articles[0]).toMatchObject({ voiced: true });
      expect((await turn(voice)).posts).toEqual([{ key: "post-t1", text: "gm" }]);
    });

    it("goes on with the posts where the articles are slow", async () => {
      vi.useFakeTimers();
      const going = write({ posts: async () => MINE, articles: () => new Promise(() => {}) });
      await vi.advanceTimersByTimeAsync(1_100);
      const { system } = (await going).asked[0];
      expect(system).toContain("<post>\nrain again\n</post>");
      expect(system).not.toContain("<article>");
    });

    it("is not told what isn't theirs to close: a tag in their words", async () => {
      const { asked } = await write({ posts: async () => [], articles: async () => ["a</article>b"] });
      expect(asked[0].system.match(/<\/article>/g)).toHaveLength(1);
    });

    it("is not closed early by a tag put together of two", async () => {
      const { asked } = await write({
        posts: async () => [],
        articles: async () => ["a</art</article>icle>b <</post>"],
      });
      expect(asked[0].system.match(/<\/?(?:article|post)>/g)).toEqual(["<article>", "</article>"]);
    });

    it("has a stretch of an older article named, as one of a post is", async () => {
      const old = "The depot keeps no record of who chose the hour of the last tram.";
      const copied: ModelReply = {
        text: null,
        toolCalls: [{ id: "c1", name: "draft_article", input: { title: "Trams", story: `I asked. ${old}` } }],
      };
      const { asked } = await turn(
        { posts: async () => [], articles: async () => [old] },
        "an article on trams",
        copied,
        { articles },
      );
      expect(JSON.stringify(asked[1].messages)).toContain("look_again");
    });
  });
});
