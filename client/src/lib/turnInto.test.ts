/** A post's words as an article's, and back. */
import { describe, expect, it } from "vitest";
import { newArticle } from "@/lib/articles/article";
import { articleAsText, isOnlyWords, textAsStory } from "./turnInto";

describe("a post's words as a story", () => {
  it("keeps its lines and its paragraphs apart, and a list a list", () => {
    expect(textAsStory(["One\ntwo\n\nThree", "Four"])).toBe("One\\\ntwo\n\nThree\n\nFour");
    expect(textAsStory(["Bring:\n- tea\n- cake"])).toBe("Bring:\n- tea\n- cake");
  });
});

describe("an article's words as a post", () => {
  const text = (body: string, more = {}) => articleAsText({ ...newArticle("a"), body, ...more });
  it("leads with its title and subtitle, and leaves out the marks", () => {
    expect(text("The **28** stops at *12:52*.", { title: "Night trams", subtitle: "Who chose?" })).toBe(
      "Night trams\n\nWho chose?\n\nThe 28 stops at 12:52.",
    );
    expect(text("## Why\n\n> He said \\*no\\*")).toBe("Why\n\nHe said *no*");
    expect(text("One\\\ntwo")).toBe("One\ntwo");
  });
  it("keeps every address", () => {
    expect(text("See [the timetable](https://trams.test/28) and <https://trams.test>")).toBe(
      "See the timetable (https://trams.test/28) and https://trams.test",
    );
    expect(text("![A tram](https://photos.test/a.jpg)")).toBe("https://photos.test/a.jpg");
    expect(text("[https://a.test](https://a.test)")).toBe("https://a.test");
  });
  it("leaves code and sums as they are", () => {
    expect(text("```\na * b * c\n```")).toBe("a * b * c");
    expect(text("5 * 3 * 2, snake_case_name")).toBe("5 * 3 * 2, snake_case_name");
  });
});

describe("only words, so that nothing goes with it", () => {
  const post = { id: "p", text: "One", people: [], at: 1 };
  const article = { ...newArticle("a"), body: "One\n\nTwo" };
  it("is a post with nobody named in it, and no thread", () => {
    expect(isOnlyWords({ kind: "post", draft: post })).toBe(true);
    expect(isOnlyWords({ kind: "post", draft: { ...post, then: ["Two"] } })).toBe(false);
    const people = [{ name: "Ana", pubkey: "a".repeat(64), choices: [] }];
    expect(isOnlyWords({ kind: "post", draft: { ...post, people } })).toBe(false);
  });
  it("is an article with no title, photos or formatting", () => {
    expect(isOnlyWords({ kind: "article", draft: article })).toBe(true);
    expect(isOnlyWords({ kind: "article", draft: { ...article, title: "T" } })).toBe(false);
    expect(isOnlyWords({ kind: "article", draft: { ...article, body: "**One**" } })).toBe(false);
    expect(isOnlyWords({ kind: "article", draft: { ...article, cover: { url: "u", alt: "" } } })).toBe(false);
  });
});
