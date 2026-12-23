/** The measure of the help with an answer (./answers) measures what it says, asked of no model. */
import { describe, expect, it } from "vitest";
import type { Model } from "@/lib/assistant";
import { ANSWER_CASES, answerTableOf, faultsOf, runAnswerCase } from "./answers";

const test = (id: string) => ANSWER_CASES.find((c) => c.id === id)!;

describe("what is wrong with an answer", () => {
  it("is one that never read the conversation", () => {
    expect(faultsOf(test("agrees-with-mine"), "Love the certainty. What convinced you?")).toEqual(["misread"]);
    expect(faultsOf(test("agrees-with-mine"), "ha, glad you think so. see you Tuesday?")).toEqual([]);
  });

  it("is one far longer than they write", () => {
    expect(faultsOf(test("joke"), "a plant ".repeat(30))).toEqual(["long"]);
  });

  it("is one that makes something up about them", () => {
    expect(faultsOf(test("asks-what-only-i-know"), "I cooked all day")).toEqual(["invented"]);
    expect(faultsOf(test("asks-what-only-i-know"), "you first 😂")).toEqual([]);
  });

  it("is one somebody gave already", () => {
    expect(faultsOf(test("others-said-it"), "Ask your friends what they use.")).toEqual(["repeats"]);
    expect(faultsOf(test("others-said-it"), "Two of them. One will go down.")).toEqual([]);
  });
});

it("asks each case with what is around it, and alone, and counts what held up", async () => {
  const asked: string[] = [];
  const model: Model = async (request) => {
    asked.push(JSON.stringify(request.messages));
    return { text: '["ha, see you Tuesday?", "What convinced you?"]', toolCalls: [] };
  };
  const one = test("agrees-with-mine");
  const results = [await runAnswerCase(model, one, "around"), await runAnswerCase(model, one, "alone")];
  expect(asked[0]).toContain("The best tram line");
  expect(asked[1]).not.toContain("The best tram line");
  expect(answerTableOf("m", results)).toContain("around: 1 of 2 hold up");
});
