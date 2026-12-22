// @vitest-environment jsdom
// Brainstorm AI's address is the server this build names, read from the page (test/setup.ts).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { sent, answer } = vi.hoisted(() => ({
  sent: [] as { url: string; init: RequestInit }[],
  answer: { current: null as null | (() => Response | Promise<Response>) },
}));
// The session goes with a call through services/api/core, tested there: here, it is a fetch kept.
vi.mock("@/services/api/core", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  authenticatedFetch: async (url: string, init: RequestInit) => {
    sent.push({ url, init });
    return answer.current!();
  },
}));

import { carriesExtras, chatRequestBody, type ChatMessage } from "@/lib/frontPage/writer";
import type { Corpus } from "@/lib/frontPage/corpus";
import { emptyContext } from "@/lib/frontPage/edition";
import { fetchModelList, planFailureFallsBack, printFrontPage, writePage, WriterError } from "./frontPage";

const HOUSE = "http://test.invalid/user/ai/v1";
const KEY = { key: "", url: HOUSE };
const messages: ChatMessage[] = [
  { role: "system", content: "Write the paper.", prefix: "The corpus." },
  { role: "user", content: "Today." },
];
const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } });

beforeEach(() => {
  sent.length = 0;
  answer.current = null;
});

afterEach(() => vi.useRealTimers());

describe("a print's request to Brainstorm AI", () => {
  it("always carries a limit, at most its own, and nothing the gateway would refuse", () => {
    const body = chatRequestBody(HOUSE, "brainstorm-observer", messages, true, { maxTokens: 64_000, effort: "deep" });
    expect(Object.keys(body).sort()).toEqual(["max_tokens", "messages", "model", "stream", "stream_options"]);
    expect(body.max_tokens).toBe(32_000);
    expect(body.stream_options).toEqual({ include_usage: true });
    expect(JSON.stringify(body)).not.toContain("cache_control");

    expect(chatRequestBody(HOUSE, "m", messages, false).max_tokens).toBe(32_000);
    expect(chatRequestBody(HOUSE, "m", messages, false, { maxTokens: 4_000 }).max_tokens).toBe(4_000);
  });

  it("has no extras to take away on a refusal", () => {
    expect(carriesExtras(HOUSE, { maxTokens: 4_000, effort: "deep" })).toBe(false);
  });
});

