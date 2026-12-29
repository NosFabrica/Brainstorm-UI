/**
 * What a drafted post becomes when it is signed: a post, a reply (NIP-10), a comment (NIP-22) or a
 * quote (NIP-18), by what it answers. Expected tags are written out from the NIPs, not computed.
 */
import { describe, expect, it } from "vitest";
import type { NostrEvent } from "nostr-tools";
import { nip19 } from "nostr-tools";
import { cantAnswer, postKindOf, postTemplate } from "@/lib/postTemplate";

const ME = "1".repeat(64);
const ANA = "a".repeat(64);
const RUI = "b".repeat(64);
const id = (c: string) => c.repeat(64);
const event = (over: Partial<NostrEvent>): NostrEvent => ({
  id: id("e"),
  pubkey: ANA,
  kind: 1,
  created_at: 1_700_000_000,
  content: "Is the tram worth it?",
  tags: [],
  sig: "f".repeat(128),
  ...over,
});
const hints: Record<string, string> = { [ANA]: "wss://ana.example/" };
const made = (post: Parameters<typeof postTemplate>[0]) => postTemplate(post, { me: ME, hint: (pk) => hints[pk] });
const on = (e: NostrEvent) => ({ event: e, author: "Ana" });

describe("a post of its own", () => {
  it("is a kind 1 with its hashtags, lower case and each once", () => {
    expect(made({ text: "  gm #Lisbon #lisbon #café " })).toEqual({
      kind: 1,
      content: "gm #Lisbon #lisbon #café",
      tags: [
        ["t", "lisbon"],
        ["t", "café"],
      ],
    });
  });
});

describe("a hashtag", () => {
  it("is a word of its own after a #, whatever its letters", () => {
    expect(made({ text: "gm #Nostr and #nostr, #café_2 x#not" }).tags).toEqual([
      ["t", "nostr"],
      ["t", "café_2"],
    ]);
  });
});

describe("answering a post", () => {
  it("names a post that starts a conversation as its root", () => {
    const post = { text: "Before 8, yes.", answers: on(event({})) };
    expect(postKindOf(post)).toBe("reply");
    expect(made(post)).toEqual({
      kind: 1,
      content: "Before 8, yes.",
      tags: [
        ["e", id("e"), "wss://ana.example/", "root", ANA],
        ["p", ANA, "wss://ana.example/"],
      ],
    });
  });

  it("keeps the conversation's root when it answers a reply, and tells everyone already in it but the person", () => {
    const reply = event({
      tags: [
        ["e", id("c"), "wss://root.example/", "root"],
        ["p", RUI],
        ["p", ME],
      ],
    });
    expect(made({ text: "Same here", answers: on(reply) }).tags).toEqual([
      ["e", id("c"), "wss://root.example/", "root"],
      ["e", id("e"), "wss://ana.example/", "reply", ANA],
      ["p", ANA, "wss://ana.example/"],
      ["p", RUI],
    ]);
  });

  it("doesn't carry a mass mention on: twenty people at most", () => {
    const loud = event({ tags: Array.from({ length: 300 }, (_, i) => ["p", i.toString(16).padStart(64, "0")]) });
    const told = made({ text: "hi", answers: on(loud) }).tags.filter((t) => t[0] === "p");
    expect(told).toHaveLength(20);
    expect(told[0][1]).toBe(ANA);
  });
});

describe("commenting on anything else", () => {
  it("is a NIP-22 comment on an article, by its address and this version of it", () => {
    const article = event({ kind: 30023, tags: [["d", "trust"]] });
    const post = { text: "Clear and short.", answers: on(article) };
    expect(postKindOf(post)).toBe("comment");
    const at = `30023:${ANA}:trust`;
    expect(made(post)).toEqual({
      kind: 1111,
      content: "Clear and short.",
      tags: [
        ["A", at, "wss://ana.example/"],
        ["K", "30023"],
        ["P", ANA, "wss://ana.example/"],
        ["a", at, "wss://ana.example/"],
        ["e", id("e"), "wss://ana.example/", ANA],
        ["k", "30023"],
        ["p", ANA, "wss://ana.example/"],
      ],
    });
  });

  it("keeps what a comment is about when it answers the comment", () => {
    const at = `30023:${RUI}:trust`;
    const comment = event({
      kind: 1111,
      tags: [
        ["A", at, "wss://rui.example/"],
        ["K", "30023"],
        ["P", RUI],
        ["a", at],
        ["k", "30023"],
        ["p", RUI],
      ],
    });
    expect(made({ text: "Agreed", answers: on(comment) })).toEqual({
      kind: 1111,
      content: "Agreed",
      tags: [
        ["A", at, "wss://rui.example/"],
        ["K", "30023"],
        ["P", RUI],
        ["e", id("e"), "wss://ana.example/", ANA],
        ["k", "1111"],
        ["p", ANA, "wss://ana.example/"],
      ],
    });
  });

  it("names a picture by its id, which has no address", () => {
    expect(made({ text: "Lovely", answers: on(event({ kind: 20 })) }).tags.slice(0, 2)).toEqual([
      ["E", id("e"), "wss://ana.example/", ANA],
      ["K", "20"],
    ]);
  });
});

