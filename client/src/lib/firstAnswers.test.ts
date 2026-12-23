/** Which answers a card shows first, of all those to its post. */
import { describe, expect, it } from "vitest";
import type { MinimalEvent } from "@/lib/noteRefs";
import { firstAnswers } from "./firstAnswers";

const POST = { id: "p".repeat(64), kind: 1, pubkey: "ana", created_at: 1, content: "", tags: [] } as MinimalEvent;
const reply = (id: string, pubkey: string, created_at: number, tags: string[][] = [["e", POST.id, "", "root"]]) =>
  ({ id, kind: 1, pubkey, created_at, content: id, tags }) as MinimalEvent;
const trust: Record<string, number> = { maria: 0.9, joao: 0.4 };
const first = (answers: MinimalEvent[], n = 3) => firstAnswers(POST, answers, (pk) => trust[pk], n).map((e) => e.id);

describe("the first answers under a card", () => {
  it("puts the most trusted people first, and then whoever answered first", () => {
    expect(
      first(
        [reply("late", "rui", 30), reply("joao", "joao", 20), reply("early", "eva", 10), reply("maria", "maria", 40)],
        4,
      ),
    ).toEqual(["maria", "joao", "early", "late"]);
  });

  it("stops at as many as there is room for", () => {
    expect(first([reply("a", "a", 1), reply("b", "b", 2), reply("c", "c", 3)], 2)).toEqual(["a", "b"]);
  });

  it("shows answers to the post itself, not to somebody under it", () => {
    const under = reply("under", "maria", 5, [
      ["e", POST.id, "", "root"],
      ["e", "x".repeat(64), "", "reply"],
    ]);
    expect(first([under, reply("a", "a", 9)])).toEqual(["a"]);
  });

  it("knows an article's by its address", () => {
    const article = { ...POST, kind: 30023, pubkey: "a".repeat(64), tags: [["d", "trams"]] };
    const address = `30023:${"a".repeat(64)}:trams`;
    const comment = {
      ...reply("c", "c", 1, [
        ["A", address],
        ["K", "30023"],
        ["a", address],
        ["k", "30023"],
      ]),
      kind: 1111,
    };
    expect(firstAnswers(article, [comment], () => null, 3)).toEqual([comment]);
  });

  it("shows what there is when only somebody further down is known", () => {
    const under = reply("under", "maria", 5, [
      ["e", POST.id, "", "root"],
      ["e", "x".repeat(64), "", "reply"],
    ]);
    expect(first([under])).toEqual(["under"]);
  });
});
