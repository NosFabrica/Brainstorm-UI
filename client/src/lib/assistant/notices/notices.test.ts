/** "Did anyone reply to me?": reading what reached the person (`read_notifications`), and answering one of them. */
import { describe, expect, it, vi } from "vitest";
import type { NostrEvent } from "nostr-tools";
import { assistantTurn, type Model, type ModelReply, type ModelRequest, type TurnDeps } from "@/lib/assistant";
import type { NoticesRead } from "@/lib/assistant/notices/notices";

const asks = (...replies: ModelReply[]): Model & { asked: ModelRequest[] } => {
  const asked: ModelRequest[] = [];
  return Object.assign(
    async (request: ModelRequest) => {
      asked.push(structuredClone(request));
      return replies[asked.length - 1];
    },
    { asked },
  );
};
const says = (text: string): ModelReply => ({ text, toolCalls: [] });
const calls = (name: string, input: unknown): ModelReply => ({ text: null, toolCalls: [{ id: "c1", name, input }] });

const event = (id: string, content: string): NostrEvent => ({
  id: id.padEnd(64, "0"),
  pubkey: "a".repeat(64),
  kind: 1,
  created_at: 1_790_000_000,
  content,
  tags: [],
  sig: "s",
});
const mine = event("ffff0001", "Does the 28 still run after midnight?");
const reply = event("abcd0001", "Only until one.");
const read = (over: Partial<NoticesRead> = {}): NoticesRead => ({
  shown: [
    {
      row: { event: reply, what: "reply", key: reply.id, at: reply.created_at, people: [reply.pubkey] },
      about: mine,
      who: ["Ana Costa"],
      fresh: true,
    },
  ],
  more: 0,
  others: 0,
  ...over,
});
const deps = (model: Model, over: Partial<TurnDeps<{ tags: string[][] }>> = {}) => ({
  model,
  lists: [],
  tail: () => "t1",
  ...over,
});
const told = (model: { asked: ModelRequest[] }, at = 1) =>
  model.asked[at].messages.flatMap((m) => (m.role === "tool" ? [m.output] : [])).at(-1) as Record<string, unknown>;

describe("reading the person's notifications", () => {
  it("tells the model who did what, about which post, and hands them back to show", async () => {
    const model = asks(calls("read_notifications", {}), says("Ana replied."));
    const notices = vi.fn(async () => read({ more: 2, others: 3 }));
    const doing = vi.fn();
    const turn = await assistantTurn([], "did anyone reply to me?", deps(model, { notices, doing }));
    expect(notices).toHaveBeenCalledWith({ limit: 10, answersOnly: false });
    expect(doing).toHaveBeenCalledWith({ at: "notices" });
    expect(told(model)).toMatchObject({
      status: "read",
      notifications: [
        {
          id: "abcd0001",
          who: "Ana Costa",
          did: "replied to you",
          said: "Only until one.",
          about: "Does the 28 still run after midnight?",
          new: true,
        },
      ],
      more: 2,
      others: 3,
    });
    expect(turn.notices?.shown).toHaveLength(1);
  });

  it("can be asked for answers alone, and for no more than a screen of them", async () => {
    const model = asks(calls("read_notifications", { answers_only: true, limit: 500 }), says("One."));
    const notices = vi.fn(async () => read());
    await assistantTurn([], "any replies?", deps(model, { notices }));
    expect(notices).toHaveBeenCalledWith({ limit: 20, answersOnly: true });
  });

  it("says when there is nothing, and that others are waiting", async () => {
    const model = asks(calls("read_notifications", {}), says("No."));
    await assistantTurn([], "any replies?", deps(model, { notices: async () => read({ shown: [], others: 4 }) }));
    expect(told(model)).toMatchObject({ status: "empty", others: 4 });
  });

  it("doesn't take not being able to look for nobody having replied", async () => {
    const model = asks(calls("read_notifications", {}), says("I couldn't look."));
    const notices = async () => {
      throw new Error("the relays didn't answer");
    };
    const turn = await assistantTurn([], "any replies?", deps(model, { notices }));
    expect(told(model)).toMatchObject({ status: "error", message: expect.stringContaining("didn't answer") });
    expect(turn.notices).toBeNull();
  });

  it("drafts an answer to one of them, and publishes nothing", async () => {
    const model = asks(
      calls("read_notifications", {}),
      calls("draft_post", { text: "Thanks!", answers: "abcd0001" }),
      says("Drafted."),
    );
    const turn = await assistantTurn(
      [],
      "answer Ana: thanks",
      deps(model, {
        notices: async () => read(),
        posting: true,
        answering: {
          allows: { reply: true, comment: true, quote: true },
          post: async (ref) => (reply.id.startsWith(ref) ? { event: reply, author: "Ana Costa" } : null),
          people: async () => [],
          held: () => undefined,
        },
      }),
    );
    expect(turn.posts).toMatchObject([{ text: "Thanks!", answers: { author: "Ana Costa" } }]);
    expect(told(model, 2)).toMatchObject({ status: "drafted", published: false });
  });

  it("is carried short in later turns: who, what and its id", async () => {
    const long = { ...reply, content: "tram ".repeat(200) };
    const first = asks(calls("read_notifications", {}), says("Ana replied."));
    const one = await assistantTurn(
      [],
      "any replies?",
      deps(first, {
        notices: async () => read({ shown: [{ ...read().shown[0], row: { ...read().shown[0].row, event: long } }] }),
      }),
    );
    const next = asks(says("Sure."));
    await assistantTurn(one.messages, "thanks", deps(next, { notices: async () => read() }));
    const kept = told(next, 0) as { notifications: { id: string; who: string; said: string }[] };
    expect(kept.notifications[0]).toMatchObject({ id: "abcd0001", who: "Ana Costa" });
    expect(kept.notifications[0].said.length).toBeLessThan(100);
  });

  it("isn't offered where notifications are off", async () => {
    const model = asks(says("ok"));
    await assistantTurn([], "hi", deps(model, { pages: true }));
    expect(model.asked[0].tools.map((t) => t.name)).not.toContain("read_notifications");
  });
});
