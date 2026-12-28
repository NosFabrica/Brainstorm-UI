// @vitest-environment jsdom
/** The editor's document: words put into it from outside, and where the chat's suggestions show. */
import { EditorState, TextSelection, type Command, type Transaction } from "prosemirror-state";
import { undo } from "prosemirror-history";
import { Slice } from "prosemirror-model";
import { describe, expect, it } from "vitest";
import { toMarkdown } from "@/lib/articles/markdown";
import { photosIn } from "@/lib/articles/photos";
import {
  blockAt,
  bullets,
  divider,
  heading,
  link,
  linkOf,
  onEmptyLine,
  onTheWeb,
  photoArrived,
  photoComing,
  photoGone,
  photoOut,
  placeOf,
  quote,
  startState,
  withStory,
} from "./storyState";

const story = "One.\n\nTwo.\n\nThree.";
const change = (over = {}) => ({ id: "c", part: "story" as const, was: ["Two."], after: "One.", text: "2.", ...over });
const textIn = (state: EditorState, at: { from: number; to: number } | null) =>
  at && state.doc.textBetween(at.from, at.to, "|");

describe("where a suggestion shows", () => {
  const state = startState(story);
  it("is over the blocks it would replace", () => {
    expect(textIn(state, placeOf(state.doc, change()))).toBe("Two.");
    expect(textIn(state, placeOf(state.doc, change({ was: ["Two.", "Three."] })))).toBe("Two.|Three.");
  });
  it("is after the block more would follow, and at the end where that is gone", () => {
    const after = (over: object) => placeOf(state.doc, change({ was: [], ...over }));
    expect(textIn(state, { from: 0, to: after({})!.to })).toBe("One.");
    expect(after({ after: "gone" })!.to).toBe(state.doc.content.size);
    expect(after({ after: null })!.to).toBe(0);
  });
  it("is nowhere once the writer has changed those words", () => {
    expect(placeOf(state.doc, change({ was: ["Two, before."] }))).toBeNull();
  });
});

describe("a story changed from outside", () => {
  it("changes only what is different, keeps the cursor, and can be undone", () => {
    let state = startState(story);
    state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, 3)));
    state = state.apply(withStory(state, "One.\n\nTwo, shorter.\n\nThree.")!);
    expect(toMarkdown(state.doc)).toBe("One.\n\nTwo, shorter.\n\nThree.");
    expect(state.selection.from).toBe(3);
    undo(state, (tr) => (state = state.apply(tr)));
    expect(toMarkdown(state.doc)).toBe(story);
  });
  it("is left alone where nothing is", () => {
    expect(withStory(startState(story), story)).toBeNull();
  });
});

it("knows which block the cursor is in", () => {
  const state = startState(story);
  expect(blockAt(state.apply(state.tr.setSelection(TextSelection.create(state.doc, state.doc.content.size - 1))))).toBe(
    2,
  );
});

it("makes a link of what a person types, and none of what isn't the web's", () => {
  expect(linkOf(" example.com/a ")).toBe("https://example.com/a");
  expect(linkOf("http://example.com")).toBe("http://example.com/");
  expect(linkOf("nostr:npub1abc")).toBe("nostr:npub1abc");
  expect(linkOf("javascript:alert(1)")).toBeNull();
  expect(linkOf("two words")).toBeNull();
});

describe("what is done to the line the cursor is on", () => {
  /** The story after each command, one after another, from a cursor in its first line. */
  const after = (from: string, ...commands: Command[]) => {
    let state = startState(from);
    for (const command of commands) command(state, (tr) => (state = state.apply(tr)));
    return { story: toMarkdown(state.doc), state };
  };
  it.each([
    ["a heading", heading(2), "## One."],
    ["a smaller one", heading(3), "### One."],
    ["a quote", quote, "> One."],
    ["a list", bullets, "* One."],
  ])("makes it %s, and plain words again the second time", (_, command, made) => {
    expect(after("One.", command).story).toBe(made);
    expect(after("One.", command, command).story).toBe("One.");
  });
  it("keeps a list's items together, as one list", () => {
    const made = after("One.", bullets).state;
    const { nodes } = made.schema;
    const list = made.doc.firstChild!;
    const two = nodes.list_item.create(null, nodes.paragraph.create(null, made.schema.text("Two.")));
    expect(toMarkdown(nodes.doc.create(null, list.copy(list.content.addToEnd(two))))).toBe("* One.\n* Two.");
  });
  it("draws a line under it, with the cursor on a new line after that", () => {
    const { story, state } = after("One.\n\nTwo.", divider);
    expect(story.replace(/\n+/g, " ").trim()).toBe("One. --- Two.");
    expect(onEmptyLine(state)).toBe(true);
    expect(blockAt(state)).toBe(2);
  });
  it("puts a link in where nothing is selected", () => {
    expect(after("", link("https://example.com/")).story).toBe("<https://example.com/>");
  });
});

