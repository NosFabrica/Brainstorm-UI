/**
 * What the Assistant's chat does besides adding to lists: drafting a post, reading the feed, and
 * opening a page of Brainstorm (lib/assistant `draft_post`, `read_feed`, `open_page`).
 */
import { describe, expect, it, vi } from "vitest";
import type { NostrEvent } from "nostr-tools";
import {
  assistantTurn,
  type TurnDeps,
  type FeedRead,
  type Model,
  type ModelReply,
  type ModelRequest,
} from "@/lib/assistant";

function scripted(...replies: ModelReply[]): Model & { asked: ModelRequest[] } {
  const asked: ModelRequest[] = [];
  const model = async (request: ModelRequest) => {
    asked.push(structuredClone(request));
    const reply = replies[asked.length - 1];
    if (!reply) throw new Error("The script ran out of replies.");
    return reply;
  };
  return Object.assign(model, { asked });
}
const says = (text: string): ModelReply => ({ text, toolCalls: [] });
const calls = (name: string, input: unknown, id = "call-1"): ModelReply => ({
  text: null,
  toolCalls: [{ id, name, input }],
});

/** A turn with no list to add to: only what these tests are about. */
const deps = (model: Model, over: Partial<TurnDeps<{ tags: string[][] }>> = {}): TurnDeps<{ tags: string[][] }> => ({
  model,
  lists: [],
  tail: () => "t1",
  posting: true,
  pages: true,
  ...over,
});

const note = (id: string, content: string, created_at = 1_700_000_000): NostrEvent => ({
  id,
  pubkey: "a".repeat(64),
  kind: 1,
  created_at,
  content,
  tags: [],
  sig: "",
});

describe("a post's id, to answer it by", () => {
  const bench = {
    allows: { reply: true, comment: true, quote: true },
    post: async () => null,
    people: async () => [],
    held: () => undefined,
  };
  const seen = { event: note("abcdef0123456789", "gm"), author: "alice" };
  const read = async (tool: string, input: unknown, answering: boolean) => {
    const turn = await assistantTurn(
      [],
      "go",
      deps(scripted(calls(tool, input), says("Read.")), {
        ...(answering && { answering: bench }),
        feed: async () => ({ notes: [seen], follows: 1 }),
        search: { run: async () => ({ found: [{ ...seen, rank: 1 }], more: false }) },
      }),
    );
    return { output: turn.messages.find((m) => m.role === "tool")!.output as Record<string, unknown[]>, turn };
  };

  it("comes with each post of the feed and each result, where posts can be answered, and is kept in later turns", async () => {
    const feed = await read("read_feed", {}, true);
    expect(feed.output.posts[0]).toMatchObject({ id: "abcdef01" });
    const search = await read("search_relay", { query: "gm" }, true);
    expect(search.output.results[0]).toMatchObject({ ref: "r1", id: "abcdef01" });
    const later = scripted(says("ok"));
    await assistantTurn([...feed.turn.messages, ...search.turn.messages], "reply to it", deps(later));
    expect(JSON.stringify(later.asked[0].messages).match(/"id":"abcdef01"/g)).toHaveLength(2);
  });

  it("isn't sent where they can't", async () => {
    expect((await read("read_feed", {}, false)).output.posts[0]).not.toHaveProperty("id");
    expect((await read("search_relay", { query: "gm" }, false)).output.results[0]).not.toHaveProperty("id");
  });
});

