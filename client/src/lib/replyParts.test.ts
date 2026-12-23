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

  it("keeps the code of a fence on one line, which has no language", () => {
    expect(replyParts("Run ```npm install foo``` then restart.")).toEqual([
      { code: false, text: "Run" },
      { code: true, text: "npm install foo" },
      { code: false, text: "then restart." },
    ]);
    expect(replyParts("```js title=x.js\nlet a;\n```")).toEqual([{ code: true, text: "let a;" }]);
  });

  it("drops the marks of bold from the words, which are shown plain, and never from code", () => {
    expect(replyParts("Press **Save search** beside it.\n```js\na = b ** c ** d\n```")).toEqual([
      { code: false, text: "Press Save search beside it." },
      { code: true, text: "a = b ** c ** d" },
    ]);
    expect(replyParts("2 ** 3 and 4 ** 5")).toEqual([{ code: false, text: "2 ** 3 and 4 ** 5" }]);
  });
});
