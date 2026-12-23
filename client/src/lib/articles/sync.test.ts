/** An article being written, on every device its writer signs in on: what is sent of it, and what comes of two copies. */
import { describe, expect, it } from "vitest";
import { newArticle, type ArticleDraft } from "./article";
import { meet, unwrapped, wordsOf, wrapped, type Held, type Known } from "./sync";

const me = "a".repeat(64);
const article = (id: string, body: string, more: Partial<ArticleDraft> = {}): ArticleDraft => ({
  ...newArticle(id),
  title: "Trams",
  body,
  at: 5_000,
  ...more,
});
/** What a device knows of the shared copy, last seen holding `draft`'s words. */
const known = (draft: ArticleDraft, at: number): Known => ({ event: `e${at}`, at, words: wordsOf(draft) });
const held = (at: number, draft: ArticleDraft | null): Held => ({ event: `e${at}`, at, draft });
const ids = () => {
  let n = 0;
  return () => `copy${++n}`;
};
const meeting = (
  drafts: ArticleDraft[],
  synced: Record<string, Known>,
  shared: Record<string, Held>,
  gone: string[] = [],
) => meet({ drafts, synced, gone, shared, now: 1_000, newId: ids() });

describe("an article sent to the writer's other devices", () => {
  it("comes back as it was: its words, its topics, and what it is a change to", () => {
    const draft = article("x1", "The *28* stops here.", {
      subtitle: "Why at one?",
      topics: ["lisbon", "trams"],
      published: { d: "trams-x1", at: 1_700_000_000, tags: [["image", "https://a.example/t.jpg"]] },
    });
    const sent = wrapped(me, draft);
    expect(JSON.parse(sent)).toMatchObject({ kind: 30023, pubkey: me, content: "The *28* stops here." });
    expect(unwrapped(sent, "x1")).toEqual(draft);
  });

  it("comes back as a new one where it was never published", () => {
    expect(unwrapped(wrapped(me, article("x1", "One")), "x1")?.published).toBeUndefined();
  });

  it("leaves out what the assistant has suggested, which was for the words on this device", () => {
    const changes = [{ id: "c", part: "title" as const, was: "Trams", text: "Night trams" }];
    expect(wrapped(me, article("x1", "One", { changes }))).not.toContain("Night trams");
  });

  it("is nothing where it is no article", () => {
    expect(unwrapped("not json", "x1")).toBeNull();
    expect(unwrapped(JSON.stringify({ kind: 1, content: "hi", tags: [] }), "x1")).toBeNull();
  });
});

describe("two devices' copies", () => {
  const one = article("x1", "One");
  const two = article("x1", "Two");

  it("brings in one begun on another device", () => {
    const met = meeting([], {}, { x1: held(10, one) });
    expect(met.drafts).toEqual([one]);
    expect(met.send).toEqual([]);
  });

  it("sends one begun here, and one written further here", () => {
    expect(meeting([one], {}, {}).send).toEqual(["x1"]);
    expect(meeting([two], { x1: known(one, 10) }, { x1: held(10, one) }).send).toEqual(["x1"]);
    expect(meeting([one], { x1: known(one, 10) }, { x1: held(10, one) }).send).toEqual([]);
  });

  it("takes what was written further there", () => {
    const met = meeting([one], { x1: known(one, 10) }, { x1: held(20, two) });
    expect(met.drafts).toEqual([two]);
    expect(met.send).toEqual([]);
  });

  it("keeps both where both were written further, and loses neither", () => {
    const three = article("x1", "Three");
    const met = meeting([two], { x1: known(one, 10) }, { x1: held(20, three) });
    expect(met.drafts).toEqual([two, { ...three, id: "copy1", copy: true }]);
    expect(met.send).toEqual(["x1", "copy1"]);
  });

  it("are one where they say the same", () => {
    const met = meeting([two], { x1: known(one, 10) }, { x1: held(20, two) });
    expect(met.drafts).toEqual([two]);
    expect(met.send).toEqual([]);
  });

  it("goes here once published or discarded there, unless it was written further here", () => {
    expect(meeting([one], { x1: known(one, 10) }, { x1: held(20, null) }).drafts).toEqual([]);
    const met = meeting([two], { x1: known(one, 10) }, { x1: held(20, null) });
    expect(met.drafts).toEqual([two]);
    expect(met.send).toEqual(["x1"]);
  });

  it("is taken from the other devices once it is gone here, unless it was written further there", () => {
    const met = meeting([], { x1: known(one, 10) }, { x1: held(10, one) }, ["x1"]);
    expect([met.drafts, met.clear]).toEqual([[], ["x1"]]);
    const back = meeting([], { x1: known(one, 10) }, { x1: held(20, two) }, ["x1"]);
    expect([back.drafts, back.clear]).toEqual([[two], []]);
  });

  it("asks nothing of the others for one that never left this device", () => {
    expect(meeting([], {}, {}, ["x1"]).clear).toEqual([]);
  });

  it("stays here where the relays no longer have it", () => {
    const met = meeting([one], { x1: known(one, 10) }, {});
    expect([met.drafts, met.send, met.clear]).toEqual([[one], [], []]);
  });

  it("is sent again before the relays let it go", () => {
    const day = 24 * 60 * 60;
    const met = meet({
      drafts: [one],
      synced: { x1: known(one, 10) },
      gone: [],
      shared: {},
      now: 10 + 46 * day,
      newId: ids(),
    });
    expect(met.send).toEqual(["x1"]);
  });

  it("leaves alone a published one only opened", () => {
    expect(meeting([{ ...one, untouched: true }], {}, {}).send).toEqual([]);
  });
});
