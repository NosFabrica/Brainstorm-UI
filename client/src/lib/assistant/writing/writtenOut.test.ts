/** A post written out in the reply: told from an answer, and drafted after all. */
import { describe, expect, it } from "vitest";
import { assistantTurn, type ModelReply, type TurnDeps } from "@/lib/assistant";
import { saysOver, writtenOut } from "./writtenOut";

const ASK = "say that our under 11s finally won a match. 3-2, first win since march, the keeper cried";
const POST = "GM ☀️\n\nThe under 11s finally won a match! 3-2, first win since March.\n\nAnd the keeper cried 🥹";

describe("a reply that says their words over", () => {
  it.each([
    ["a post", POST, ASK, true],
    ["a post with words about it", `Here's a draft in your voice:\n\n${POST}\n\nWant it shorter?`, ASK, true],
    ["a question", "I can draft that. Which team was it, and was the match on Saturday?", ASK, false],
    ["an answer", "Congratulations to the under 11s! A first win is a big day for a keeper.", ASK, false],
    ["an answer to a short ask", "The under 11s won. What about them?", "the under 11s won", false],
    [
      "a post in Japanese",
      "電池は先月替えたばかりだったのに、夜中の三時に警報器が鳴った。みんな無事。",
      "投稿して。電池は先月替えたばかりだったのに、夜中の三時に警報器が鳴った。みんな無事。",
      true,
    ],
    [
      "a question in Japanese",
      "投稿の下書きを作れます。何時ごろの話ですか？どこの部屋の警報器でしたか？",
      "投稿して。電池は先月替えたばかりだったのに、夜中の三時に警報器が鳴った。みんな無事。",
      false,
    ],
  ])("%s", (_, reply, said, is) => {
    expect(saysOver(reply, said)).toBe(is);
  });
});

describe("a reply that says it hands over a draft", () => {
  it.each([
    ["Here's a draft in your voice:\n\nTrailers used to tease.", true],
    ["Here’s your draft:\n\nTrailers used to tease.", true],
    ["Trailers used to tease.\n\nThe draft is waiting for you to read over.", true],
    ["Your draft's ready.", true],
    ["What would you like to say? A short draft to work from is fine.", false],
    ["I can draft that. What do you want to say about them?", false],
    ["Your drafts are on the writing page.", false],
  ])("%s", (reply, is) => {
    expect(writtenOut("post about film trailers").said.test(reply)).toBe(is);
  });
});

describe("through a turn", () => {
  const says = (text: string): ModelReply => ({ text, toolCalls: [] });
  const turn = async (replies: ModelReply[]) => {
    const heard: string[] = [];
    let at = 0;
    const done = await assistantTurn([], ASK, {
      model: async ({ messages }) => {
        const last = messages[messages.length - 1];
        if (last.role === "user") heard.push(last.text);
        return replies[at++] ?? says("Done.");
      },
      lists: [],
      posting: true,
      tail: () => "t",
    } as TurnDeps<{ tags: string[][] }>);
    return { ...done, heard };
  };

  it("is drafted once the model is told, and what it was told isn't kept", async () => {
    const { posts, heard, messages, reply } = await turn([
      says(POST),
      { text: null, toolCalls: [{ id: "a", name: "draft_post", input: { text: POST } }] },
      says("It's on the card."),
    ]);
    expect(heard[1]).toContain("isn't on a card");
    expect(posts.map((p) => p.text)).toEqual([POST]);
    expect(reply).toBe("It's on the card.");
    expect(JSON.stringify(messages)).not.toContain("isn't on a card");
  });

  it("stands where the model says it again: it was an answer", async () => {
    const { reply, posts, heard } = await turn([says(POST), says(POST)]);
    expect(reply).toBe(POST);
    expect(posts).toEqual([]);
    expect(heard).toHaveLength(2);
  });
});
