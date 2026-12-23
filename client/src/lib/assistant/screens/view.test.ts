/** What a program hands back is from outside: kept to its shape and size, and its posts to those the run read. */
import { describe, expect, it } from "vitest";
import type { NostrEvent } from "nostr-tools";
import { blocksOf, controlsOf, postIdsOf, valuesOf } from "./view";

const A = "a".repeat(64);
const B = "b".repeat(64);
const event = (id: string, content = "hi"): NostrEvent => ({
  id,
  pubkey: B,
  created_at: 1,
  kind: 1,
  tags: [],
  content,
  sig: "s",
});
const read = (id: string) => (id === A ? event(A) : undefined);

describe("the blocks of a screen", () => {
  it("show only posts the run read, each once in a block", () => {
    const blocks = blocksOf(
      [{ type: "posts", items: [{ id: A, note: "why" }, { id: B }, { id: A }, { id: 3 }, null] }],
      read,
    );
    expect(blocks).toEqual([{ type: "posts", items: [{ id: A, note: "why" }] }]);
    expect(blocksOf([{ type: "posts", items: [{ id: B }] }], read)).toEqual([]);
  });

  it("are words, never what a program put in their place", () => {
    expect(blocksOf([{ type: "text", text: { html: "<b>" } }], read)).toEqual([]);
    expect(blocksOf([{ type: "heading", text: "<b>hi</b>" }], read)).toEqual([{ type: "heading", text: "<b>hi</b>" }]);
    expect(blocksOf([{ type: "html", html: "<script>" }, "x", null], read)).toEqual([]);
    expect(blocksOf("nothing", read)).toEqual([]);
  });

  it("keep to their size", () => {
    const [text] = blocksOf([{ type: "text", text: "x".repeat(50_000) }], read);
    expect(text).toMatchObject({ type: "text" });
    expect((text as { text: string }).text).toHaveLength(6000);
    expect(blocksOf(Array(500).fill({ type: "heading", text: "h" }), read)).toHaveLength(40);
  });

  it("keep to a size as a whole, however it is split", () => {
    const id = (n: number) => n.toString(16).padStart(64, "0");
    const tabs = (block: (tab: number) => unknown) => [
      { type: "tabs", tabs: Array.from({ length: 8 }, (_, t) => ({ title: `${t}`, blocks: [block(t), block(t)] })) },
    ];
    const posts = tabs((t) => ({
      type: "posts",
      items: Array.from({ length: 100 }, (_, i) => ({ id: id(t * 100 + i) })),
    }));
    expect(postIdsOf(blocksOf(posts, (at) => event(at)))).toHaveLength(200);
    expect(postIdsOf(blocksOf(posts, (at) => event(at, "x".repeat(10_000)))).length).toBeLessThan(41);
    // One long one alone is still shown.
    expect(postIdsOf(blocksOf([{ type: "posts", items: [{ id: A }] }], () => event(A, "x".repeat(1e6))))).toEqual([A]);
    const said = JSON.stringify(
      blocksOf(
        tabs(() => ({ type: "text", text: "x".repeat(6000) })),
        read,
      ),
    );
    expect(said.length).toBeLessThan(42_000);
    const rows = Array(200).fill(Array(8).fill("y"));
    const cells = JSON.stringify(
      blocksOf(
        tabs(() => ({ type: "table", columns: Array(8).fill("c"), rows })),
        read,
      ),
    );
    expect(cells.match(/"y"/g)!.length).toBeLessThanOrEqual(2000);
  });

  it("draw a chart of numbers, and a table as wide as its columns", () => {
    expect(
      blocksOf(
        [
          {
            type: "chart",
            title: "T",
            points: [
              { label: "a", value: NaN },
              { label: "b", value: 2 },
            ],
          },
          { type: "table", columns: ["x", "y"], rows: [["1", "2", "3"], ["1"], "no"] },
        ],
        read,
      ),
    ).toEqual([
      {
        type: "chart",
        title: "T",
        layout: "rows",
        points: [
          { label: "a", value: 0 },
          { label: "b", value: 2 },
        ],
      },
      {
        type: "table",
        columns: ["x", "y"],
        rows: [
          ["1", "2"],
          ["1", ""],
          ["", ""],
        ],
      },
    ]);
  });

  it("go one tab deep", () => {
    const tabs = { type: "tabs", tabs: [{ title: "", blocks: [{ type: "posts", items: [{ id: A }] }] }] };
    const blocks = blocksOf([{ ...tabs, tabs: [...tabs.tabs, { title: "In", blocks: [tabs] }] }], read);
    expect(blocks).toMatchObject([{ tabs: [{ title: "Tab 1" }, { title: "In", blocks: [] }] }]);
    expect(postIdsOf(blocks)).toEqual([A]);
  });
});

describe("a tab on its own", () => {
  it("is a heading and what is under it: there is nothing to switch to", () => {
    const tabs = [{ title: "By zaps", blocks: [{ type: "text", text: "a" }] }];
    expect(blocksOf([{ type: "tabs", tabs }], () => undefined)).toEqual([
      { type: "heading", text: "By zaps" },
      { type: "text", text: "a" },
    ]);
  });
});

describe("the controls of a screen", () => {
  it("hold a value they could have, one a name", () => {
    const controls = controlsOf([
      { type: "number", name: "hours", min: 1, max: 10, step: 0, start: 5, value: 50 },
      { type: "number", name: "hours", min: 1, max: 10, value: 2 },
      { type: "choice", name: "by", options: ["zaps", "replies"], value: "other" },
      { type: "choice", name: "none", options: [] },
      { type: "toggle", name: "replies", label: "With replies", value: "yes" },
      { type: "button", name: "x" },
    ]);
    expect(controls).toMatchObject([
      { name: "hours", value: 10, step: 1 },
      { name: "by", value: "zaps" },
      { name: "replies", label: "With replies", value: false },
    ]);
    // Only what isn't as the program starts it.
    expect(valuesOf(controls)).toEqual({ hours: 10 });
  });
});
