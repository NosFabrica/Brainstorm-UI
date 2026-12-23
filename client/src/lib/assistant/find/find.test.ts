import { describe, expect, it } from "vitest";
import type { CapabilityModule } from "../types";
import { arrange, find, findAskOf, isNear, type FindAsk, type FoundThing } from "./find";

const ask = (over: Partial<FindAsk> = {}): FindAsk => ({ what: "listen", words: "", fresh: false, ...over });
let n = 0;
const thing = (title: string, by: string, over: Partial<FoundThing> = {}): FoundThing => ({
  id: `t${n++}`,
  title,
  by,
  href: "/x",
  act: { do: "read" },
  at: 1000 - n,
  ...over,
});
const titles = (things: FoundThing[]) => things.map((t) => t.title);

describe("what is asked for", () => {
  it("takes a kind of thing, the words, and whether it is what's new", () => {
    expect(findAskOf({ what: "shop", words: "  honey " })).toEqual({ what: "shop", words: "honey", fresh: false });
    expect(findAskOf({ what: "read", newest: true })).toEqual({ what: "read", words: "", fresh: true });
  });

  it("says which kinds there are when it is another", () => {
    expect(findAskOf({ what: "cars" })).toEqual({
      problem: expect.stringContaining("listen, watch, read, shop, apps"),
    });
  });
});

describe("somewhere to go, something to cook, someone to follow", () => {
  it("is looked for by what names it, without the words for the kind of thing it is", () => {
    expect(findAskOf({ what: "events", words: "bitcoin events in Lisbon" })).toMatchObject({ words: "bitcoin lisbon" });
    expect(findAskOf({ what: "books", words: "books by Abel Marlow" })).toMatchObject({ words: "abel marlow" });
    expect(findAskOf({ what: "recipes", words: "recipes" })).toMatchObject({ words: "" });
  });

  it("keeps a NIP's number, and what an issue is about", () => {
    expect(findAskOf({ what: "nips", words: "nip-57" })).toMatchObject({ words: "nip-57" });
    expect(findAskOf({ what: "issues", words: "open issues about search" })).toMatchObject({ words: "search" });
    expect(findAskOf({ what: "lists", words: "lists of artists" })).toMatchObject({ words: "artists" });
  });

  it("takes when, for events alone", () => {
    expect(findAskOf({ what: "events", when: "weekend" })).toMatchObject({ when: "weekend" });
    expect(findAskOf({ what: "events", when: "someday" })).not.toHaveProperty("when");
    expect(findAskOf({ what: "books", when: "week" })).not.toHaveProperty("when");
  });

  it("asks which town, and who, rather than show just any", () => {
    expect(findAskOf({ what: "places" })).toEqual({ problem: expect.stringMatching(/town/) });
    expect(findAskOf({ what: "places", words: "food places" })).toEqual({ problem: expect.stringMatching(/town/) });
    expect(findAskOf({ what: "people" })).toEqual({ problem: expect.stringMatching(/ask/i) });
  });
});

describe("a near spelling", () => {
  it("is a letter or two off, or two letters swapped", () => {
    expect(isNear("able marlow", "Abel Marlow")).toBe(true);
    expect(isNear("ainsly costello", "Ainsley Costello")).toBe(true);
  });

  it("is not another name that shares a word, nor a short word a letter off", () => {
    expect(isNear("able marlow", "Etta Marlow")).toBe(false);
    expect(isNear("cat", "car")).toBe(false);
  });
});

