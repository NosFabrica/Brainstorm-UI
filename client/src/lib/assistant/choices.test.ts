/** What a reply offers to choose from, read out of its own words: whichever model wrote it, and however it did. */
import { describe, expect, it } from "vitest";
import { choicesIn, pickedBy } from "./choices";

const says = (text: string) => choicesIn(text)?.options.map((o) => o.says);

describe("the choices in a reply", () => {
  it("are its numbered lines, under what is asked", () => {
    expect(
      choicesIn(
        "The search isn't answering.\n\nWhat should I do?\n1. Try again\n2. Draft it with gaps: you fill in the names",
      ),
    ).toEqual({
      before: "The search isn't answering.",
      asks: "What should I do?",
      options: [
        { label: "Try again", says: "Try again" },
        { label: "Draft it with gaps", about: "you fill in the names", says: "Draft it with gaps" },
      ],
    });
  });

  it("are found in a model's own way of writing them, too", () => {
    const reply = `The events search keeps bouncing, so I can't name the real conferences yet.

I can go one of two ways:

- Retry the search in a moment and build the article from what's actually on. Just say "try again" and I'll do it.
- Draft the skeleton now with [square-bracket] placeholders for each event's name, and you fill in the specifics.

Which do you want?`;
    expect(choicesIn(reply)).toEqual({
      before:
        "The events search keeps bouncing, so I can't name the real conferences yet.\n\nI can go one of two ways:",
      asks: "Which do you want?",
      options: [
        {
          label: "Retry the search in a moment and build the article from what's actually on.",
          about: 'Just say "try again" and I\'ll do it.',
          says: "Retry the search in a moment and build the article from what's actually on.",
        },
        expect.objectContaining({ says: expect.stringMatching(/^Draft the skeleton now .* the specifics\.$/) }),
      ],
    });
  });

  it("lose the marks a model puts round them", () => {
    expect(says("Which one?\n\n1) **A thread** — five short posts\n\n2) **An article** — with a title")).toEqual([
      "A thread",
      "An article",
    ]);
    expect(says("Pick one:\n* Lisbon\n* Porto")).toEqual(["Lisbon", "Porto"]);
  });

  it("are read in any language where they are numbered", () => {
    expect(says("¿Cuál prefieres?\n1. Un hilo\n2. Un artículo")).toEqual(["Un hilo", "Un artículo"]);
    expect(says("どちらにしますか？\n1. スレッド\n2. 記事")).toEqual(["スレッド", "記事"]);
  });

  it("say all of a line where its beginning is another's too", () => {
    expect(says("Which?\n1. Lisbon: in May\n2. Lisbon: in June")).toEqual(["Lisbon: in May", "Lisbon: in June"]);
  });

  it("carry on over a line that was broken", () => {
    expect(says("Which?\n1. Try the search\n   again now\n2. Leave it")).toEqual([
      "Try the search again now",
      "Leave it",
    ]);
  });

  it.each([
    ["a list that is told, not asked about", "Three stood out:\n- Trams\n- Buses\n- Ferries"],
    ["a list with a yes or no after it", "Three stood out:\n- Trams\n- Buses\n\nWant more like these?"],
    ["steps, checked on after", "1. Open Settings\n2. Press AI\n\nDoes that help?"],
    ["an opinion asked for", "1. It's too long\n2. The end is weak\n\nWhat do you think?"],
    ["one thing", "Which one?\n- Lisbon"],
    ["words with no list", "Do you want a thread or an article?"],
    ["code", "Which one?\n```\n1. a\n2. b\n```"],
    [
      "a list the reply went on from at length",
      `Which is best?\n1. A\n2. B\n\n${"That depends on many things. ".repeat(12)}`,
    ],
    ["numbers that don't count up from one", "Which year?\n1998. The first\n2004. The second"],
  ])("are not made of %s", (_, reply) => {
    expect(choicesIn(reply)).toBeNull();
  });
});

describe("a choice picked by its number", () => {
  it("is the number alone, however it is put", () => {
    for (const said of ["2", " 2 ", "2.", "2)", "#2", "Option 2"]) expect(pickedBy(said, 2)).toBe(1);
  });
  it("isn't a number among other words, or of nothing offered", () => {
    for (const said of ["2 more ideas", "3", "0", "22", ""]) expect(pickedBy(said, 2)).toBe(-1);
  });
});
