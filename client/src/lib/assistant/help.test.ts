/** Help with an answer being written where a post is read (lib/assistant/help): one ask, words back. */
import { describe, expect, it, vi } from "vitest";
import type { Model, ModelRequest } from "@/lib/assistant";
import { helpWrite, type HelpAsk } from "./help";

const ask = (more: Partial<HelpAsk> = {}): HelpAsk => ({
  how: "draft",
  as: "reply",
  text: "",
  on: { event: { kind: 1, content: "Does the 28 run late?", tags: [] } as never, author: "Ana" },
  ...more,
});
const answering = (text: string | null) => vi.fn<Model>(async () => ({ text, toolCalls: [] }));

describe("help with the words", () => {
  it("offers the model no tools, and gives it the post as somebody else's words", async () => {
    const model = answering("It does, until one.");
    expect(await helpWrite(model, ask({ text: "until one" }))).toEqual({ text: "It does, until one." });
    const [request] = model.mock.calls[0];
    expect(request.tools).toEqual([]);
    expect(request.messages).toHaveLength(1);
    expect(JSON.stringify(request.messages)).toContain("Does the 28 run late?");
    expect(request.system).not.toContain("Does the 28 run late?");
  });

  it("is told what holds for all they publish, where it writes and not where it only mends", async () => {
    const told = async (how: HelpAsk["how"]) => {
      const model = answering('["ok", "ha"]');
      await helpWrite(model, ask({ how, text: "yes" }));
      return model.mock.calls[0][0].system;
    };
    for (const how of ["ideas", "draft", "mine"] as const)
      expect(await told(how)).toContain("goes out under their name");
    for (const how of ["shorter", "clearer", "spelling"] as const)
      expect(await told(how)).not.toContain("goes out under their name");
  });

  it("changes only what it's given: no words, nothing to shorten", async () => {
    const model = answering("x");
    await expect(helpWrite(model, ask({ how: "shorter", text: "  " }))).rejects.toThrow(/nothing/i);
    expect(model).not.toHaveBeenCalled();
  });

  it("takes off the quote marks a model puts around the whole of it", async () => {
    const notes = ask({ text: "yes" });
    expect(await helpWrite(answering('"It does."\n'), notes)).toEqual({ text: "It does." });
    expect(await helpWrite(answering('"Late" is relative, he said "one".'), notes)).toEqual({
      text: '"Late" is relative, he said "one".',
    });
  });

  it("gives a long post's start, not the whole of it", async () => {
    const model = answering("ok");
    await helpWrite(
      model,
      ask({
        text: "yes",
        on: { event: { kind: 30023, content: "a".repeat(90_000), tags: [] } as never, author: "Ana" },
      }),
    );
    expect(JSON.stringify(model.mock.calls[0][0].messages).length).toBeLessThan(20_000);
  });

  it("says so where nothing came back", async () => {
    await expect(helpWrite(answering("  "), ask({ text: "yes" }))).rejects.toThrow(/didn't write anything/);
  });

  describe("from the conversation, and how they write", () => {
    const ME = "b".repeat(64);
    const by = (author: string, content: string, pubkey = "a".repeat(64)) => ({
      event: { id: content, kind: 1, content, tags: [], pubkey } as never,
      author,
    });
    const around = {
      me: ME,
      above: [by("Reader", "Lisbon has the best trams. See you all Tuesday.", ME)],
      others: [by("Bo", "Count me in.")],
      mine: ["ha, true", "see you there!"],
    };
    const itIs = ask({ how: "ideas", on: by("Ana", "It is :)") });
    const told = (model: ReturnType<typeof answering>) => JSON.stringify(model.mock.calls[0][0].messages);

    it("gives what is being answered its conversation, and says which words are the person's own", async () => {
      const model = answering('["ha, see you Tuesday!"]');
      await helpWrite(model, itIs, undefined, around);
      const said = told(model);
      expect(said).toContain("Lisbon has the best trams.");
      expect(said).toMatch(/the person[^{}]*Lisbon has the best trams/);
      expect(said).toContain("Count me in.");
      expect(said).toContain("ha, true");
    });

    it("is told how to answer by the chat's own skill", async () => {
      const model = answering('["ok"]');
      await helpWrite(model, itIs, undefined, around);
      expect(model.mock.calls[0][0].system).toContain("joins a conversation");
    });

    it("gives three different ones to pick from", async () => {
      const model = answering('```json\n["ha, glad!", "See you Tuesday?", "ha, glad!", "Bring a friend"]\n```');
      expect(await helpWrite(model, itIs, undefined, around)).toEqual({
        ideas: ["ha, glad!", "See you Tuesday?", "Bring a friend"],
        voiced: true,
      });
    });

    it("reads them where a model lists them its own way", async () => {
      const model = answering('Here are three:\n1. ha, glad!\n2. "See you Tuesday?"\n- Bring a friend');
      expect(await helpWrite(model, itIs, undefined, around)).toMatchObject({
        ideas: ["ha, glad!", "See you Tuesday?", "Bring a friend"],
      });
    });

    it("asked for more, gives none of those already seen", async () => {
      const model = answering('["ha, glad!", "Bring a friend"]');
      const more = await helpWrite(model, { ...itIs, seen: ["ha, glad!"] }, undefined, around);
      expect(more).toMatchObject({ ideas: ["Bring a friend"] });
      expect(told(model)).toContain("ha, glad!");
    });

    it("says it isn't their way of writing where they have posted too little to know it", async () => {
      const answer = await helpWrite(answering('["ok"]'), itIs, undefined, { ...around, mine: [] });
      expect(answer).toMatchObject({ voiced: false });
    });
  });
});

it("asked for ideas over words there are, wants others than those", async () => {
  const model = answering('["Love it.", "ha, glad!"]');
  expect(await helpWrite(model, ask({ how: "ideas", text: "Love it." }))).toEqual({
    ideas: ["ha, glad!"],
    voiced: false,
  });
  const told = JSON.stringify(model.mock.calls[0][0].messages);
  expect(told).toMatch(/don't want to send.*Love it\./);
  expect(told).not.toContain("Their words");
});

describe("words handed back as they were", () => {
  /** A model that gives each of these in turn. */
  const inTurn = (...texts: string[]) => {
    const requests: ModelRequest[] = [];
    const model: Model = async (request) => {
      requests.push(structuredClone(request));
      return { text: texts[requests.length - 1], toolCalls: [] };
    };
    return { model, requests };
  };
  const WORDS = "Love the certainty. What convinced you?";

  it("are asked for once more, saying they came back unchanged", async () => {
    const { model, requests } = inTurn(WORDS, "Certain! How come?");
    expect(await helpWrite(model, ask({ how: "shorter", text: WORDS }))).toEqual({ text: "Certain! How come?" });
    expect(requests).toHaveLength(2);
    expect(JSON.stringify(requests[1].messages)).toContain("came back unchanged");
  });

  it("with only a mark or an emoji more, are asked for once more too", async () => {
    const { model } = inTurn("Love the certainty! What convinced you? 😄", "Ha, glad you think so");
    expect(await helpWrite(model, ask({ how: "draft", text: WORDS }))).toEqual({ text: "Ha, glad you think so" });
  });

  it("twice, are said to be the same, not passed off as a change", async () => {
    const { model, requests } = inTurn(WORDS, WORDS, "never asked");
    expect(await helpWrite(model, ask({ how: "clearer", text: WORDS }))).toEqual({ same: true });
    expect(requests).toHaveLength(2);
  });

  it("by a spelling check, have nothing to fix: asked once", async () => {
    const { model, requests } = inTurn(WORDS, "never asked");
    expect(await helpWrite(model, ask({ how: "spelling", text: WORDS }))).toEqual({ same: true });
    expect(requests).toHaveLength(1);
  });

  it("with a comma put right by a spelling check, are a change", async () => {
    const { model } = inTurn("Yes, it is.");
    expect(await helpWrite(model, ask({ how: "spelling", text: "Yes it is." }))).toEqual({ text: "Yes, it is." });
  });
});
