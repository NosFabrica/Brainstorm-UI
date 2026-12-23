import { describe, expect, it, vi } from "vitest";
import type { CapabilityModule } from "../types";
import {
  arrange,
  find,
  FIND_THINGS,
  findAskOf,
  isNear,
  MY_EVENTS,
  MY_SAVES,
  type FindAsk,
  type FoundThing,
} from "./find";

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

describe("the events they said they're going to", () => {
  const going = (things: FoundThing[], lost = 0) => ({
    ask: { ...ask({ what: "events" }), mine: true as const },
    things,
    feeds: [],
    more: false,
    href: "/",
    ...(lost && { lost }),
  });
  const open = (deps: Record<string, unknown>) =>
    find.open(
      { find: vi.fn(), ...deps } as unknown as Parameters<CapabilityModule["open"]>[0],
      {
        doing: () => {},
      } as unknown as Parameters<CapabilityModule["open"]>[1],
    )!;
  const call = (input: unknown) => ({ id: "1", name: MY_EVENTS, input }) as never;

  it("can be asked for only where they can be answered", () => {
    expect(open({}).tools.map((t) => t.name)).toEqual([FIND_THINGS]);
    expect(open({ going: vi.fn() }).tools.map((t) => t.name)).toEqual([FIND_THINGS, MY_EVENTS]);
  });

  it("are shown as cards, each with what they said", async () => {
    const asked = vi.fn(async () => going([thing("Tram Night", "Ana", { said: "maybe" })]));
    const it = open({ going: asked });
    expect(await it.run(call({ when: "week" }), 0)).toMatchObject({
      status: "found",
      found: [{ title: "Tram Night", they_said: "maybe" }],
    });
    expect(asked).toHaveBeenCalledWith("week");
    expect(it.parts!()).toMatchObject({ found: [{ things: [{ title: "Tram Night" }] }] });
  });

  it("are told apart from those listed for hosts who aren't here, whose cards have no answer to press", async () => {
    const events = [
      thing("Tram Night", "Ana", { act: { do: "go" } }),
      thing("Tarot", "A hall", { act: { do: "see" } }),
      thing("Honey", "Bo", { act: { do: "see" }, what: "shop" }),
    ];
    const run = async (deps: object) => {
      const read = { ...going(events), ask: ask({ what: "events" }) };
      const out = await open({ find: async () => read, ...deps }).run(
        { id: "1", name: FIND_THINGS, input: { what: "events" } } as never,
        0,
      );
      return (out as { found: { rsvp?: string }[] }).found.map((f) => f.rsvp);
    };
    expect(await run({ going: vi.fn() })).toEqual([
      expect.stringMatching(/on its card/),
      expect.stringMatching(/^not here.*See details/),
      undefined,
    ]);
    expect(await run({})).toEqual([undefined, undefined, undefined]);
  });

  it("says there are none, and never that of those it couldn't find", async () => {
    expect(await open({ going: async () => going([]) }).run(call({}), 0)).toMatchObject({
      status: "none",
      message: expect.stringMatching(/haven't said/),
    });
    expect(await open({ going: async () => going([], 2) }).run(call({}), 0)).toMatchObject({
      status: "none",
      not_found: 2,
      message: expect.stringMatching(/2 .*couldn't be found/),
    });
  });

  it("are never answered by the model, whatever it says", () => {
    const [claim] = open({ going: vi.fn() }).claims!;
    for (const said of ["I've RSVP'd you.", "I have marked you as going.", "I RSVPed for you", "I’ve signed you up!"])
      expect(claim.said.test(said)).toBe(true);
    for (const said of ["You've RSVP'd to one.", "Press I'm going to RSVP."]) expect(claim.said.test(said)).toBe(false);
    expect([FIND_THINGS, MY_EVENTS].some((name) => claim.by.test(name))).toBe(false);
  });

  it("are all shown, two on different days of one name too", () => {
    const many = Array.from({ length: 7 }, (_, i) => thing("Tram Night", "Ana", { at: 100 + i }));
    expect(arrange(many, { ...ask({ what: "events" }), mine: true }).things).toHaveLength(7);
  });
});

describe("what they saved", () => {
  const open = (deps: object) => find.open({ find: vi.fn(), ...deps } as never, { doing: vi.fn() } as never)!;
  const call = (input: unknown) => ({ id: "1", name: MY_SAVES, input }) as never;
  const saved = (things: FoundThing[], lost?: number) => ({
    ask: { ...ask({ what: "read" }), saved: true as const },
    things,
    feeds: [],
    more: false,
    href: "/saved",
    ...(lost && { lost }),
  });

  it("can be asked for only where there is saving", () => {
    expect(open({}).tools.map((t) => t.name)).not.toContain(MY_SAVES);
    expect(open({ saves: vi.fn() }).tools.map((t) => t.name)).toContain(MY_SAVES);
  });

  it("is looked through by words and by kind, and shown as cards", async () => {
    const asked = vi.fn(async () => saved([thing("Raw honey", "Ana", { what: "shop" })]));
    expect(await open({ saves: asked }).run(call({ words: " honey ", what: "shop" }), 0)).toMatchObject({
      status: "found",
      found: [{ title: "Raw honey" }],
    });
    expect(asked).toHaveBeenCalledWith({ words: "honey", what: "shop" });
    await open({ saves: asked }).run(call({ what: "cars" }), 0);
    expect(asked).toHaveBeenLastCalledWith({ words: "" });
  });

  it("says what there is none of: nothing saved at all, or nothing by those words", async () => {
    const none = open({ saves: async () => saved([]) });
    expect(await none.run(call({}), 0)).toMatchObject({ status: "none", message: expect.stringMatching(/bookmark/) });
    const by = { ...saved([]), ask: { ...saved([]).ask, words: "honey" } };
    expect(await open({ saves: async () => by }).run(call({ words: "honey" }), 0)).toMatchObject({
      message: expect.stringMatching(/Nothing they saved goes by that/),
    });
  });

  it("keeps the order they were saved in, whoever made them", () => {
    const things = ["c", "a", "b", "d"].map((t, i) => thing(t, "Ana", { at: i, feed: true }));
    const out = arrange(things, { ...ask({ what: "read" }), saved: true });
    expect(titles(out.things)).toEqual(["c", "a", "b", "d"]);
    expect(out.feeds).toEqual([]);
  });

  it("is never saved by the model, whatever it says", () => {
    const claims = open({ saves: vi.fn() }).claims!;
    const caught = (said: string) => claims.some((c) => c.said.test(said) && !c.by.test(MY_SAVES));
    for (const said of ["I've saved it for you.", "I bookmarked that.", "I've saved the article."])
      expect(caught(said)).toBe(true);
    for (const said of ["You saved two.", "Press the bookmark to save it."]) expect(caught(said)).toBe(false);
  });
});