describe("a photo on its way", () => {
  const box = () => document.createElement("div");
  const tram = { src: "https://photos.test/a.jpg", alt: "", title: null };
  const at = (state: EditorState, pos: number) =>
    state.apply(state.tr.setSelection(TextSelection.create(state.doc, pos)));
  it("goes under the block the cursor was in, wherever that has got to by then", () => {
    let state = at(startState(story), 2);
    state = state.apply(photoComing(state, "p", box()));
    expect(toMarkdown(state.doc)).toBe(story);
    state = state.apply(state.tr.insertText("Zero and ", 1));
    state = state.apply(photoArrived(state, "p", tram)!);
    expect(toMarkdown(state.doc)).toBe(`Zero and One.\n\n![](${tram.src})\n\nTwo.\n\nThree.`);
    expect(photoArrived(state, "p", tram)).toBeNull();
  });
  it("takes an empty line's place, with a line after it to go on writing", () => {
    let state = startState("");
    state = state.apply(photoComing(state, "p", box()));
    state = state.apply(photoArrived(state, "p", tram)!);
    expect(state.doc.childCount).toBe(2);
    expect(state.doc.child(0).firstChild!.attrs.src).toBe(tram.src);
    expect(state.doc.child(1).content.size).toBe(0);
  });
  it("comes in the order they were added", () => {
    let state = startState("");
    const each = ["a", "b", "c"];
    for (const id of each) state = state.apply(photoComing(state, id, box()));
    for (const id of each)
      state = state.apply(photoArrived(state, id, { ...tram, src: `https://photos.test/${id}.jpg` })!);
    expect(photosIn(toMarkdown(state.doc)).map((p) => p.url)).toEqual(
      each.map((id) => `https://photos.test/${id}.jpg`),
    );
    expect(state.doc.childCount).toBe(4);
  });
  it("coming and going are each undone on their own, however quick", () => {
    let state = startState(story);
    const go = (tr: Transaction) => void (state = state.apply(tr));
    const shown = () => photosIn(toMarkdown(state.doc)).length;
    go(photoComing(state, "p", box(), 2));
    go(photoArrived(state, "p", tram)!);
    let at = 0;
    state.doc.descendants((node, pos) => void (node.type.name === "image" && (at = pos)));
    go(photoOut(state, at));
    expect(toMarkdown(state.doc)).toBe(story);
    undo(state, go);
    expect(shown()).toBe(1);
    undo(state, go);
    expect(shown()).toBe(0);
  });
  it("goes where it was dropped", () => {
    let state = at(startState(story), 2);
    state = state.apply(photoComing(state, "p", box(), state.doc.content.size - 2));
    state = state.apply(photoArrived(state, "p", tram)!);
    expect(toMarkdown(state.doc).trim()).toBe(`${story}\n\n![](${tram.src})`);
  });
  it("leaves the story as it was where it is called off, or its place was cut", () => {
    let state = at(startState(story), 2);
    state = state.apply(photoComing(state, "p", box()));
    state = state.apply(photoGone(state, "p"));
    expect(photoArrived(state, "p", tram)).toBeNull();
    expect(toMarkdown(state.doc)).toBe(story);
  });
  it("keeps what it shows and the line under it, whatever is in them", () => {
    const said = { ...tram, alt: 'A [28] "late" \\ tram', title: 'She said "go" (twice)' };
    let state = startState("");
    state = state.apply(photoComing(state, "p", box()));
    state = state.apply(photoArrived(state, "p", said)!);
    expect(startState(toMarkdown(state.doc)).doc.child(0).firstChild!.attrs).toMatchObject(said);
    expect(photosIn(toMarkdown(state.doc))).toEqual([{ url: said.src, alt: said.alt, caption: said.title }]);
  });
});

it("a picture pasted with words is kept only where it has an address on the web", () => {
  const doc = startState("![a](https://x.test/a.jpg) b ![c](data:image/png;base64,AA) ![d](file:///d.png)").doc;
  const kept: string[] = [];
  onTheWeb(new Slice(doc.content, 0, 0)).content.descendants((n) => void (n.attrs.src && kept.push(n.attrs.src)));
  expect(kept).toEqual(["https://x.test/a.jpg"]);
});