describe("quoting", () => {
  it("puts the quoted post's link under the words, and names it", () => {
    const post = { text: "My favorite ride.", quotes: on(event({})) };
    expect(postKindOf(post)).toBe("quote");
    const { kind, content, tags } = made(post);
    expect(kind).toBe(1);
    const [words, link] = content.split("\n\n");
    expect(words).toBe("My favorite ride.");
    expect(nip19.decode(link.replace("nostr:", ""))).toMatchObject({ type: "nevent", data: { id: id("e") } });
    expect(tags).toEqual([
      ["q", id("e"), "wss://ana.example/", ANA],
      ["p", ANA, "wss://ana.example/"],
    ]);
  });

  it("names an article by its address, so the quote follows its edits", () => {
    const { content, tags } = made({ text: "Read this", quotes: on(event({ kind: 30023, tags: [["d", "trust"]] })) });
    expect(content).toContain("nostr:naddr1");
    expect(tags[0]).toEqual(["q", `30023:${ANA}:trust`, "wss://ana.example/"]);
  });
});

describe("the people it names", () => {
  const maria = { name: "Maria", pubkey: RUI, choices: [] };
  it("links them and tells them, wherever their name is written", () => {
    const { content, tags } = made({ text: "Thanks @Maria! @Mariana, look. (@Maria)", people: [maria] });
    const npub = nip19.npubEncode(RUI);
    expect(content).toBe(`Thanks nostr:${npub}! @Mariana, look. (nostr:${npub})`);
    expect(tags).toEqual([["p", RUI]]);
  });
  it("leaves a name nobody was found for as it was written", () => {
    expect(made({ text: "Thanks @Maria", people: [{ ...maria, pubkey: null }] })).toEqual({
      kind: 1,
      content: "Thanks @Maria",
      tags: [],
    });
  });
  it("tells someone once, answered and named", () => {
    const { tags } = made({
      text: "@Ana yes",
      answers: on(event({})),
      people: [{ ...maria, name: "Ana", pubkey: ANA }],
    });
    expect(tags.filter((t) => t[0] === "p")).toEqual([["p", ANA, "wss://ana.example/"]]);
  });
});

describe("what can't be answered from here", () => {
  it.each([
    ["a channel message", event({ kind: 42 })],
    ["a group's post", event({ kind: 1, tags: [["h", "design"]] })],
    ["a chat message", event({ kind: 9 })],
    ["a private message", event({ kind: 14 })],
    ["something never signed", event({ sig: "" })],
    ["a reaction", event({ kind: 7 })],
    ["a profile", event({ kind: 0 })],
  ])("refuses %s", (_, e) => {
    expect(cantAnswer(e)).toBeTruthy();
    expect(() => made({ text: "hi", answers: on(e) })).toThrow();
    expect(() => made({ text: "hi", quotes: on(e) })).toThrow();
  });
  it("lets a post, an article, a picture, an event and a list item through", () => {
    for (const kind of [1, 1111, 20, 30023, 31923, 39999]) expect(cantAnswer(event({ kind }))).toBeNull();
  });
});

describe("a post with files", () => {
  const tram = {
    kind: "photo" as const,
    url: "https://files.test/tram.jpg",
    type: "image/jpeg",
    hash: id("a"),
    size: { w: 2048, h: 1365 },
    alt: "A tram\nat night",
  };
  const film = {
    kind: "video" as const,
    url: "https://files.test/tram.mp4",
    type: "video/mp4",
    hash: id("b"),
    size: { w: 1080, h: 1920 },
    secs: 48.2,
    alt: "",
    cover: { url: "https://files.test/still.jpg", hash: id("c") },
  };
  const tramTag = ["imeta", `url ${tram.url}`, "m image/jpeg", "dim 2048x1365", `x ${id("a")}`, "alt A tram at night"];
  const filmTag = [
    "imeta",
    `url ${film.url}`,
    "m video/mp4",
    "dim 1080x1920",
    "duration 48.2",
    `x ${id("b")}`,
    `image ${film.cover.url}`,
  ];

  it("stays a kind 1, their addresses under its words (NIP-92)", () => {
    expect(made({ text: "Last one home. #lisbon", files: [tram, film] })).toEqual({
      kind: 1,
      content: `Last one home. #lisbon\n\n${tram.url}\n${film.url}`,
      tags: [["t", "lisbon"], tramTag, filmTag],
    });
    expect(made({ text: "", files: [tram] }).content).toBe(tram.url);
  });

  it("is a photo set where it is made as one (NIP-68)", () => {
    expect(
      made({
        text: "One roll. #lisbon",
        as: "photos",
        title: " A night with the 28 ",
        topics: ["trams", "lisbon"],
        files: [tram],
      }),
    ).toEqual({
      kind: 20,
      content: "One roll. #lisbon",
      tags: [
        ["title", "A night with the 28"],
        ["t", "lisbon"],
        ["t", "trams"],
        tramTag,
        ["m", "image/jpeg"],
        ["x", id("a")],
      ],
    });
  });

  it("is a video where it is made as one, short or not (NIP-71)", () => {
    const video = (file: typeof film) => made({ text: "The bell.", as: "video", title: "12:52", files: [file] });
    expect(video(film)).toEqual({ kind: 22, content: "The bell.", tags: [["title", "12:52"], filmTag] });
    expect(video({ ...film, size: { w: 1920, h: 1080 } }).kind).toBe(21);
  });
});
