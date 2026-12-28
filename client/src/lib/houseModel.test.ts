// @vitest-environment jsdom
// The server this build names is read from the page (test/setup.ts gives it http://test.invalid).
import { describe, expect, it } from "vitest";
import { backIn, houseKey, houseRefusal, houseRoot, houseModelFor, isHouse, readHouseModel } from "./houseModel";

const ROOT = "http://test.invalid/user/ai/v1";

const answering = (status: number, body: unknown) => {
  const asked: string[] = [];
  const fetcher = async (url: string) => {
    asked.push(url);
    return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  };
  return Object.assign(fetcher, { asked });
};

const refusal = (status: number, headers: Record<string, string>) => new Response(null, { status, headers });

describe("Brainstorm AI's address", () => {
  it("is the server's reader route, spoken of as a key with no key", () => {
    expect(houseRoot()).toBe(ROOT);
    expect(houseKey()).toEqual({ key: "", url: ROOT });
  });

  it("is told from any other, with or without a closing slash", () => {
    expect(isHouse(ROOT)).toBe(true);
    expect(isHouse(`${ROOT}/`)).toBe(true);
    expect(isHouse("https://openrouter.ai/api/v1")).toBe(false);
    expect(isHouse(`${ROOT}/chat/completions`)).toBe(false);
    expect(isHouse("")).toBe(false);
    expect(isHouse(null)).toBe(false);
  });
});

describe("readHouseModel", () => {
  it("is ready with the first model the server lists, asked at its models route", async () => {
    const fetcher = answering(200, { object: "list", data: [{ id: "brainstorm-observer" }, { id: "other" }] });
    expect(await readHouseModel(fetcher)).toEqual({ status: "ready", model: "brainstorm-observer" });
    expect(fetcher.asked).toEqual([`${ROOT}/models`]);
  });

  it("knows the chat models a server lists by what each is for", async () => {
    const listed = [
      { id: "brainstorm-observer" },
      { id: "brainstorm-chat-reasoning", use: "reasoning" },
      { id: "brainstorm-chat-agent", use: "agent" },
      { id: "brainstorm-chat", use: "chat" },
    ];
    const ready = {
      status: "ready" as const,
      model: "brainstorm-observer",
      agent: "brainstorm-chat-agent",
      quick: "brainstorm-chat",
      reasoning: "brainstorm-chat-reasoning",
    };
    expect(await readHouseModel(answering(200, { data: listed }))).toEqual(ready);
    // The paper's is the one with no use, wherever it is listed.
    expect(await readHouseModel(answering(200, { data: [...listed].reverse() }))).toEqual(ready);
    expect(houseModelFor(ready, "chat")).toBe("brainstorm-chat-agent");
    expect(houseModelFor(ready, "reasoning")).toBe("brainstorm-chat-reasoning");
    expect(houseModelFor(ready, "words")).toBe("brainstorm-chat");
    expect(houseModelFor(ready, "photo")).toBe("brainstorm-observer");
  });

  it("does every job with its one model where the server lists no others", () => {
    const ready = { status: "ready" as const, model: "brainstorm-observer" };
    for (const job of ["chat", "reasoning", "words", "photo"] as const)
      expect(houseModelFor(ready, job)).toBe(ready.model);
  });

  it("is off where the server doesn't offer it, isn't open to the account, or lists nothing to use", async () => {
    expect(await readHouseModel(answering(404, { detail: "Not Found" }))).toEqual({ status: "off" });
    expect(await readHouseModel(answering(401, {}))).toEqual({ status: "off" });
    expect(await readHouseModel(answering(403, {}))).toEqual({ status: "off" });
    expect(await readHouseModel(answering(200, { data: [] }))).toEqual({ status: "off" });
    expect(await readHouseModel(answering(200, { data: [{ id: "" }, { id: 7 }] }))).toEqual({ status: "off" });
    expect(await readHouseModel(answering(200, "not a list"))).toEqual({ status: "off" });
  });

  it("is unreachable, not off, where the server erred, was busy or didn't answer: it may well offer it", async () => {
    expect(await readHouseModel(answering(503, {}))).toEqual({ status: "unreachable" });
    expect(await readHouseModel(answering(502, {}))).toEqual({ status: "unreachable" });
    expect(await readHouseModel(answering(429, {}))).toEqual({ status: "unreachable" });
    const offline = (async () => Promise.reject(new TypeError("Failed to fetch"))) as unknown as Parameters<
      typeof readHouseModel
    >[0];
    expect(await readHouseModel(offline)).toEqual({ status: "unreachable" });
  });
});

describe("backIn", () => {
  it("says a Retry-After in the unit a person would", () => {
    expect(backIn("30")).toBe("in about 30 seconds");
    expect(backIn("600")).toBe("in about 10 minutes");
    expect(backIn(String(3 * 3600))).toBe("in about 3 hours");
    expect(backIn(String(4 * 86_400))).toBe("in about 4 days");
  });

  it("says nothing where there is no time to say", () => {
    expect(backIn(null)).toBe("");
    expect(backIn("")).toBe("");
    expect(backIn("0")).toBe("");
    expect(backIn("soon")).toBe("");
  });
});

describe("houseRefusal", () => {
  it("says a plan's AI is used up, when it's back, and where to add a model of one's own", () => {
    const said = houseRefusal(refusal(429, { "X-Reason": "ai-token-quota", "Retry-After": "7200" }));
    expect(said).toBe(
      "You've used the Brainstorm AI your plan includes for now. It's back in about 2 hours, or add your own model in Settings › Assistants › AI model.",
    );
  });

  it("says a plan with no AI includes none, as a quota with no time to wait for", () => {
    expect(houseRefusal(refusal(429, { "X-Reason": "ai-token-quota" }))).toBe(
      "Your plan doesn't include Brainstorm AI. To use AI, add your own model in Settings › Assistants › AI model.",
    );
  });

  it("says it's busy for a rate or a full house, with when to try again", () => {
    for (const reason of ["ai-reader-rate", "ai-reader-busy", "ai-gateway-busy"]) {
      expect(houseRefusal(refusal(429, { "X-Reason": reason, "Retry-After": "10" }))).toBe(
        "Brainstorm AI is busy. Try again in about 10 seconds.",
      );
    }
    expect(houseRefusal(refusal(503, { "X-Reason": "ai-gateway-busy" }))).toBe(
      "Brainstorm AI is busy. Try again shortly.",
    );
  });

  it("says when it can't be used or isn't answering", () => {
    expect(houseRefusal(refusal(503, { "X-Reason": "ai-usage-unavailable" }))).toMatch(/can't be used right now/);
    expect(houseRefusal(refusal(502, { "X-Reason": "soundai-unreachable" }))).toMatch(/isn't answering right now/);
  });

  it("leaves any other answer to the caller", () => {
    expect(houseRefusal(refusal(422, {}))).toBeNull();
    expect(houseRefusal(refusal(429, { "X-Reason": "something-else" }))).toBeNull();
  });
});
