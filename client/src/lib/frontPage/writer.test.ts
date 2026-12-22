import { describe, expect, it } from "vitest";
import {
  THIN_DAY,
  THIN_DAY_LINE,
  authHeaders,
  chatRequest,
  editionHeader,
  extractDocument,
  isWholePage,
  parseStreamLine,
  rankModels,
  readCompletion,
  unfinished,
  readModelIds,
  repairMessage,
  systemPrompt,
  userMessage,
} from "./writer";
import type { Corpus } from "./corpus";
import { emptyContext } from "./edition";
import type { InterestPosts } from "./interests";
import brief from "./editorial.md?raw";
import { createHash } from "node:crypto";
import { HOUSE_CSS, HOUSE_CSS_FOR_WRITER, houseCssForWriter } from "./plan";

const openRouter = { key: "sk-or-v1-x", url: "https://openrouter.ai/api/v1" };
const anthropic = { key: "sk-ant-x", url: "https://api.anthropic.com/v1" };

describe("the prompt", () => {
  it("carries the stylesheet's rules and layout list, not its maintainer notes, byte for byte as Amethyst does", () => {
    expect(HOUSE_CSS_FOR_WRITER).toBe(houseCssForWriter(HOUSE_CSS));
    expect(HOUSE_CSS_FOR_WRITER.length).toBeLessThan((HOUSE_CSS.length * 3) / 4);
    expect(HOUSE_CSS_FOR_WRITER).toMatch(/color-scheme: light/);
    expect(HOUSE_CSS_FOR_WRITER).toMatch(/\.agate \{/);
    expect(HOUSE_CSS_FOR_WRITER).toMatch(/LAYOUTS THE MARKUP CAN USE/);
    expect(HOUSE_CSS_FOR_WRITER).toMatch(/figure\.whole/);
    expect(HOUSE_CSS_FOR_WRITER).not.toMatch(/THE FOLIO GOES ON TOP/);
    expect(HOUSE_CSS_FOR_WRITER).not.toMatch(/\n\n/);
    // Amethyst's `HOUSE_CSS_FOR_WRITER` (commons/frontpage/HouseCss.kt) is these bytes: change both together.
    expect(createHash("sha256").update(HOUSE_CSS_FOR_WRITER, "utf8").digest("hex")).toBe(
      "b5ba4b049c5c023289ed2bdc33bc0dbf330ebce5982f91e2414fbdc81bc59b7a",
    );
  });

  it("is the brief, then the light-only house stylesheet for reference", () => {
    const prompt = systemPrompt();
    expect(prompt).toBe(
      `\n${brief}\n\n## The house stylesheet\n\nFor reference: the app puts this into your page's \`<style id="house">\`. Do not copy it.\n\n\`\`\`css\n${HOUSE_CSS_FOR_WRITER}\n\`\`\``,
    );
    expect(prompt).not.toMatch(/Corrections for this harness/);
    expect(prompt).toMatch(/You are the editor of a one-reader daily newspaper/);
    expect(prompt).toMatch(/color-scheme: light/);
    // The edition is light only, and the writer is shown no dark theme. The reader's frame
    // has one of its own, set over the edition afterwards (./skin.ts).
    expect(prompt).not.toMatch(/@media \(prefers-color-scheme: dark\)/);
    expect(prompt).not.toMatch(/data-theme="dark"\] \{/);
  });

  it("delimits the corpus as data and keeps the reader's name outside it", () => {
    const message = userMessage("THE DIGEST", "Vitor");
    expect(message).toMatch(/<corpus>\nTHE DIGEST\n<\/corpus>/);
    expect(message.indexOf("Reader: Vitor")).toBeLessThan(message.indexOf("<corpus>"));
  });

  it("names the reader's language outside the corpus, and only when there is one", () => {
    const message = userMessage("THE DIGEST", "Vitor", "pt-BR");
    expect(message.indexOf("Language: pt-BR")).toBeLessThan(message.indexOf("<corpus>"));
    expect(userMessage("THE DIGEST", "Vitor", null)).not.toMatch(/Language:/);
  });

  it("the repair message lists every violation", () => {
    const text = repairMessage([{ kind: "QUOTE", detail: "not found verbatim", excerpt: "made up" }]);
    expect(text).toMatch(/- QUOTE: not found verbatim\n {2}made up/);
  });
});

describe("the request", () => {
  it("is Chat Completions with a bearer key", () => {
    const { url, init } = chatRequest(openRouter, "anthropic/claude-sonnet-4.5", [], true);
    expect(url).toBe("https://openrouter.ai/api/v1/chat/completions");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer sk-or-v1-x");
    const body = JSON.parse(init.body as string);
    expect(body).toMatchObject({
      model: "anthropic/claude-sonnet-4.5",
      stream: true,
      stream_options: { include_usage: true },
    });
    // No limit asked for: none is sent (the print always asks for one).
    expect(body.max_tokens).toBeUndefined();
  });

  it("tells Anthropic it is a web page calling it directly, and asks for room", () => {
    expect(authHeaders(anthropic)).toMatchObject({
      "x-api-key": "sk-ant-x",
      "anthropic-version": "2023-06-01",
      "anthropic-dangerous-direct-browser-access": "true",
    });
    expect(JSON.parse(chatRequest(anthropic, "m", [], false).init.body as string).max_tokens).toBeGreaterThan(8000);
  });

  it("a keyless local runner sends no Authorization", () => {
    expect(authHeaders({ key: "", url: "http://localhost:11434/v1" })).toEqual({});
  });
});

describe("the answer", () => {
  it("reads a stream line by line, with usage and [DONE]", () => {
    expect(parseStreamLine('data: {"choices":[{"delta":{"content":"<p>"}}]}').text).toBe("<p>");
    expect(parseStreamLine('data: {"choices":[],"usage":{"prompt_tokens":10,"completion_tokens":5}}').usage).toEqual({
      promptTokens: 10,
      completionTokens: 5,
    });
    expect(parseStreamLine("data: [DONE]").done).toBe(true);
    expect(parseStreamLine(": keep-alive").text).toBe("");
    expect(parseStreamLine(": OPENROUTER PROCESSING").alive).toBe(true);
    expect(parseStreamLine('data: {"choices":[{"delta":{"content":"x"}}]}').alive).toBe(false);
    expect(parseStreamLine("data: {broken").text).toBe("");
  });

  it("reads a non-streamed answer", () => {
    expect(readCompletion({ choices: [{ message: { content: "hi" } }], usage: { prompt_tokens: 1 } })).toEqual({
      text: "hi",
      usage: { promptTokens: 1, completionTokens: null },
      finishReason: null,
      error: null,
    });
    expect(readCompletion({ choices: [{ message: { content: "x" }, finish_reason: "length" }] }).finishReason).toBe(
      "length",
    );
    expect(readCompletion({ error: { message: "quota" } }).error).toBe("quota");
  });

  it("reads how a stream ends: its finish_reason, or an error frame", () => {
    expect(parseStreamLine('data: {"choices":[{"delta":{},"finish_reason":"length"}]}').finishReason).toBe("length");
    expect(parseStreamLine('data: {"error":{"message":"overloaded"}}').error).toBe("overloaded");
    expect(parseStreamLine('data: {"error":"boom"}').error).toBe("boom");
    expect(parseStreamLine('data: {"choices":[{"delta":{"content":"x"}}]}').error).toBeNull();
  });

  it("only a page that stopped on its own is whole", () => {
    expect(unfinished("stop", { required: true })).toBeNull();
    expect(unfinished(null, { required: false })).toBeNull();
    expect(unfinished(null, { required: true })).toMatch(/stopped before/);
    expect(unfinished("length", { required: false })).toMatch(/ran out of room/);
    expect(unfinished("tool_calls", { required: false })).toMatch(/ended early/);
  });

  it("strips a fence or a preamble around the document", () => {
    expect(extractDocument("```html\n<!doctype html><html><body>x</body></html>\n```")).toBe(
      "<!doctype html><html><body>x</body></html>",
    );
    expect(extractDocument("Here is your paper:\n<!DOCTYPE html><html></html>\nEnjoy!")).toBe(
      "<!DOCTYPE html><html></html>",
    );
  });

  it("knows a page that reaches its end from one that stops partway, or isn't a page", () => {
    expect(isWholePage("<!doctype html><html><body><p>x</p></body></html>")).toBe(true);
    // HTML lets either closing tag be left out; a page cut short has neither.
    expect(isWholePage("<!doctype html><body><p>x</p></BODY >")).toBe(true);
    expect(isWholePage("<html><p>x</p></html>")).toBe(true);
    expect(isWholePage("<!doctype html><html><body><p>The ferry sai")).toBe(false);
    expect(isWholePage("I can't write this page.")).toBe(false);
    expect(isWholePage("")).toBe(false);
  });
});

describe("choosing a model", () => {
  it("prefers a strong long-form writer, newest first, and never a non-chat model", () => {
    const ranked = rankModels([
      "text-embedding-3-large",
      "openai/gpt-4o-mini",
      "anthropic/claude-haiku-4.5",
      "anthropic/claude-sonnet-4",
      "anthropic/claude-sonnet-4.5",
      "meta-llama/llama-3.1-8b-instruct",
      "whisper-1",
    ]);
    expect(ranked[0]).toBe("anthropic/claude-sonnet-4.5");
    expect(ranked[1]).toBe("anthropic/claude-sonnet-4");
    expect(ranked).not.toContain("text-embedding-3-large");
    expect(ranked).not.toContain("whisper-1");
    expect(ranked.indexOf("anthropic/claude-haiku-4.5")).toBeGreaterThan(ranked.indexOf("anthropic/claude-sonnet-4"));
  });

  it("reads both shapes of a model list", () => {
    expect(readModelIds({ data: [{ id: "a" }, { id: "b" }] })).toEqual(["a", "b"]);
    expect(readModelIds({ models: [{ name: "models/gemini-2.5-pro" }] })).toEqual(["gemini-2.5-pro"]);
    expect(readModelIds(null)).toEqual([]);
  });
});

describe("parseStreamLine: thinking", () => {
  const line = (delta: unknown) => `data: ${JSON.stringify({ choices: [{ delta }] })}`;
  it("reads OpenRouter's reasoning_details once, not again from its plain reasoning", () => {
    const chunk = parseStreamLine(
      line({
        content: "",
        reasoning: "weighing the lead",
        reasoning_details: [{ type: "reasoning.text", text: "weighing the lead", index: 0 }],
      }),
    );
    expect(chunk.reasoning).toBe("weighing the lead");
    expect(chunk.text).toBe("");
  });

  it("reads a summary, skips an encrypted block, and falls back to the plain field", () => {
    expect(
      parseStreamLine(line({ reasoning_details: [{ type: "reasoning.summary", summary: "In short" }] })).reasoning,
    ).toBe("In short");
    expect(
      parseStreamLine(line({ reasoning: "plain", reasoning_details: [{ type: "reasoning.encrypted", data: "xx" }] }))
        .reasoning,
    ).toBe("plain");
    expect(parseStreamLine(line({ reasoning: "only plain" })).reasoning).toBe("only plain");
  });

  it("reads DeepSeek's reasoning_content", () => {
    expect(parseStreamLine(line({ content: null, reasoning_content: "step one" })).reasoning).toBe("step one");
    expect(parseStreamLine(line({ content: "<p>", reasoning_content: null })).reasoning).toBe("");
  });
});

describe("the reader's own name, topics and teams in the edition's header", () => {
  const MUSIC = { kind: "topic" as const, name: "Music", words: "music" };
  const SPACE = { kind: "topic" as const, name: "Space", words: "space" };
  const BENFICA = { kind: "team" as const, name: "Benfica", words: "benfica" };
  const post = { id: "1".repeat(64), pubkey: "bb".repeat(32), kind: 1, created_at: 1, content: "x", tags: [], sig: "" };
  const corpusWith = (interests: InterestPosts[] | undefined) =>
    ({
      observer: "aa".repeat(32),
      observerNpub: "npub1x",
      relay: "r",
      floor: 20,
      since: 0,
      until: 86_400,
      code: "ABC123",
      desks: {},
      control: [],
      overlap: 0,
      profiles: {},
      art: [],
      ...(interests ? { interests } : {}),
    }) as Corpus;

  it("prints the reader's name for the paper as its masthead, and says it is theirs to keep", () => {
    const standing = { masthead: "The Evening Relay", motto: null, sections: [] };
    const header = editionHeader("Vitor", null, {
      ...emptyContext(),
      paper: standing,
      readerMasthead: "The Lisbon Morning",
    });
    const lines = header.split("\n");
    expect(lines[0]).toBe("Masthead: The Lisbon Morning");
    expect(lines[1]).toBe("The reader named this paper: print that name, and do not announce another.");
    expect(header).not.toMatch(/The Evening Relay/);
  });

  it("prints the reader's own line under the name, over the standing motto, and has no other announced", () => {
    const standing = { masthead: "The Evening Relay", motto: "All the news that fits a relay", sections: [] };
    const header = editionHeader("Vitor", null, {
      ...emptyContext(),
      paper: standing,
      readerMotto: "News from the people I trust",
    });
    const lines = header.split("\n");
    expect(lines[1]).toBe("Motto: News from the people I trust");
    expect(lines[2]).toBe(
      "The reader wrote this motto: print it under the name as it is, whatever the plan says, and do not announce another.",
    );
    expect(header).not.toMatch(/fits a relay/);
    // None from the reader: the standing one, and nothing said about it.
    const plain = editionHeader("Vitor", null, { ...emptyContext(), paper: standing, readerMotto: null });
    expect(plain.split("\n")[1]).toBe("Motto: All the news that fits a relay");
    expect(plain).not.toMatch(/reader wrote/);
  });

  it("a paper in a voice announces its motto every time, so the next one can keep it", () => {
    const paper = (motto: string | null) => ({ masthead: "The Purple Gazette", motto, sections: [] });
    const first = editionHeader("Vitor", null, { ...emptyContext(), paper: paper(null), voice: "letter" });
    expect(first).toContain("has no motto yet: write one");
    const later = editionHeader("Vitor", null, { ...emptyContext(), paper: paper("Dear reader"), voice: "letter" });
    expect(later).toContain("Motto: Dear reader\nAnnounce the motto you print");
    // The reader's own line is never announced, and the usual wording's header is as it was.
    const own = { ...emptyContext(), paper: paper(null), voice: "letter" as const, readerMotto: "Mine" };
    expect(editionHeader("Vitor", null, own)).not.toMatch(/no motto yet|Announce the motto/);
    for (const voice of [undefined, "plain" as const]) {
      const header = editionHeader("Vitor", null, { ...emptyContext(), paper: paper(null), voice });
      expect(header).toBe("Masthead: The Purple Gazette\nReader: Vitor");
    }
  });

  it("keeps the standing name, and says nothing more, when the reader named none", () => {
    const standing = { masthead: "The Evening Relay", motto: null, sections: [] };
    const header = editionHeader("Vitor", null, { ...emptyContext(), paper: standing });
    expect(header.split("\n")[0]).toBe("Masthead: The Evening Relay");
    expect(header).not.toMatch(/reader named/);
    expect(editionHeader("Vitor", null, { ...emptyContext(), paper: standing, readerMasthead: null })).toBe(header);
  });

  it("names the topics and teams that have posts, asks for a band and a box, and forbids invented scores", () => {
    const header = editionHeader(
      "Vitor",
      null,
      emptyContext(),
      corpusWith([
        { interest: MUSIC, events: [post] },
        { interest: SPACE, events: [] },
        { interest: BENFICA, events: [post] },
      ]),
    );
    expect(header).toContain("The reader's topics with posts today: Music");
    expect(header).toContain("The reader's teams with posts today: Benfica");
    expect(header).toContain("Quiet today, leave out: Space");
    expect(header).toMatch(/a band headed "Your topics"/);
    expect(header).toMatch(/a box headed "Your teams"/);
    // The lead opens the page; what the reader asked to watch comes after the news.
    expect(header).toContain("below the day's news");
    expect(header).not.toMatch(/high on the page/);
    expect(header).toMatch(/never give a fixture, a score, a result or a date that is not in a post/);
    // The search matches words, not meanings: a person called Chelsea is not the club.
    expect(header).toContain(
      "The posts were found by their words, so check each is about what the reader means: " +
        "leave out one about a person, a place or a thing that only shares the name, " +
        "and if that leaves a topic or a team with nothing, leave it out too.",
    );
    // Ours, so above the corpus and outside it.
    expect(header).not.toMatch(/<corpus>/);
  });

  it("names the outlets with posts, asks for one box for them all, and holds the writer to what the posts say", () => {
    const GUARDIAN = {
      kind: "outlet" as const,
      name: "The Guardian",
      words: "theguardian.com",
      site: "theguardian.com",
    };
    const NPR = { kind: "outlet" as const, name: "NPR", words: "npr.org", site: "npr.org" };
    const header = editionHeader(
      "Vitor",
      null,
      emptyContext(),
      corpusWith([
        { interest: MUSIC, events: [post] },
        { interest: GUARDIAN, events: [post] },
        { interest: NPR, events: [] },
      ]),
    );
    expect(header).toContain("The reader's outlets with posts today: The Guardian");
    expect(header).toContain("Quiet today, leave out: NPR");
    expect(header).toMatch(/a box headed "Your outlets" with a short item for each outlet named above/);
    expect(header).toContain(`data-personal="outlets" on the outlets box's outermost element`);
    expect(header).toContain(`from "The reader's topics, teams and outlets" in the corpus`);
    // The writer reads the post, not the story it links to.
    expect(header).toContain(
      "An outlet's posts each link to a story on its site: say who shared it and what they said of it, " +
        "and report nothing of the story that the post does not say.",
    );
  });

  it("tells the writer whose picture may stand with the lead, when there are pictures", () => {
    const line =
      "The lead's picture comes from a post the lead itself cites, set under its headline; with none, the lead runs without one.";
    const bare = corpusWith(undefined);
    const art = [{ id: "art-1", eventId: "a".repeat(64) }] as unknown as Corpus["art"];
    expect(editionHeader("Vitor", null, emptyContext(), { ...bare, art })).toContain(line);
    expect(editionHeader("Vitor", null, emptyContext(), { ...bare, art: [] })).not.toContain("The lead's picture");
  });

  it("asks only for what there is: no box without a team's posts, nothing at all on a quiet day", () => {
    const topicsOnly = editionHeader("Vitor", null, emptyContext(), corpusWith([{ interest: MUSIC, events: [post] }]));
    expect(topicsOnly).toMatch(/a band headed "Your topics"/);
    expect(topicsOnly).not.toMatch(/Your teams/);

    const quiet = editionHeader(
      "Vitor",
      null,
      emptyContext(),
      corpusWith([
        { interest: MUSIC, events: [] },
        { interest: BENFICA, events: [] },
      ]),
    );
    expect(quiet).toContain("The reader's topics and teams were quiet today (Music · Benfica): run nothing for them.");
    expect(quiet).not.toMatch(/Your topics|Your teams/);

    const none = editionHeader("Vitor", null, emptyContext(), corpusWith(undefined));
    expect(none).not.toMatch(/topics|teams/);
  });

  it("tells the writer a thin day is one column, and only a thin day", () => {
    const at = (kept: number) => editionHeader("Vitor", null, emptyContext(), null, { read: kept, voices: 1, kept });
    expect(at(1).split("\n")).toContain(THIN_DAY_LINE);
    expect(at(THIN_DAY).split("\n")).toContain(THIN_DAY_LINE);
    expect(at(THIN_DAY + 1)).not.toContain(THIN_DAY_LINE);
    expect(editionHeader("Vitor", null, emptyContext())).not.toContain(THIN_DAY_LINE);
    // It stands on its own: it names nothing the brief would have to say too.
    expect(THIN_DAY_LINE).not.toContain("the brief");
  });
});
