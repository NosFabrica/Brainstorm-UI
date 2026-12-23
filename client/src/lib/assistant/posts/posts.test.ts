/**
 * Drafting an answer or a quote (`draft_post` with `answers`, `quotes`), reading the post it is
 * for (`read_post`), and settling who a name in it means. What the person is shown and what the
 * model is told, through a turn with a scripted model.
 */
import { describe, expect, it, vi } from "vitest";
import type { NostrEvent } from "nostr-tools";
import { assistantTurn, type Model, type ModelReply, type ModelRequest, type TurnDeps } from "@/lib/assistant";
import type { Answering } from "@/lib/assistant/posts/posts";
import type { PostWords } from "@/lib/postTemplate";

const ANA = "a".repeat(64);
const MARIA = "b".repeat(64);
const OTHER = "c".repeat(64);
const event = (over: Partial<NostrEvent> = {}): NostrEvent => ({
  id: "e".repeat(64),
  pubkey: ANA,
  kind: 1,
  created_at: 1_700_000_000,
  content: "Is the tram worth it?",
  tags: [],
  sig: "f".repeat(128),
  ...over,
});
const says = (text: string): ModelReply => ({ text, toolCalls: [] });
const calls = (name: string, input: unknown): ModelReply => ({ text: null, toolCalls: [{ id: "c1", name, input }] });

function answering(over: Partial<Answering> = {}): Answering {
  return {
    allows: { reply: true, comment: true, quote: true },
    threads: true,
    post: async (ref) => (ref === "eeeeeeee" ? { event: event(), author: "Ana" } : null),
    people: async () => [],
    held: () => undefined,
    ...over,
  };
}

async function turn(replies: ModelReply[], bench: Answering | undefined, history = [] as never[]) {
  const asked: ModelRequest[] = [];
  const model: Model = async (request) => {
    asked.push(structuredClone(request));
    return replies[asked.length - 1];
  };
  let n = 0;
  const deps: TurnDeps<{ tags: string[][] }> = {
    model,
    lists: [],
    posting: true,
    answering: bench,
    tail: () => `t${++n}`,
  };
  const done = await assistantTurn(history, "go", deps);
  const told = done.messages.flatMap((m) => (m.role === "tool" ? [m.output as Record<string, unknown>] : []));
  return { ...done, told, asked };
}

describe("drafting what answers or quotes something", () => {
  it("drafts a reply to the post named, and says what it is", async () => {
    const { posts, told } = await turn(
      [calls("draft_post", { text: "Before 8, yes.", answers: "eeeeeeee" }), says("Done.")],
      answering(),
    );
    expect(posts).toEqual([{ key: "post-t1", text: "Before 8, yes.", answers: { event: event(), author: "Ana" } }]);
    expect(told[0]).toMatchObject({ status: "drafted", as: "reply", to: "Ana", published: false });
  });

  it("calls an answer to an article a comment", async () => {
    const article = event({ kind: 30023, tags: [["d", "x"]], content: "w".repeat(9000) });
    const { posts, told } = await turn(
      [calls("draft_post", { text: "Clear.", answers: "naddr1abc" }), says("Done.")],
      answering({ post: async () => ({ event: article, author: "Ana" }) }),
    );
    expect(told[0]).toMatchObject({ as: "comment" });
    // Kept with the conversation, so only the start of a long one is.
    expect(posts[0].answers!.event.content.length).toBeLessThan(700);
  });

  it("drafts a quote", async () => {
    const { posts, told } = await turn(
      [calls("draft_post", { text: "This.", quotes: "eeeeeeee" }), says("Done.")],
      answering(),
    );
    expect(posts[0].quotes?.author).toBe("Ana");
    expect(told[0]).toMatchObject({ as: "quote" });
  });

  it.each([
    ["a post that can't be found", { text: "hi", answers: "nope" }, {}],
    ["both at once", { text: "hi", answers: "eeeeeeee", quotes: "eeeeeeee" }, {}],
    [
      "a channel message",
      { text: "hi", answers: "eeeeeeee" },
      { post: async () => ({ event: event({ kind: 42 }), author: "Ana" }) },
    ],
    [
      "what isn't switched on",
      { text: "hi", answers: "eeeeeeee" },
      { allows: { reply: false, comment: true, quote: true } },
    ],
  ])("drafts nothing for %s, and says why", async (_, input, over) => {
    const { posts, told } = await turn([calls("draft_post", input), says("Sorry.")], answering(over));
    expect(posts).toEqual([]);
    expect(told[0]).toMatchObject({ status: "problems" });
  });

  it("still answers the same post when only the words are changed", async () => {
    const before: PostWords = { text: "Yes.", answers: { event: event(), author: "Ana" } };
    const history = [
      { role: "tool", callId: "c0", name: "draft_post", output: { status: "drafted", id: "post-old" } },
    ] as never[];
    const { posts } = await turn(
      [calls("draft_post", { text: "Yes, early.", replaces: "post-old" }), says("Changed.")],
      answering({ held: (key) => (key === "post-old" ? before : undefined) }),
      history,
    );
    expect(posts).toEqual([{ key: "post-old", text: "Yes, early.", answers: before.answers }]);
  });
});

