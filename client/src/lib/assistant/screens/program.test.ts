/** A program as it goes into the sandbox, run here in a stand-in for the worker: what it finds, and what it says. */
import vm from "vm";
import { describe, expect, it } from "vitest";
import { lineIn, PROGRAM_API, sourceOf, type ControlValues } from "./program";

type Said = Record<string, unknown> & { type: string };

/** Runs a program as the worker does, its reads answered by `answer`, until it says how it ended. */
function ran(code: string, answer: (name: string, args: unknown[]) => unknown = () => [], values: ControlValues = {}) {
  return new Promise<{ end: Said; logs: string[] }>((resolve) => {
    const logs: string[] = [];
    const self: Record<string, unknown> & { onmessage?: (e: { data: unknown }) => void } = {};
    self.self = self;
    self.postMessage = (said: Said) => {
      if (said.type === "log") logs.push(String(said.text));
      else if (said.type === "call") {
        let data: unknown;
        try {
          data = { id: said.id, value: answer(String(said.name), said.args as unknown[]) };
        } catch (e) {
          data = { id: said.id, error: (e as Error).message };
        }
        void Promise.resolve().then(() => self.onmessage?.({ data }));
      } else resolve({ end: structuredClone(said), logs });
    };
    vm.runInNewContext(sourceOf(code, { me: "me", values }), self);
  });
}

describe("a screen's program", () => {
  it("reads, and lays out what it finds in the order shown", async () => {
    const { end, logs } = await ran(
      `const posts = await nostr.search("cats", { hours: 6 });
       show.text("Cats");
       show.posts(posts, { note: (p, i) => i + p.content });
       show.stats({ found: posts.length });
       log("read", posts.length);`,
      (name, args) => (name === "search" && args[0] === "cats" ? [{ id: "1", content: "meow" }] : []),
    );
    expect(end).toMatchObject({
      type: "done",
      blocks: [
        { type: "text", text: "Cats" },
        { type: "posts", items: [{ id: "1", note: "0meow" }] },
        { type: "stats", items: [{ label: "found", value: 1 }] },
      ],
    });
    expect(logs).toEqual(["read 1"]);
  });

  it("puts what follows a tab in it", async () => {
    const { end } = await ran(`show.text("top"); show.tab("A"); show.text("a"); show.tab("B"); show.text("b");`);
    expect(end.blocks).toMatchObject([
      { type: "text" },
      {
        type: "tabs",
        tabs: [
          { title: "A", blocks: [{ text: "a" }] },
          { title: "B", blocks: [{ text: "b" }] },
        ],
      },
    ]);
  });

  it("takes a table's rows as lists or as objects", async () => {
    const { end } = await ran(`show.table(["topic", "posts"], [["a", 1], { topic: "b", posts: 2 }]);`);
    expect(end.blocks).toMatchObject([
      {
        rows: [
          ["a", "1"],
          ["b", "2"],
        ],
      },
    ]);
  });

  it("has its controls as they were set, where they could be", async () => {
    const code = `log(control.number("hours", { start: 24, min: 1, max: 48 }), control.choice("by", { options: ["a", "b"] }), control.toggle("on"));`;
    expect((await ran(code)).logs).toEqual(["24 a false"]);
    expect((await ran(code, undefined, { hours: 6, by: "b", on: true })).logs).toEqual(["6 b true"]);
    expect((await ran(code, undefined, { hours: "6", on: "true" })).logs).toEqual(["6 a true"]);
    expect((await ran(code, undefined, { hours: 600, by: "z", on: "yes" })).logs).toEqual(["24 a false"]);
  });

  it("hears why a read failed, and can go on without it", async () => {
    const refuse = () => {
      throw new Error("no relay answered");
    };
    expect((await ran(`await nostr.events({})`, refuse)).end).toMatchObject({
      type: "failed",
      message: "Error: no relay answered",
    });
    expect((await ran(`try { await nostr.events({}) } catch { show.text("quiet") }`, refuse)).end.type).toBe("done");
  });

  it("is told plainly of a list it forgot to await", async () => {
    expect((await ran(`show.posts(nostr.follows())`)).end.message).toContain("Await what you pass it");
  });

  it("has its lines counted from its own first, whatever its controls hold", () => {
    const code = "const a = 1;\nboom();\n";
    const values: ControlValues[] = [{}, { said: "one\ntwo" }];
    for (const set of values) {
      const at = sourceOf(code, { me: "me", values: set }).split("\n").indexOf("boom();") + 1;
      expect(lineIn(code, at)).toBe(2);
      // Through the runtime first, as a read or a `show` that refuses does.
      expect(lineIn(code, [3, at, at - 1])).toBe(2);
    }
    expect(lineIn(code, 1)).toBeUndefined();
    expect(lineIn(code, undefined)).toBeUndefined();
  });

  it("is told of everything it has, and of nothing it hasn't", async () => {
    const { logs } = await ran(
      `for (const [name, has] of Object.entries({ nostr, show, control })) log(Object.keys(has).map((k) => name + "." + k).join(" "));`,
    );
    const has = logs.flatMap((l) => l.split(" ")).sort();
    const told = [...new Set(PROGRAM_API.match(/\b(?:nostr|show|control)\.[a-z]+/g))].sort();
    expect(told).toEqual(has);
  });
});
