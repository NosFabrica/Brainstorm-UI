/**
 * What the chat drafts, looked over before the person sees it: through a turn, with a scripted model.
 * What is looked for, and what may change, have tests of their own (./check, ./mend).
 */
import { describe, expect, it } from "vitest";
import type { NostrEvent } from "nostr-tools";
import { assistantTurn, type AgentMessage, type ModelReply, type ModelRequest, type TurnDeps } from "@/lib/assistant";
import type { ArticleDraft } from "@/lib/articles/article";
import type { MadeWords } from "@/lib/making";
import type { PostWords } from "@/lib/postTemplate";
import { heardIn } from "./heard";

type Deps = TurnDeps<{ tags: string[][] }>;
const says = (text: string): ModelReply => ({ text, toolCalls: [] });
let n = 0;
const calls = (name: string, input: unknown): ModelReply => ({
  text: null,
  toolCalls: [{ id: `c${++n}`, name, input }],
});
const mend = (id: string, ...changes: [number, string][]) =>
  calls("mend_draft", { id, changes: changes.map(([n, say]) => ({ n, say })) });

async function turn(
  said: string,
  replies: (ModelReply | (() => ModelReply))[],
  over: Partial<Deps> = {},
  history: AgentMessage[] = [],
) {
  const asked: ModelRequest[] = [];
  let t = 0;
  const done = await assistantTurn(history, said, {
    model: async (request) => {
      asked.push(structuredClone(request));
      const reply = replies[asked.length - 1] ?? says("Done.");
      return typeof reply === "function" ? reply() : reply;
    },
    lists: [],
    posting: true,
    tail: () => `t${++t}`,
    ...over,
  } as Deps);
  const told = done.messages.flatMap((m) => (m.role === "tool" ? [m.output as Record<string, unknown>] : []));
  return { ...done, told, asked, offered: asked.map((a) => a.tools.map((tool) => tool.name)) };
}

describe("a post looked over", () => {
  it("comes back with only the flagged sentence put right, under the same key", async () => {
    const { posts, told, offered } = await turn("post that my notes moved over", [
      calls("draft_post", { text: "My notes moved over. It took 40 minutes. Search works." }),
      mend("post-t1", [1, ""]),
      says("Here it is."),
    ]);
    expect(posts).toEqual([{ key: "post-t1", text: "My notes moved over. Search works." }]);
    expect(told[0]).toMatchObject({
      status: "drafted",
      look_again: [{ n: 1, says: "It took 40 minutes.", why: "nobody gave the number 40" }],
    });
    expect(told[1]).toMatchObject({ status: "mended", id: "post-t1" });
    expect(offered.map((names) => names.includes("mend_draft"))).toEqual([false, true, true]);
  });

  it("is answered as ever where nothing is flagged", async () => {
    const { told, offered } = await turn("post that my notes moved over", [
      calls("draft_post", { text: "My notes moved over." }),
    ]);
    expect(told).toEqual([{ status: "drafted", id: "post-t1", published: false }]);
    expect(offered.flat()).not.toContain("mend_draft");
  });

  it("stands as it was drafted where the model doesn't put it right", async () => {
    const { posts, reply } = await turn("post about my notes", [
      calls("draft_post", { text: "It took 40 minutes." }),
      says("Here."),
    ]);
    expect(posts[0].text).toBe("It took 40 minutes.");
    expect(reply).toBe("Here.");
  });

  it("is looked at once a turn: drafted again, it is taken", async () => {
    const { posts, told } = await turn("post about my notes", [
      calls("draft_post", { text: "It took 40 minutes." }),
      calls("draft_post", { text: "It took 50 minutes.", replaces: "post-t1" }),
    ]);
    expect(told[1]).not.toHaveProperty("look_again");
    expect(posts).toEqual([{ key: "post-t1", text: "It took 50 minutes." }]);
  });

  it("is never put back as it was before it was drafted again", async () => {
    const { posts, told } = await turn("post about my notes", [
      calls("draft_post", { text: "Moved. It took 40 minutes." }),
      calls("draft_post", { text: "I moved my notes and search works.", replaces: "post-t1" }),
      mend("post-t1", [1, "It took a while."]),
    ]);
    expect(told[2]).toMatchObject({ status: "none" });
    expect(posts[0].text).toBe("I moved my notes and search works.");
  });

  it("mends once, and says so of a second try", async () => {
    const { posts, told } = await turn("post about my notes", [
      calls("draft_post", { text: "Moved. It took 40 minutes." }),
      mend("post-t1", [1, "It took a while."]),
      mend("post-t1", [1, "It took ages."]),
    ]);
    expect(posts[0].text).toBe("Moved. It took a while.");
    expect(told[2]).toMatchObject({ status: "none" });
  });

  it("takes the only draft there is to mend where the id is wrong, and asks again for changes that are none", async () => {
    const { posts, told } = await turn("post about my notes", [
      calls("draft_post", { text: "Moved. It took 40 minutes." }),
      calls("mend_draft", { id: "x", changes: "none" }),
      mend("x", [1, "It took a while."]),
    ]);
    expect(told[1]).toMatchObject({ status: "problems" });
    expect(posts[0].text).toBe("Moved. It took a while.");
  });
});

