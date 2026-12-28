/** Asking what they have to say, in place of a post made up for them: what is held back, and through a turn. */
import { describe, expect, it } from "vitest";
import { assistantTurn, type AgentMessage, type ModelReply, type TurnDeps } from "@/lib/assistant";
import { mostlyMadeUp } from "./ask";

type Deps = TurnDeps<{ tags: string[][] }>;
const says = (text: string): ModelReply => ({ text, toolCalls: [] });
let n = 0;
const drafts = (input: object): ModelReply => ({
  text: null,
  toolCalls: [{ id: `c${++n}`, name: "draft_post", input }],
});

async function turn(said: string, replies: ModelReply[], over: Partial<Deps> = {}, history: AgentMessage[] = []) {
  let at = 0;
  const done = await assistantTurn(history, said, {
    model: async () => replies[at++] ?? says("Done."),
    lists: [],
    posting: true,
    tail: () => `t${at}`,
    ...over,
  } as Deps);
  return { ...done, told: done.messages.flatMap((m) => (m.role === "tool" ? [m.output] : [])) };
}

describe("a draft that says far more than it was given", () => {
  const essay =
    "Slow mornings are where the day decides what it wants to be. Coffee cools, light moves across the floor, and nobody is asking anything of anyone yet.";

  it("is one much longer than the ask, in words nobody said", () => {
    expect(mostlyMadeUp(essay, "write a post about slow mornings", "")).toBe(true);
    expect(
      mostlyMadeUp(
        "朝はいつも静かだ。コーヒーをいれて窓を開けると、遠くで電車の音がする。今日も一日がゆっくりと始まる。まだ誰も起きていない。",
        "静かな朝について書いて",
        "",
      ),
    ).toBe(true);
  });

  it("isn't one from what they gave, short or long, now or before, or in another language", () => {
    expect(
      mostlyMadeUp(
        "Fixed my bike today. New chain, works again.",
        "write a post: fixed my bike today, new chain, works again",
        "",
      ),
    ).toBe(false);
    expect(mostlyMadeUp(essay, "write that up as a post", essay)).toBe(false);
    expect(
      mostlyMadeUp(
        "Arranjei a bicicleta hoje. Corrente nova, já anda.",
        "post in portuguese: fixed my bike today, new chain, works again",
        "",
      ),
    ).toBe(false);
    expect(mostlyMadeUp("gm nostr ☀️", "gm", "")).toBe(false);
  });
});

describe("a subject, and nothing said about it", () => {
  const essay =
    "Slow mornings are where the day decides what it wants to be. Coffee cools, light moves, and nobody asks anything of anyone.";
  const draft = () => drafts({ text: essay });

  it("holds every draft of one answer, and lets the next by", async () => {
    const three = { text: null, toolCalls: [1, 2, 3].flatMap(() => draft().toolCalls) };
    const { posts, told } = await turn("write three posts about slow mornings", [three, says("What about them?")]);
    expect(posts).toEqual([]);
    expect(told).toHaveLength(3);
    const again = await turn("write three posts about slow mornings", [three, draft()]);
    expect(again.posts).toHaveLength(1);
  });

  it("isn't asked about again once they have answered, in whatever script they were asked", async () => {
    const asked: AgentMessage[] = [
      { role: "user", text: "اكتب منشورا عن الصباح" },
      { role: "assistant", text: "ماذا تريد أن تقول عنه؟", toolCalls: [] },
    ];
    expect((await turn("أحبه", [draft()], {}, asked)).posts).toHaveLength(1);
  });

  it("isn't drafted the first time: the person is asked", async () => {
    const { posts, told, reply } = await turn("write a post about slow mornings", [
      draft(),
      says("What do you want to say about them?"),
    ]);
    expect(posts).toEqual([]);
    expect(told[0]).toMatchObject({ status: "problems", message: expect.stringContaining("ask them") });
    expect(reply).toBe("What do you want to say about them?");
  });

  it("is drafted the second, as they may have said to go ahead, and once they have been asked", async () => {
    expect((await turn("just write a post about slow mornings", [draft(), draft()])).posts).toHaveLength(1);
    const history: AgentMessage[] = [
      { role: "user", text: "write a post about slow mornings" },
      { role: "assistant", text: "What do you want to say?", toolCalls: [] },
    ];
    expect((await turn("anything", [draft()], {}, history)).posts).toHaveLength(1);
  });
});
