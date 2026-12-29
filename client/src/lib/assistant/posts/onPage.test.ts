/**
 * The post on the Create page's screen: what the chat writes into an empty one, and what it only
 * suggests for one with words. Through a turn with a scripted model.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { assistantTurn, type ModelReply, type ModelRequest } from "@/lib/assistant";
import type { FoundPerson } from "@/lib/assistant/posts/posts";
import type { PageWords, PostOnPage } from "@/lib/assistant/posts/onPage";

const MARIA: FoundPerson = { pubkey: "b".repeat(64), name: "Maria", follows: true };
const LOPES: FoundPerson = { pubkey: "c".repeat(64), name: "Maria Lopes", follows: true };
const says = (text: string): ModelReply => ({ text, toolCalls: [] });
const calls = (name: string, input: unknown): ModelReply => ({ text: null, toolCalls: [{ id: "c1", name, input }] });

let words: PageWords;
let room: boolean;
/** What its writer does while names are looked up. */
let lookedUp: () => void;
const page: PostOnPage = {
  id: "p1",
  now: () => words,
  keep: (next) => {
    if (room) words = { ...words, ...next };
    return room;
  },
};
beforeEach(() => {
  words = { texts: [""], people: [], fixed: 0, offers: [] };
  room = true;
  lookedUp = () => {};
});

async function turn(replies: ModelReply[], during?: (step: number) => void) {
  const asked: ModelRequest[] = [];
  let n = 0;
  const done = await assistantTurn([], "go", {
    model: async (request) => {
      asked.push(structuredClone(request));
      during?.(asked.length);
      return replies[asked.length - 1];
    },
    lists: [],
    posting: true,
    onPage: page,
    answering: {
      allows: { reply: true, comment: true, quote: true },
      threads: true,
      post: async () => null,
      people: async (name) => {
        lookedUp();
        return [MARIA, LOPES].filter((p) => p.name === name);
      },
      held: () => undefined,
    },
    tail: () => `t${++n}`,
  });
  const told = done.messages.flatMap((m) => (m.role === "tool" ? [m.output as Record<string, unknown>] : []));
  return { ...done, told, asked };
}
const offered = (at: ModelRequest) => at.tools.map((t) => t.name);

describe("an empty one", () => {
  it("is where a draft goes, with whom it names, and no card in the chat", async () => {
    const {
      posts,
      page: _,
      onPage,
      told,
      asked,
    } = await turn([calls("draft_post", { text: "gm @Maria", then: ["And then."] }), says("It's in.")]);
    expect(asked[0].system).toContain("nothing written yet");
    expect(offered(asked[0])).not.toContain("change_post");
    expect(words.texts).toEqual(["gm @Maria", "And then."]);
    expect(words.people).toMatchObject([{ name: "Maria", pubkey: MARIA.pubkey }]);
    expect(posts).toEqual([]);
    expect(onPage).toEqual({ id: "p1", did: "drafted" });
    expect(told[0]).toMatchObject({ status: "written", id: "p1", published: false });
    // There is something to change now.
    expect(offered(asked[1])).toContain("change_post");
  });

  it("is let be by a reply, which is a card in the chat", async () => {
    const answered = await turn([calls("draft_post", { text: "Yes.", answers: "nope" }), says("Sorry.")]);
    expect(answered.told[0]).toMatchObject({ status: "problems" });
    expect(words.texts).toEqual([""]);
  });

  it("says so where the browser won't keep it", async () => {
    room = false;
    const { told, onPage } = await turn([calls("draft_post", { text: "gm" }), says("Sorry.")]);
    expect(told[0]).toMatchObject({ status: "problems" });
    expect(onPage).toBeNull();
  });
});

describe("the words with their photos", () => {
  it("are one text, and the model is told it can't see what they go with", async () => {
    words = { ...words, texts: ["One roll."], as: "photos" };
    const { told, asked } = await turn([
      calls("change_post", { thread: ["One.", "Two."] }),
      calls("change_post", { versions: ["From the last run to the first."] }),
      says("Here."),
    ]);
    expect(JSON.stringify(asked[0])).toContain(
      "words with the photos they are publishing, which you can't see or hear",
    );
    expect(JSON.stringify(asked[0].tools.find((t) => t.name === "change_post"))).not.toContain("thread");
    expect(told.map((t) => t.status)).toEqual(["problems", "suggested"]);
    expect(words.texts).toEqual(["One roll."]);
  });
  it("aren't drafted as a thread", async () => {
    words = { ...words, as: "photos" };
    const { told } = await turn([calls("draft_post", { text: "One.", then: ["Two."] }), says("Right.")]);
    expect(told[0].status).toBe("problems");
    expect(words.texts).toEqual([""]);
  });
});

