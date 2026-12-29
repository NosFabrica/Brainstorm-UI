/** A post's words as an article's, and back. */
import { describe, expect, it } from "vitest";
import { newArticle } from "@/lib/articles/article";
import { articleAsText, isOnlyWords, kindOf, pieceOf, textAsStory, wordsIn, wordsMade, type Piece } from "./turnInto";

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

describe("an event or a poll from words, and back", () => {
  const post = (text: string, more = {}): Piece => pieceOf({ id: "a", text, people: [], at: 1, ...more });

  it("takes a post's first line for an event's title, and the rest for what is said about it", () => {
    expect(wordsMade("event", post("Tram night\n\nBring a coat.\nWe ride the 28."), "Europe/Lisbon")).toEqual({
      text: "Tram night",
      makes: { what: "event", date: "", time: "", zone: "Europe/Lisbon", about: "Bring a coat.\nWe ride the 28." },
    });
    const long = "a ".repeat(80).trim();
    expect(wordsMade("event", post(long), "Europe/Lisbon")).toMatchObject({ text: "", makes: { about: long } });
  });

  it("takes all of it for a poll's question", () => {
    expect(wordsMade("poll", post("Which line?\nThe pretty one."), "Europe/Lisbon")).toMatchObject({
      text: "Which line?\nThe pretty one.",
      makes: { what: "poll", options: ["", ""] },
    });
  });

  it("gives the words back, and says when there is more to it than those", () => {
    const event = post("Tram night", {
      makes: { what: "event", date: "", time: "", zone: "UTC", about: "Bring a coat." },
    });
    expect(wordsIn(event)).toEqual({ title: "Tram night", text: "Bring a coat." });
    expect([kindOf(event), isOnlyWords(event)]).toEqual(["event", true]);
    expect(isOnlyWords(post("Tram night", { makes: { what: "event", date: "2027-01-08", zone: "UTC" } }))).toBe(false);
    const poll = post("Which line?", { makes: { what: "poll", options: ["The 28", "", "The 15"] } });
    expect(wordsIn(poll)).toEqual({ title: "Which line?", text: "The 28\nThe 15" });
    expect([kindOf(poll), isOnlyWords(poll)]).toEqual(["poll", false]);
  });
});