describe("which of what came back is shown", () => {
  it("leads with what is called that, then what only mentions it, and drops what does neither", () => {
    const shown = arrange(
      [
        thing("Raw wax", "Bee Farm", { text: "wax from our honey hives" }),
        thing("Hivetalk mug", "Shop"),
        thing("Wildflower Honey", "Crete"),
      ],
      ask({ what: "shop", words: "honey" }),
    );
    expect(titles(shown.things)).toEqual(["Wildflower Honey", "Raw wax"]);
    expect(shown.near).toBeUndefined();
  });

  it("matches whole words, whatever their accents: Fable is not Able", () => {
    const shown = arrange([thing("Fable", "Someone"), thing("Café song", "Zoé")], ask({ words: "able" }));
    expect(shown.things).toEqual([]);
    expect(titles(arrange([thing("Café song", "Zoé")], ask({ words: "cafe zoe" })).things)).toEqual(["Café song"]);
  });

  it("shows the closest name when nothing is spelled as asked, and says whose", () => {
    const shown = arrange(
      [thing("Swamp", "Abel Marlow"), thing("At Last", "Etta Marlow"), thing("Hollow", "Abel Marlow")],
      ask({ words: "able marlow" }),
    );
    expect(titles(shown.things)).toEqual(["Swamp", "Hollow"]);
    expect(shown.near).toEqual(["Abel Marlow"]);
  });

  it("names both when two are as close, for the person to say which", () => {
    const shown = arrange([thing("One", "Abel Marlow"), thing("Two", "Able Marlou")], ask({ words: "able marlow" }));
    expect(shown.near).toEqual(["Abel Marlow", "Able Marlou"]);
  });

  it("shows five at most, and says there is more", () => {
    const many = Array.from({ length: 7 }, (_, i) => thing(`Song ${i}`, `Artist ${i}`));
    const shown = arrange(many, ask());
    expect(shown.things).toHaveLength(5);
    expect(shown.more).toBe(true);
  });

  it("gives nobody more than two of the five when nothing was named", () => {
    const one = Array.from({ length: 4 }, (_, i) => thing(`Ana ${i}`, "Ana"));
    expect(titles(arrange([...one, thing("Rui's", "Rui")], ask({ what: "read" })).things)).toEqual([
      "Ana 0",
      "Ana 1",
      "Rui's",
    ]);
  });

  it("puts what's new in order of when, with automated accounts apart", () => {
    const shown = arrange(
      [
        thing("Wire story", "News Bot", { at: 900, feed: true }),
        thing("Older", "Ana", { at: 100 }),
        thing("Newer", "Rui", { at: 500 }),
      ],
      ask({ what: "read", fresh: true }),
    );
    expect(titles(shown.things)).toEqual(["Newer", "Older"]);
    expect(titles(shown.feeds)).toEqual(["Wire story"]);
  });

  it("shows an automated account's in its place when it was asked for by name", () => {
    const shown = arrange([thing("Wire story", "News Bot", { feed: true })], ask({ what: "read", words: "news bot" }));
    expect(titles(shown.things)).toEqual(["Wire story"]);
    expect(shown.feeds).toEqual([]);
  });

  it("takes one and many of a thing as the same word", () => {
    const shown = arrange([thing("Bitcoin Meetup", "Lisbon")], ask({ what: "events", words: "bitcoin meetups" }));
    expect(titles(shown.things)).toEqual(["Bitcoin Meetup"]);
    expect(shown.near).toBeUndefined();
  });

  it("takes a near spelling of how a longer title begins", () => {
    const books = [thing("Hornblower and the Harbour", "Bo Reis"), thing("The Harbour", "Ana Costa")];
    const shown = arrange(books, ask({ what: "books", words: "hornblowr" }));
    expect(titles(shown.things)).toEqual(["Hornblower and the Harbour"]);
    expect(shown.near).toEqual(["Hornblower and the Harbour"]);
  });

  it("shows the sooner of two events held under one name", () => {
    const shown = arrange([thing("Tram Night", "Bo", { at: 900 }), thing("Tram Night", "Bo", { at: 300 })], {
      ...ask({ what: "events" }),
    });
    expect(shown.things.map((t) => t.at)).toEqual([300]);
  });

  it("shows two places of one name, in two towns", () => {
    const two = [
      thing("Tram Coffee", "", { line: "Cafe · Lisbon" }),
      thing("Tram Coffee", "", { line: "Cafe · Porto" }),
    ];
    expect(arrange(two, ask({ what: "places", words: "tram coffee" })).things).toHaveLength(2);
  });

  it("puts events by when they are, the soonest first, however many one organizer holds", () => {
    const shown = arrange(
      [thing("June", "Hall", { at: 600 }), thing("April", "Hall", { at: 400 }), thing("May", "Hall", { at: 500 })],
      ask({ what: "events" }),
    );
    expect(titles(shown.things)).toEqual(["April", "May", "June"]);
  });
});

describe("nothing found", () => {
  const toldOf = async (input: object) => {
    const deps = { find: async (a: FindAsk) => ({ ask: a, things: [], feeds: [], more: false, href: "/" }) };
    const [on, turn] = [deps, { doing: () => {} }] as unknown as Parameters<CapabilityModule["open"]>;
    return find.open(on, turn)!.run({ id: "c1", name: "find_things", input }, 0);
  };

  it("has a place looked for again by its town's own name: the list has Lisboa, not Lisbon", async () => {
    expect(await toldOf({ what: "places", words: "coffee lisbon" })).toMatchObject({
      status: "none",
      message: expect.stringMatching(/own name.*town alone/),
    });
    expect(await toldOf({ what: "books", words: "zzz" })).toMatchObject({
      message: expect.not.stringMatching(/town/),
    });
  });
});