describe("what a draft is held to", () => {
  const drafts = (text: string, more = {}) => [calls("draft_post", { text, ...more })];

  it("is all they said, in this turn and before it", async () => {
    const history: AgentMessage[] = [
      { role: "user", text: "it took me 40 minutes" },
      { role: "assistant", text: "Want a post? It might take 50.", toolCalls: [] },
    ];
    expect((await turn("yes", drafts("It took 40 minutes."), {}, history)).told[0]).not.toHaveProperty("look_again");
    // What the model said is no source.
    expect((await turn("yes", drafts("It took 50 minutes."), {}, history)).told[0]).toHaveProperty("look_again");
  });

  it("is what the post it answers says, and the draft it replaces", async () => {
    const event = {
      id: "e".repeat(64),
      pubkey: "a".repeat(64),
      kind: 1,
      created_at: 1,
      content: "Tram 28 again.",
      tags: [],
      sig: "",
    } as NostrEvent;
    const before: PostWords = { text: "It took 40 minutes." };
    const answering = {
      allows: { reply: true, comment: true, quote: true },
      post: async () => ({ event, author: "Ana" }),
      people: async () => [],
      held: () => before,
    };
    expect(
      (await turn("reply", drafts("The 28 is slow.", { answers: "eeeeeeee" }), { answering })).told[0],
    ).not.toHaveProperty("look_again");
    const history: AgentMessage[] = [
      { role: "assistant", text: null, toolCalls: [{ id: "p", name: "draft_post", input: { text: before.text } }] },
      {
        role: "tool",
        callId: "p",
        name: "draft_post",
        output: { status: "drafted", id: "post-old", published: false },
      },
    ];
    const again = await turn("shorter", drafts("40 minutes.", { replaces: "post-old" }), { answering }, history);
    expect(again.told[0]).not.toHaveProperty("look_again");
  });

  it("doesn't count how they write as news", () => {
    const heard = heardIn([
      { role: "user", text: "reply to it" },
      {
        role: "tool",
        callId: "r",
        name: "read_post",
        output: { text: "28 is late", how_the_person_writes: ["ran 12 km"] },
      },
      { role: "tool", callId: "d", name: "draft_post", output: { look_again: [{ says: "50" }] } },
    ]);
    expect(heard.said).toBe("reply to it");
    expect(heard.read).toContain("28 is late");
    expect(heard.read).not.toMatch(/12|50/);
    expect(heard.mine).toEqual(["ran 12 km"]);
  });
});

describe("the other drafts", () => {
  it("mends a later post of a thread", async () => {
    const answering = {
      allows: { reply: true, comment: true, quote: true },
      threads: true,
      post: async () => null,
      people: async () => [],
      held: () => undefined,
    };
    const { posts } = await turn(
      "a thread on my notes",
      [
        calls("draft_post", { text: "One.", then: ["Two. It took 40 minutes.", "Three."] }),
        mend("post-t1", [1, "It took a while."]),
      ],
      { answering },
    );
    expect(posts).toEqual([{ key: "post-t1", text: "One.", then: ["Two. It took a while.", "Three."] }]);
  });

  it("mends what an event says, and leaves its day, hour and place", async () => {
    const making = {
      allows: { event: true, poll: true },
      zone: "Europe/Lisbon",
      now: () => 1_798_000_000,
      held: () => undefined,
    };
    const { made, told } = await turn(
      "pizza night on january 8 2027 at 7pm at ours",
      [
        calls("draft_event", {
          title: "Pizza night",
          date: "2027-01-08",
          time: "19:00",
          zone: "Europe/Lisbon",
          place: "Ours",
          about: "Doors at 19:00 on 8 January. Room for 25.",
        }),
        mend("event-t1", [1, "Bring dough."]),
      ],
      { making },
    );
    expect(told[0].look_again).toEqual([expect.objectContaining({ says: "Room for 25." })]);
    expect(made as (MadeWords & { key: string })[]).toMatchObject([
      {
        key: "event-t1",
        text: "Pizza night",
        makes: { date: "2027-01-08", time: "19:00", about: "Doors at 19:00 on 8 January. Bring dough." },
      },
    ]);
  });

  describe("an article", () => {
    const bench = () => {
      const kept = new Map<string, ArticleDraft>();
      return {
        kept,
        articles: {
          here: null,
          begun: () => [...kept.values()],
          keep: (d: ArticleDraft) => !!kept.set(d.id, d),
          tidy: async (text: string) => text.trim(),
          newId: () => "a1",
        },
      };
    };
    const draft = calls("draft_article", {
      title: "Notes",
      subtitle: "A move",
      story: "## Why\n\nSearch.\n\nIt took 40 minutes. Fine.",
    });

    it("is mended where it is kept", async () => {
      const { kept, articles } = bench();
      await turn("an article on my notes", [draft, mend("a1", [1, "It took a while."])], { articles });
      expect(kept.get("a1")).toMatchObject({
        title: "Notes",
        subtitle: "A move",
        body: "## Why\n\nSearch.\n\nIt took a while. Fine.",
      });
    });

    it("is left as it is where its writer has been at it meanwhile", async () => {
      const { kept, articles } = bench();
      const typed = () => {
        kept.set("a1", { ...kept.get("a1")!, body: "My own words. It took 40 minutes." });
        return mend("a1", [1, "It took a while."]);
      };
      const { told } = await turn("an article on my notes", [draft, typed], { articles });
      expect(kept.get("a1")!.body).toBe("My own words. It took 40 minutes.");
      expect(told[1]).toMatchObject({ status: "none" });
      const subtitle = () => {
        kept.set("a1", { ...kept.get("a1")!, subtitle: "My own" });
        return mend("a1", [1, "It took a while."]);
      };
      kept.clear();
      await turn("an article on my notes", [draft, subtitle], { articles });
      expect(kept.get("a1")!.subtitle).toBe("My own");
    });
  });
});
