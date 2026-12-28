/** What an article becomes when it is published (NIP-23). */
import { npubEncode } from "nostr-tools/nip19";
import { describe, expect, it } from "vitest";
import { newArticle } from "./article";
import { articleTemplate, draftOf, writtenHere } from "./template";

const maria = "c".repeat(64);
const now = 1_766_400_000;
const draft = {
  ...newArticle("k3x9"),
  title: " Why the last tram leaves at one ",
  subtitle: "Who chose the hour?",
  body: `I asked nostr:${npubEncode(maria)}.\n\n## Four hours`,
  topics: ["Trams", "#lisbon", "trams"],
};
const tag = (tags: string[][], name: string) => tags.filter((t) => t[0] === name).map((t) => t[1]);

describe("a published article", () => {
  it("is a long-form event with its title, its line under it, its date and its topics", () => {
    const { kind, content, tags } = articleTemplate(draft, { now, hint: () => undefined });
    expect(kind).toBe(30023);
    expect(content).toBe(draft.body);
    expect(tag(tags, "title")).toEqual(["Why the last tram leaves at one"]);
    expect(tag(tags, "summary")).toEqual(["Who chose the hour?"]);
    expect(tag(tags, "published_at")).toEqual([String(now)]);
    expect(tag(tags, "t")).toEqual(["trams", "lisbon"]);
    expect(tag(tags, "p")).toEqual([maria]);
  });

  it("has an address made of its title and an ending of its own, whatever the title is written in", () => {
    const at = (title: string) =>
      tag(articleTemplate({ ...draft, title }, { now, hint: () => undefined }).tags, "d")[0];
    expect(at("Why the last tram leaves at one")).toBe("why-the-last-tram-leaves-at-one-k3x9");
    expect(at("Às vezes, não!")).toBe("as-vezes-nao-k3x9");
    expect(at("終電")).toBe("k3x9");
  });

  it("isn't one without a title and something under it", () => {
    const from = (over: object) => () => articleTemplate({ ...draft, ...over }, { now, hint: () => undefined });
    expect(from({ title: " " })).toThrow("Give it a title first.");
    expect(from({ body: "\n" })).toThrow("There's nothing written yet.");
    expect(tag(from({ subtitle: "" })().tags, "summary")).toEqual([]);
  });
});

describe("an article published before", () => {
  const event = {
    id: "e".repeat(64),
    pubkey: "a".repeat(64),
    sig: "s",
    kind: 30023,
    created_at: now,
    content: "Old words.",
    tags: [
      ["d", "my-own-address"],
      ["title", "Trams"],
      ["summary", "A line"],
      ["image", "https://example.com/tram.jpg"],
      ["published_at", "1700000000"],
      ["t", "trams"],
      ["zap", maria, "wss://relay.example.com", "1"],
      ["client", "Elsewhere"],
    ],
  };
  it("is changed at its own address, with its first date, its cover and whatever else it had", () => {
    const again = draftOf(event, "k3x9");
    expect(again).toMatchObject({ title: "Trams", subtitle: "A line", body: "Old words.", topics: ["trams"] });
    const { tags } = articleTemplate({ ...again, title: "Night trams" }, { now, hint: () => undefined });
    expect(tag(tags, "d")).toEqual(["my-own-address"]);
    expect(tag(tags, "title")).toEqual(["Night trams"]);
    expect(tag(tags, "published_at")).toEqual(["1700000000"]);
    expect(tag(tags, "image")).toEqual(["https://example.com/tram.jpg"]);
    expect(tag(tags, "zap")).toEqual([maria]);
    expect(tag(tags, "client")).toEqual([]);
  });
  it("keeps the line breaks of one written as plain text", () => {
    expect(draftOf({ ...event, content: "Roses\nViolets\n\nSugar" }, "k").body).toBe("Roses\nViolets\n\nSugar");
    expect(draftOf({ ...event, content: "Roses\nViolets\n\nSugar" }, "k", { plain: true }).body).toBe(
      "Roses\\\nViolets\n\nSugar",
    );
  });
  it("is known as written here by its client tag", () => {
    expect(writtenHere(event)).toBe(false);
    expect(writtenHere({ tags: [["client", "Brainstorm"]] })).toBe(true);
  });
});