describe("one with words", () => {
  beforeEach(() => {
    words = { ...words, texts: ["The last tram left early.", "Nobody knows why."] };
  });

  it("is told to the model as it stands, and stays its writer's: other words are offered beside them", async () => {
    const { asked, told, onPage } = await turn([
      calls("change_post", { post: 2, versions: ["Nobody can say why.", "Ask @Maria.", "Nobody knows why."] }),
      says("Two to pick from."),
    ]);
    expect(asked[0].system).toContain("Nobody knows why.");
    expect(words.texts).toEqual(["The last tram left early.", "Nobody knows why."]);
    // Not the words they have already.
    expect(words.offers).toMatchObject([
      { post: 1, ways: [["Nobody can say why."], ["Ask @Maria."]], people: [{ name: "Maria", pubkey: MARIA.pubkey }] },
    ]);
    expect(told[0]).toMatchObject({ status: "suggested", id: "p1" });
    expect(onPage).toEqual({ id: "p1", did: "suggested" });
  });

  it("can be offered as a thread, all of it at once", async () => {
    await turn([calls("change_post", { thread: ["One.", "Two.", "Three."] }), says("As three.")]);
    expect(words.offers).toEqual([{ ways: [["One.", "Two.", "Three."]], people: [] }]);
  });

  it("asks which post where that isn't said of a thread", async () => {
    const { told } = await turn([calls("change_post", { versions: ["Shorter."] }), says("Which?")]);
    expect(told[0]).toMatchObject({ status: "problems" });
    expect(words.offers).toEqual([]);
  });

  it("takes a draft in its place for a suggestion", async () => {
    const { posts } = await turn([
      calls("draft_post", { text: "Early again.", then: ["Why?"], replaces: "p1" }),
      says("There."),
    ]);
    expect(posts).toEqual([]);
    expect(words.offers).toEqual([{ ways: [["Early again.", "Why?"]], people: [] }]);
  });

  it("keeps a post drafted on something else in the chat", async () => {
    const { posts } = await turn([calls("draft_post", { text: "gm" }), says("There.")]);
    expect(posts).toMatchObject([{ text: "gm" }]);
    expect(words.offers).toEqual([]);
  });

  it("lets what is published be", async () => {
    words = { ...words, fixed: 1 };
    const { told } = await turn([
      calls("change_post", { post: 1, versions: ["No."] }),
      calls("change_post", { thread: ["No.", "No."] }),
      calls("change_post", { post: 2, versions: ["Yes."] }),
      says("There."),
    ]);
    expect(told.map((t) => t.status)).toEqual(["problems", "problems", "suggested"]);
  });

  it("follows a post that moved while the model answered, and lets one that is gone be", async () => {
    words = { ...words, texts: ["A", "B", "C"] };
    await turn([calls("change_post", { post: 2, versions: ["B2"] }), says("There.")], (step) => {
      if (step === 1) words = { ...words, texts: ["B", "C"] };
    });
    expect(words.offers).toMatchObject([{ post: 0, ways: [["B2"]] }]);
    words = { ...words, texts: ["A", "B", "C"], offers: [] };
    const { told } = await turn([calls("change_post", { post: 2, versions: ["B2"] }), says("Hm.")], (step) => {
      if (step === 1) words = { ...words, texts: ["A", "C"] };
    });
    expect(told[0]).toMatchObject({ status: "problems" });
    expect(words.offers).toEqual([]);
  });

  it("stays for one its writer types on in", async () => {
    await turn([calls("change_post", { post: 1, versions: ["Early."] }), says("There.")], (step) => {
      if (step === 1) words = { ...words, texts: ["The last tram left early. Again.", words.texts[1]] };
    });
    expect(words.offers).toMatchObject([{ post: 0, ways: [["Early."]] }]);
  });

  it("isn't offered whole once posts were added or taken out meanwhile", async () => {
    const { told } = await turn([calls("change_post", { thread: ["1", "2"] }), says("Hm.")], (step) => {
      if (step === 1) words = { ...words, texts: [...words.texts, "And one more."] };
    });
    expect(told[0]).toMatchObject({ status: "problems" });
    expect(words.offers).toEqual([]);
  });

  it("is only its first post where a new draft leaves the rest out", async () => {
    await turn([calls("draft_post", { text: "Early again.", replaces: "p1" }), says("There.")]);
    expect(words.offers).toMatchObject([{ post: 0, ways: [["Early again."]] }]);
  });

  it("doesn't come back once it is published or discarded meanwhile", async () => {
    const { told, onPage, posts } = await turn(
      [
        calls("change_post", { post: 1, versions: ["Early."] }),
        calls("draft_post", { text: "Early.", replaces: "p1" }),
        says("It's gone."),
      ],
      (step) => {
        if (step === 1) words = { texts: [""], people: [], fixed: 0, offers: [] };
      },
    );
    expect(told.map((t) => t.status)).toEqual(["problems", "problems"]);
    expect(words.texts).toEqual([""]);
    expect([onPage, posts]).toEqual([null, []]);
  });

  it("says nothing was suggested where it went while a name was looked up", async () => {
    lookedUp = () => (words = { texts: [""], people: [], fixed: 0, offers: [] });
    const { told, onPage } = await turn([
      calls("change_post", { post: 1, versions: ["Ask @Maria."] }),
      says("It's gone."),
    ]);
    expect(told[0]).toMatchObject({ status: "problems" });
    expect(onPage).toBeNull();
  });

  it("names someone by all of their name", async () => {
    await turn([
      calls("change_post", { post: 1, versions: ["Ask @Maria Lopes."], people: ["Maria Lopes"] }),
      says("There."),
    ]);
    expect(words.offers[0].people).toMatchObject([{ name: "Maria Lopes", pubkey: LOPES.pubkey }]);
  });

  it("tells the model of what was written meanwhile", async () => {
    const { asked } = await turn([calls("change_post", { post: 1, versions: [] }), says("Hm.")], (step) => {
      if (step === 1) words = { ...words, texts: ["Written since."] };
    });
    expect(asked[1].system).toContain("Written since.");
  });
});
