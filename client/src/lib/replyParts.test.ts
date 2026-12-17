import { describe, expect, it } from "vitest";
import { replyParts } from "./replyParts";

describe("a reply as words and code", () => {
  it("is words alone where there is no fence", () => {
    expect(replyParts("Just words.")).toEqual([{ code: false, text: "Just words." }]);
  });

  it("splits fenced code from the words around it, without the fence or its language", () => {
    expect(replyParts("Try this:\n```ts\nconst a = 1;\n```\nThen run it.")).toEqual([
      { code: false, text: "Try this:" },
      { code: true, text: "const a = 1;" },
      { code: false, text: "Then run it." },
    ]);
  });

  it("takes an unclosed fence as code to the end: an answer cut short", () => {
    expect(replyParts("Here:\n```py\nprint(1)\n")).toEqual([
      { code: false, text: "Here:" },
      { code: true, text: "print(1)" },
    ]);
  });
});