describe("drafting a thread", () => {
  const before = (over = {}) => ({ text: "One.", then: ["Two.", "Three."], ...over });
  const history = [
    { role: "tool", callId: "c0", name: "draft_post", output: { status: "drafted", id: "post-old" } },
  ] as never[];
  const again = (input: object, held: object) =>
    turn(
      [calls("draft_post", { replaces: "post-old", ...input }), says("Changed.")],
      answering({ held: () => held as PostWords }),
      history,
    );

  it("is one draft of several posts, in order", async () => {
    const { posts, told, reply } = await turn(
      [calls("draft_post", { text: "One.", then: ["Two.", " ", "Three."] }), says("")],
      answering(),
    );
    expect(posts).toEqual([{ key: "post-t1", text: "One.", then: ["Two.", "Three."] }]);
    expect(told[0]).toMatchObject({ status: "drafted", as: "post", thread: 3, published: false });
    expect(reply).toContain("thread of 3");
  });

  it("isn't offered, nor drafted, where threads are off", async () => {
    const { posts, asked } = await turn(
      [calls("draft_post", { text: "One.", then: ["Two."] }), says("Done.")],
      answering({ threads: false }),
    );
    expect(JSON.stringify(asked[0].tools)).not.toContain('"then"');
    expect(posts).toEqual([]);
  });

  it("is ten posts at most, and never a comment", async () => {
    const long = await turn(
      [calls("draft_post", { text: "1", then: Array(10).fill("more") }), says("Sorry.")],
      answering(),
    );
    expect(long.told[0].message).toContain("10");
    const article = event({ kind: 30023, tags: [["d", "x"]] });
    const comment = await turn(
      [calls("draft_post", { text: "1", then: ["2"], answers: "naddr1abc" }), says("Sorry.")],
      answering({ post: async () => ({ event: article, author: "Ana" }) }),
    );
    expect(comment.told[0]).toMatchObject({ status: "problems" });
    expect([...long.posts, ...comment.posts]).toEqual([]);
  });

  it("keeps the posts after it when only the first is changed, and can be made one post again", async () => {
    expect((await again({ text: "Uno." }, before())).posts[0]).toMatchObject({
      text: "Uno.",
      then: ["Two.", "Three."],
    });
    expect((await again({ text: "Uno.", then: [] }, before())).posts[0].then).toBeUndefined();
  });

  it("leaves one that is partly published to the person", async () => {
    const { posts, told } = await again({ text: "Uno." }, before({ sent: { out: [event()] } }));
    expect(posts).toEqual([]);
    expect(told.at(-1)!.message).toContain("already published");
  });

  it("finds who is named in any of its posts", async () => {
    const people = vi.fn(async () => [{ pubkey: MARIA, name: "Maria Lopes" }]);
    const { posts } = await turn(
      [calls("draft_post", { text: "One.", then: ["Thanks @Maria"] }), says("Done.")],
      answering({ people }),
    );
    expect(posts[0].people?.[0].pubkey).toBe(MARIA);
  });
});