describe("writePage, with Brainstorm AI", () => {
  it("goes with the reader's session, never a key", async () => {
    answer.current = () =>
      json(200, { choices: [{ message: { content: "<html>paper</html>" }, finish_reason: "stop" }] });
    const written = await writePage({ key: KEY, model: "brainstorm-observer", messages });
    expect(written.text).toBe("<html>paper</html>");
    expect(sent[0].url).toBe(`${HOUSE}/chat/completions`);
    expect((sent[0].init.headers as Record<string, string>).Authorization).toBeUndefined();
  });

  it("says a used-up plan in words, and the print doesn't go on to the page call", async () => {
    answer.current = () => json(429, { detail: "quota" }, { "X-Reason": "ai-token-quota", "Retry-After": "600" });
    const failed = await writePage({ key: KEY, model: "m", messages }).catch((e: unknown) => e);
    expect(failed).toBeInstanceOf(WriterError);
    expect((failed as WriterError).message).toBe(
      "You've used the Brainstorm AI your plan includes for now. It's back in about 10 minutes, or add your own model in Settings › Assistants › AI model.",
    );
    expect((failed as WriterError).code).toBe("ai-token-quota");
    expect(planFailureFallsBack(failed as WriterError)).toBe(false);
    // Refused, it is not asked again without the limit.
    expect(sent).toHaveLength(1);
  });

  it("asks again when its last call is still running", async () => {
    vi.useFakeTimers();
    answer.current = () =>
      sent.length < 3
        ? json(429, {}, { "X-Reason": "ai-reader-busy", "Retry-After": "10" })
        : json(200, { choices: [{ message: { content: "1. no" }, finish_reason: "stop" }] });
    const written = writePage({ key: KEY, model: "m", messages });
    await vi.advanceTimersByTimeAsync(6_000);
    expect((await written).text).toBe("1. no");
    expect(sent).toHaveLength(3);
  });

  it("stops waiting for a busy one when the print is called off", async () => {
    const off = new AbortController();
    answer.current = () => json(429, {}, { "X-Reason": "ai-reader-busy", "Retry-After": "10" });
    const written = writePage({ key: KEY, model: "m", messages, signal: off.signal });
    setTimeout(() => off.abort(), 10);
    await expect(written).rejects.toMatchObject({ name: "AbortError" });
    expect(sent).toHaveLength(1);
  });

  it("says busy, and lets the print go on as any busy provider", async () => {
    vi.useFakeTimers();
    answer.current = () => json(429, {}, { "X-Reason": "ai-reader-busy", "Retry-After": "10" });
    const asking = writePage({ key: KEY, model: "m", messages }).catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(14_000);
    const failed = (await asking) as WriterError;
    expect(failed.message).toBe("Brainstorm AI is busy. Try again in about 10 seconds.");
    expect(planFailureFallsBack(failed)).toBe(true);
  });

  it("names Brainstorm AI, not the reader's provider, for any other error", async () => {
    answer.current = () => json(500, { detail: "boom" });
    const failed = (await writePage({ key: KEY, model: "m", messages }).catch((e: unknown) => e)) as WriterError;
    expect(failed.message).toMatch(/^Brainstorm AI answered with an error \(500\)/);
    expect(failed.message).not.toContain("Your AI");
  });

  it("says it couldn't reach Brainstorm AI when the network fails, and a session in the way in a reader's words", async () => {
    answer.current = () => {
      throw new TypeError("Failed to fetch");
    };
    await expect(writePage({ key: KEY, model: "m", messages })).rejects.toThrow(
      "Couldn't reach Brainstorm AI from this page.",
    );
    answer.current = () => {
      throw Object.assign(new Error("Session deferred until the next user-initiated action"), {
        name: "SessionDeferredError",
      });
    };
    const asleep = (await writePage({ key: KEY, model: "m", messages }).catch((e: unknown) => e)) as WriterError;
    expect(asleep).toBeInstanceOf(WriterError);
    expect(asleep.message).toBe("Brainstorm AI answers when you're signed in: unlock your account, then try again.");
    // Not a connection lost, which a print would pick up again; and the page call would meet it too.
    expect((asleep as { connectionLost?: boolean }).connectionLost).toBeUndefined();
    expect(planFailureFallsBack(asleep)).toBe(false);
  });
});

describe("the check for posts that need care, with Brainstorm AI", () => {
  it("asks for one batch at a time: it answers one call of a reader's at once", async () => {
    const notes = Array.from({ length: 500 }, (_, i) => ({
      id: String(i).padStart(64, "0"),
      pubkey: "b".repeat(64),
      kind: 1,
      created_at: 1,
      content: `Post number ${i}`,
      tags: [],
      sig: "",
    }));
    const corpus = { desks: { notes }, profiles: {}, art: [] } as unknown as Corpus;
    let running = 0;
    let most = 0;
    answer.current = async () => {
      most = Math.max(most, ++running);
      await new Promise((r) => setTimeout(r, 5));
      running--;
      return json(200, { choices: [{ message: { content: "1. no" }, finish_reason: "stop" }] });
    };
    // Only the check is of interest: the print is called off once it is done.
    const off = new AbortController();
    await printFrontPage({
      key: KEY,
      model: "m",
      observer: "a".repeat(64),
      readerName: "R",
      resume: { context: emptyContext(), corpus },
      signal: off.signal,
      onEvent: (e) => e.type === "screened" && off.abort(),
    }).catch(() => {});
    expect(sent).toHaveLength(3);
    expect(most).toBe(1);
  });
});

describe("fetchModelList, for Brainstorm AI", () => {
  it("lists its one model with the reader's session", async () => {
    answer.current = () => json(200, { object: "list", data: [{ id: "brainstorm-observer", object: "model" }] });
    const list = await fetchModelList(KEY);
    expect(list.ids).toEqual(["brainstorm-observer"]);
    expect(sent[0].url).toBe(`${HOUSE}/models`);
  });
});
