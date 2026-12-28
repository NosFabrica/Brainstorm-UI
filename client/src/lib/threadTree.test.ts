import { describe, expect, it } from "vitest";
import type { MinimalEvent } from "@/lib/noteRefs";
import { missingParent, threadTree, without, type ThreadNode } from "./threadTree";

const hex = (c: string) => c.repeat(64);
const PAGE = hex("e");
const COORD = `30023:${hex("a")}:post`;
const says = (c: string, tags: string[][], kind = 1): MinimalEvent => ({
  id: hex(c),
  kind,
  pubkey: hex("b"),
  created_at: parseInt(c, 16),
  content: c,
  tags,
});
type Shape = { [id: string]: Shape };
const shape = (nodes: ThreadNode[]): Shape =>
  Object.fromEntries(nodes.map((n) => [n.event.content + (n.lost ? " lost" : ""), shape(n.replies)]));

describe("threadTree", () => {
  it("puts comments on an article at the top, an older version's too", () => {
    const old = hex("9");
    const tree = threadTree(PAGE, [
      says("1", [["A", COORD], ["a", COORD], ["e", old]], 1111), // prettier-ignore
      says("2", [["A", COORD], ["E", old], ["e", hex("1")]], 1111), // prettier-ignore
      says("3", [["a", COORD], ["e", old, "", "root"]]), // prettier-ignore
      says("4", [["a", COORD], ["e", old, "", "root"], ["e", hex("3"), "", "reply"]]), // prettier-ignore
    ]);
    expect(shape(tree)).toEqual({ "1": { "2": {} }, "3": { "4": {} } });
  });

  it("marks one whose parent is unknown, but not one that only mentions the page", () => {
    const lost = says("1", [["e", PAGE, "", "root"], ["e", hex("8"), "", "reply"]]); // prettier-ignore
    const passing = says("2", [["e", hex("7"), "", "root"], ["e", hex("8"), "", "reply"], ["e", PAGE, "", "mention"]]); // prettier-ignore
    expect(shape(threadTree(PAGE, [lost, passing]))).toEqual({ "1 lost": {}, "2": {} });
    expect(missingParent(lost, PAGE, new Set())).toBe(hex("8"));
    expect(missingParent(lost, PAGE, new Set([hex("8")]))).toBeNull();
  });

  it("lets what answers a comment shown elsewhere take its place", () => {
    const tree = threadTree(PAGE, [
      says("1", [["e", PAGE]]),
      says("2", [["e", PAGE], ["e", hex("1")]]), // prettier-ignore
      says("3", [["e", PAGE], ["e", hex("2")]]), // prettier-ignore
    ]);
    expect(shape(without(tree, new Set([hex("2")])))).toEqual({ "1": { "3": {} } });
  });
});