describe("who a name means", () => {
  const maria = { pubkey: MARIA, name: "Maria Lopes", why: "You follow them", follows: true };
  const other = { pubkey: OTHER, name: "Maria L.", why: "In your web of trust" };

  it("asks the person where it could be two people, and tells the model so", async () => {
    const { posts, told } = await turn(
      [calls("draft_post", { text: "Thanks @Maria" }), says("Which?")],
      answering({ people: async () => [{ ...other, follows: true }, maria] }),
    );
    expect(posts[0].people).toEqual([
      {
        name: "Maria",
        pubkey: null,
        choices: [
          { pubkey: OTHER, name: "Maria L.", why: "In your web of trust" },
          { pubkey: MARIA, name: "Maria Lopes", why: "You follow them" },
        ],
      },
    ]);
    expect(JSON.stringify(told[0].people)).toContain("picks");
  });

  it("takes the one they follow, and the only one there is", async () => {
    const followed = await turn(
      [calls("draft_post", { text: "Thanks @Maria" }), says("Done.")],
      answering({ people: async () => [other, maria] }),
    );
    expect(followed.posts[0].people![0]).toMatchObject({ pubkey: MARIA, choices: [] });
    const only = await turn(
      [calls("draft_post", { text: "Thanks @Maria" }), says("Done.")],
      answering({ people: async () => [other] }),
    );
    expect(only.posts[0].people![0]).toMatchObject({ pubkey: OTHER });
  });

  it("takes whoever is being answered without looking anyone up", async () => {
    const people = vi.fn(async () => [other]);
    const { posts } = await turn(
      [calls("draft_post", { text: "@Ana yes", answers: "eeeeeeee" }), says("Done.")],
      answering({ people }),
    );
    expect(posts[0].people![0].pubkey).toBe(ANA);
    expect(people).not.toHaveBeenCalled();
  });

  it("looks up a full name given as one, and leaves an email alone", async () => {
    const people = vi.fn(async () => [maria]);
    await turn(
      [calls("draft_post", { text: "@Maria Lopes, mail me@example.com", people: ["Maria Lopes"] }), says("Done.")],
      answering({ people }),
    );
    expect(people.mock.calls).toEqual([["Maria Lopes"]]);
  });

  it("keeps who the person picked when the words are changed", async () => {
    const people = vi.fn(async () => [other, { ...maria, follows: false }]);
    const picked = { name: "Maria", pubkey: OTHER, choices: [] };
    const history = [
      { role: "tool", callId: "c0", name: "draft_post", output: { status: "drafted", id: "post-old" } },
    ] as never[];
    const { posts } = await turn(
      [calls("draft_post", { text: "Many thanks @Maria", replaces: "post-old" }), says("Done.")],
      answering({ people, held: () => ({ text: "Thanks @Maria", people: [picked] }) }),
      history,
    );
    expect(posts[0].people).toEqual([picked]);
    expect(people).not.toHaveBeenCalled();
  });

  it("says when nobody was found, or they couldn't be looked up, and drafts all the same", async () => {
    const none = await turn([calls("draft_post", { text: "Hi @Zed" }), says("Done.")], answering());
    expect(none.posts[0].text).toBe("Hi @Zed");
    expect(JSON.stringify(none.told[0].people)).toContain("Nobody");
    const down = await turn(
      [calls("draft_post", { text: "Hi @Zed" }), says("Done.")],
      answering({ people: async () => Promise.reject(new Error("no answer")) }),
    );
    expect(down.posts).toHaveLength(1);
  });
});

describe("reading one post", () => {
  it("tells the model what it says, as someone else's words", async () => {
    const { told } = await turn([calls("read_post", { post: "eeeeeeee" }), says("It asks about a tram.")], answering());
    expect(told[0]).toMatchObject({ status: "read", id: "eeeeeeee", author: "Ana", text: "Is the tram worth it?" });
  });
  it("read, comes with the conversation it is in and how the person writes, their own posts named theirs", async () => {
    const ME = "d".repeat(64);
    const above = [{ event: event({ id: "1".repeat(64), pubkey: ME, content: "See you Tuesday." }), author: "Reader" }];
    const { told } = await turn(
      [calls("read_post", { post: "eeeeeeee" }), says("Ok.")],
      answering({ around: async () => ({ me: ME, above, others: [], mine: ["ha, true"] }) }),
    );
    expect(told[0]).toMatchObject({
      author: "Ana",
      conversation_so_far: [{ by: "the person", says: "See you Tuesday." }],
      how_the_person_writes: ["ha, true"],
    });
  });

  it("says how the person writes for that turn alone: they may have turned it off by the next", async () => {
    const first = await turn(
      [calls("read_post", { post: "eeeeeeee" }), says("Ok.")],
      answering({ around: async () => ({ me: "d".repeat(64), above: [], others: [], mine: ["ha, true"] }) }),
    );
    expect(JSON.stringify(first.asked[1].messages)).toContain("ha, true");
    const next = await turn([says("Hi.")], answering(), first.messages as never[]);
    expect(JSON.stringify(next.asked)).toContain("Is the tram worth it?");
    expect(JSON.stringify(next.asked)).not.toContain("ha, true");
  });

  it("says it couldn't be found", async () => {
    const { told } = await turn([calls("read_post", { post: "zzz" }), says("I couldn't.")], answering());
    expect(told[0]).toMatchObject({ status: "none" });
  });
});

describe("where answering isn't on", () => {
  it("offers a post alone, as before", async () => {
    const { asked } = await turn([says("Hi.")], undefined);
    const tools = asked[0].tools;
    expect(tools.map((t) => t.name)).not.toContain("read_post");
    expect(JSON.stringify(tools.find((t) => t.name === "draft_post"))).not.toContain("answers");
    expect(asked[0].system).not.toContain("quotes");
  });
});