describe("the chat's tools besides lists", () => {
  it("offers only the tools it was given, and tells the model it may help with code", async () => {
    const model = scripted(says("Hi."));
    await assistantTurn([], "hello", deps(model));
    const { tools, system } = model.asked[0];
    expect(tools.map((t) => t.name)).toEqual(["draft_post", "open_page", "find_instructions", "read_instruction"]);
    expect(system).toContain("code in any language");
    expect(system).toContain("attack or break into systems");
    expect(system).not.toContain("open_list");

    const none = scripted(says("Hi."));
    await assistantTurn(
      [],
      "hello",
      deps(none, { posting: false, pages: false, feed: async () => ({ notes: [], follows: 0 }) }),
    );
    expect(none.asked[0].tools.map((t) => t.name)).toEqual(["read_feed", "find_instructions", "read_instruction"]);
  });

  it("drafts a post and publishes nothing; one put right keeps its key", async () => {
    let n = 0;
    const tail = () => `t${++n}`;
    const first = scripted(calls("draft_post", { text: "  gm nostr #coffee " }), says("Drafted."));
    const one = await assistantTurn([], "post gm", deps(first, { tail }));
    expect(one.posts).toEqual([{ key: "post-t1", text: "gm nostr #coffee" }]);
    expect(one.messages.at(-2)).toMatchObject({ role: "tool", output: { status: "drafted", id: "post-t1" } });

    const again = scripted(calls("draft_post", { text: "gm everyone", replaces: "post-t1" }), says("Changed."));
    const two = await assistantTurn(one.messages, "say everyone", deps(again, { tail }));
    expect(two.posts).toEqual([{ key: "post-t1", text: "gm everyone" }]);

    // An id it never drafted is a new post, not someone else's.
    const made = scripted(calls("draft_post", { text: "hi", replaces: "post-zzz" }), says("Drafted."));
    const three = await assistantTurn([], "post hi", deps(made, { tail }));
    expect(three.posts[0].key).not.toBe("post-zzz");
  });

  it("drafts nothing from a post with no text, and says why", async () => {
    const model = scripted(calls("draft_post", { text: "   " }), says("What should it say?"));
    const turn = await assistantTurn([], "post", deps(model));
    expect(turn.posts).toEqual([]);
    expect(turn.messages.at(-2)).toMatchObject({ role: "tool", output: { status: "problems" } });
  });

  it("says it drafted a post in its own words where the model says nothing", async () => {
    const model = scripted(calls("draft_post", { text: "gm" }), { text: null, toolCalls: [] });
    const turn = await assistantTurn([], "post gm", deps(model));
    expect(turn.reply).toBe("I've drafted a post. It's yours to read over and publish.");
  });

  it("reads the feed for the model, its text cut short, and hands it back to show", async () => {
    const read: FeedRead = {
      notes: [{ event: note("1", "x".repeat(700)), author: "alice" }],
      follows: 3,
    };
    const feed = vi.fn(async () => read);
    const doing = vi.fn();
    const model = scripted(calls("read_feed", { limit: 50 }), says("Alice posted."));
    const turn = await assistantTurn([], "what's new?", deps(model, { feed, doing }));
    expect(feed).toHaveBeenCalledWith({ limit: 20 });
    expect(doing).toHaveBeenCalledWith({ at: "feed" });
    expect(turn.feed).toBe(read);
    const output = turn.messages.at(-2) as { output: { status: string; posts: { author: string; text: string }[] } };
    expect(output.output.status).toBe("read");
    expect(output.output.posts[0].author).toBe("alice");
    expect(output.output.posts[0].text).toHaveLength(601);
  });

  it("tells the model a feed of nobody followed, and one that couldn't be read", async () => {
    const empty = scripted(calls("read_feed", {}), says("You follow no one."));
    const none = await assistantTurn([], "feed", deps(empty, { feed: async () => ({ notes: [], follows: 0 }) }));
    expect(none.messages.at(-2)).toMatchObject({ output: { status: "no-follows" } });

    const broken = scripted(calls("read_feed", {}), says("Couldn't."));
    const failed = await assistantTurn(
      [],
      "feed",
      deps(broken, {
        feed: async () => {
          throw new Error("offline");
        },
      }),
    );
    expect(failed.feed).toBeNull();
    expect(failed.messages.at(-2)).toMatchObject({ output: { status: "error" } });
  });

  it("opens a page it knows, and none it doesn't", async () => {
    const model = scripted(calls("open_page", { page: "settings-messages" }), says("Here are your DM settings."));
    const turn = await assistantTurn([], "how do I change my DM settings?", deps(model));
    expect(turn.page).toEqual({ path: "/settings?tab=messages", name: "Settings › Messages" });
    // What is done on a page is an instruction of its own, found by what the person said.
    expect(model.asked[0].tools.find((t) => t.name === "open_page")?.description).toContain(
      "settings-messages: Settings › Messages",
    );
    expect(model.asked[0].system).toContain("pages.settings-messages:\nSettings › Messages");

    const made = scripted(calls("open_page", { page: "https://evil.example" }), says("Sorry."));
    const off = await assistantTurn([], "go there", deps(made));
    expect(off.page).toBeNull();
    expect(off.messages.at(-2)).toMatchObject({ output: { status: "error" } });

    const person = scripted(calls("open_page", { page: "person", about: "not a key" }), says("Which?"));
    expect((await assistantTurn([], "open bob", deps(person))).page).toBeNull();
  });

  it("sends an earlier feed read cut down, and this turn's whole", async () => {
    const long = "x".repeat(500);
    const feed = async () => ({ notes: [{ event: note("1".padEnd(64, "0"), long), author: "alice" }], follows: 1 });
    const first = scripted(calls("read_feed", {}), says("Alice posted."));
    const one = await assistantTurn([], "what's new?", deps(first, { feed }));
    expect((first.asked[1].messages.at(-1) as { output: { posts: { text: string }[] } }).output.posts[0].text).toBe(
      long,
    );

    const next = scripted(says("Sure."));
    await assistantTurn(one.messages, "thanks", deps(next, { feed }));
    const earlier = next.asked[0].messages.find((m) => m.role === "tool") as {
      output: { earlier?: string; posts: { starts: string; text?: string }[] };
    };
    expect(earlier.output.earlier).toBeTruthy();
    expect(earlier.output.posts[0].text).toBeUndefined();
    expect(earlier.output.posts[0].starts.length).toBeLessThan(100);
  });
});
