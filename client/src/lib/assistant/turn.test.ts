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

  it("tells the model a skill the person picked whole, whatever they said with it", async () => {
    const trending = "Then feature_results for";
    const search = { run: async () => ({ found: [], more: false }) };
    const first = async (over: object) => {
      const model = scripted(says("Hi."));
      await assistantTurn([], "trams", deps(model, { search, ...over }));
      return model.asked[0].system.replace(/\s+/g, " ");
    };
    expect(await first({})).not.toContain(trending);
    expect(await first({ skill: "trending" })).toContain(trending);
    // One whose tools aren't there, or that is none, changes nothing.
    expect(await first({ skill: "trending", search: undefined })).not.toContain(trending);
    expect(await first({ skill: "nope" })).toBe(await first({}));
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

describe("a turn the person stops", () => {
  it("keeps what was done and the words so far, and asks no more", async () => {
    const stop = new AbortController();
    const saying = vi.fn();
    const asked: number[] = [];
    const model: Model = async (_request, live) => {
      asked.push(1);
      if (asked.length === 1) return calls("draft_post", { text: "gm" });
      live?.saying?.("I've drafted");
      stop.abort();
      throw new DOMException("stopped", "AbortError");
    };
    const turn = await assistantTurn([], "post gm", deps(model, { signal: stop.signal, saying }));
    expect(turn).toMatchObject({ stopped: true, reply: "I've drafted", posts: [{ text: "gm" }] });
    expect(turn.messages.at(-1)).toEqual({ role: "assistant", text: "I've drafted", toolCalls: [] });
    expect(asked).toHaveLength(2);
    // Each call to the model starts on a clean line.
    expect(saying.mock.calls.map(([t]) => t)).toEqual(["", "", "I've drafted"]);
  });

  it("doesn't wait for a tool still working, and leaves no call unanswered", async () => {
    const stop = new AbortController();
    const model = scripted(calls("read_feed", {}));
    const turn = await assistantTurn(
      [],
      "feed",
      deps(model, {
        signal: stop.signal,
        feed: () => {
          queueMicrotask(() => stop.abort());
          return new Promise(() => {});
        },
      }),
    );
    expect(turn).toMatchObject({ stopped: true, reply: "Stopped.", feed: null });
    expect(turn.messages.at(-2)).toMatchObject({ role: "tool", output: { status: "stopped" } });
  });

  it("has a model that says it drafted, and didn't, draft it: the note to it isn't kept", async () => {
    const model = scripted(
      says('I\'ve drafted "gm".'),
      calls("draft_post", { text: "gm" }),
      says("Drafted: publish it."),
    );
    const turn = await assistantTurn([], "post gm", deps(model));
    expect(turn.posts).toEqual([{ key: "post-t1", text: "gm" }]);
    expect(turn.reply).toBe("Drafted: publish it.");
    expect(model.asked[1].messages.at(-1)).toMatchObject({
      role: "user",
      text: expect.stringContaining("nothing was drafted"),
    });
    expect(model.asked[2].messages.map((m) => m.role)).toEqual(["user", "assistant", "tool"]);
    expect(JSON.stringify(turn.messages)).not.toContain("nothing was drafted");
  });

  it("never tells the person of a draft that isn't there, and lets one made earlier be spoken of", async () => {
    const claims = says("I've drafted it.");
    expect((await assistantTurn([], "post gm", deps(scripted(claims, claims)))).reply).toContain(
      "couldn't get that drafted",
    );
    const before = await assistantTurn(
      [],
      "post gm",
      deps(scripted(calls("draft_post", { text: "gm" }), says("Done."))),
    );
    const after = await assistantTurn(before.messages, "what did you do?", deps(scripted(claims, claims)));
    expect(after.reply).toBe("I've drafted it.");
  });

  it("holds a page said to be opened, and a setting said to be changed, to the same", async () => {
    const opens = scripted(
      says("I've opened that page."),
      calls("open_page", { page: "settings-backup" }),
      says("There it is."),
    );
    expect((await assistantTurn([], "back up my key", deps(opens))).page).not.toBeNull();
    const never = says("I've opened that page beside this chat.");
    expect((await assistantTurn([], "open it", deps(scripted(never, never)))).reply).toContain(
      "couldn't open that page",
    );
    const changed = says("I've switched it to dark.");
    const settings = async () => ({ kind: "choice" as const, value: "light" });
    expect((await assistantTurn([], "dark", deps(scripted(changed, changed), { settings }))).reply).toContain(
      "Nothing was changed",
    );
    // Said of something it didn't do itself, it stands.
    const how = says("Drafts are opened from the menu.");
    expect((await assistantTurn([], "how?", deps(scripted(how)))).reply).toBe("Drafts are opened from the menu.");
  });

  it("reads as stopped where it was stopped in the last step it had", async () => {
    const run = async (stopAt: number) => {
      const stop = new AbortController();
      let asked = 0;
      const turn = await assistantTurn(
        [],
        "my feed",
        deps(async () => calls("read_feed", {}, `c${++asked}`), {
          signal: stop.signal,
          feed: async () => {
            if (asked === stopAt) stop.abort();
            return { notes: [], follows: 0 };
          },
        }),
      );
      return { asked, turn };
    };
    const { asked, turn } = await run(Infinity);
    expect(turn.stopped).toBeUndefined();
    expect((await run(asked)).turn.stopped).toBe(true);
  });

  it("runs nothing a model asked for as it was stopped, and one that failed otherwise still fails", async () => {
    const stop = new AbortController();
    const late: Model = async () => {
      stop.abort();
      return calls("draft_post", { text: "gm" });
    };
    expect((await assistantTurn([], "post gm", deps(late, { signal: stop.signal }))).posts).toEqual([]);
    const broken: Model = async () => {
      throw new Error("offline");
    };
    await expect(assistantTurn([], "hi", deps(broken, { signal: new AbortController().signal }))).rejects.toThrow(
      "offline",
    );
  });

  it("says it is waiting for a busy model, then asking it", async () => {
    const doing = vi.fn();
    const model: Model = async (_request, live) => {
      live?.waiting?.(30);
      live?.waiting?.(null);
      return says("Hi.");
    };
    await assistantTurn([], "hi", deps(model, { doing }));
    expect(doing.mock.calls.map(([s]) => s)).toEqual([{ at: "model" }, { at: "busy", seconds: 30 }, { at: "model" }]);
  });
});
