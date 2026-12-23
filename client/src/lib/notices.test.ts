/** What reaches the reader about their own posts: what it is, whose counts, and how it is grouped. */
import { describe, expect, it } from "vitest";
import type { NostrEvent } from "nostr-tools";
import { nip19 } from "nostr-tools";
import { grouped, isNew, noticeOf, referredTo, reaches, type Held } from "./notices";

const ME = "1".repeat(64);
const ANA = "a".repeat(64);
const RUI = "b".repeat(64);
const id = (c: string) => c.repeat(64);
const event = (over: Partial<NostrEvent> = {}): NostrEvent => ({
  id: id("e"),
  pubkey: ANA,
  kind: 1,
  created_at: 1_700_000_000,
  content: "Agreed.",
  tags: [["p", ME]],
  sig: "f".repeat(128),
  ...over,
});
const mine = event({ id: id("2"), pubkey: ME, content: "Trams at night?", tags: [] });
const ruis = event({ id: id("3"), pubkey: RUI, content: "Buses.", tags: [] });
const held: Held = { event: (i) => [mine, ruis].find((e) => e.id === i), address: () => undefined };
const what = (e: NostrEvent) => noticeOf(e, ME, held)?.what ?? null;

describe("what it is", () => {
  it("a reply to a post of theirs, and to nobody else's", () => {
    const root = ["e", mine.id, "", "root"];
    expect(what(event({ tags: [root, ["p", ME]] }))).toBe("reply");
    expect(what(event({ tags: [root, ["e", ruis.id, "", "reply"], ["p", ME], ["p", RUI]] }))).toBe("thread");
  });

  it("knows whose post it answers from the tag, before the post is in hand", () => {
    expect(
      what(
        event({
          tags: [
            ["e", id("9"), "", "root", ME],
            ["p", ME],
          ],
        }),
      ),
    ).toBe("reply");
    expect(
      what(
        event({
          tags: [
            ["e", id("9"), "", "root"],
            ["p", ME],
          ],
        }),
      ),
    ).toBe("thread");
  });

  it("a comment on an article of theirs, and a reply to a comment", () => {
    const article = `30023:${ME}:trams`;
    const on = [
      ["A", article],
      ["K", "30023"],
      ["P", ME],
      ["a", article],
      ["k", "30023"],
      ["p", ME],
    ];
    expect(what(event({ kind: 1111, tags: on }))).toBe("comment");
    const under = [
      ["A", article],
      ["K", "30023"],
      ["e", id("9"), "", ME],
      ["k", "1111"],
      ["p", ME],
    ];
    expect(what(event({ kind: 1111, tags: under }))).toBe("reply");
  });

  it("a quote of one, by its tag or in the words", () => {
    expect(
      what(
        event({
          tags: [
            ["q", mine.id, "", ME],
            ["p", ME],
          ],
        }),
      ),
    ).toBe("quote");
    expect(what(event({ content: `Yes nostr:${nip19.noteEncode(mine.id)}` }))).toBe("quote");
    expect(
      what(
        event({
          tags: [
            ["q", ruis.id, "", RUI],
            ["p", ME],
          ],
        }),
      ),
    ).toBe("mention");
  });

  it("their name in the words, in a conversation too", () => {
    const named = `Ask nostr:${nip19.npubEncode(ME)}`;
    expect(what(event({ content: named }))).toBe("mention");
    expect(
      what(
        event({
          content: named,
          tags: [
            ["e", ruis.id, "", "root"],
            ["p", ME],
          ],
        }),
      ),
    ).toBe("mention");
  });

  it("a repost of one, and not of a post that only names them", () => {
    expect(
      what(
        event({
          kind: 6,
          content: "",
          tags: [
            ["e", mine.id],
            ["p", ME],
          ],
        }),
      ),
    ).toBe("repost");
    expect(
      what(
        event({
          kind: 6,
          content: "",
          tags: [
            ["e", ruis.id],
            ["p", RUI],
            ["p", ME],
          ],
        }),
      ),
    ).toBeNull();
    // Not in hand: the first it names is its author.
    expect(
      what(
        event({
          kind: 6,
          content: "",
          tags: [
            ["e", id("9")],
            ["p", ME],
          ],
        }),
      ),
    ).toBe("repost");
    expect(
      what(
        event({
          kind: 6,
          content: "",
          tags: [
            ["e", id("9")],
            ["p", RUI],
            ["p", ME],
          ],
        }),
      ),
    ).toBeNull();
  });

  it("nothing they did themselves, that isn't to them, or of another kind", () => {
    expect(what(event({ pubkey: ME }))).toBeNull();
    expect(what(event({ tags: [["p", RUI]] }))).toBeNull();
    expect(
      what(
        event({
          kind: 7,
          tags: [
            ["e", mine.id],
            ["p", ME],
          ],
        }),
      ),
    ).toBeNull();
  });

  it("says which post it is about, to be asked for once", () => {
    const reply = event({
      tags: [
        ["e", mine.id, "", "root"],
        ["p", ME],
      ],
    });
    expect(noticeOf(reply, ME, held)?.about).toEqual({ id: mine.id });
    expect(
      referredTo([
        reply,
        event({
          kind: 6,
          content: "",
          tags: [
            ["e", id("9")],
            ["p", ME],
          ],
        }),
      ]),
    ).toEqual([mine.id, id("9")]);
  });
});

describe("whose count", () => {
  const trust = (score: number | null | undefined, over = {}) => ({
    follows: new Set<string>(),
    scoreOf: () => score,
    mutedOf: () => false,
    ...over,
  });
  it("people they follow, and people verified; the rest are others", () => {
    expect(reaches(ANA, trust(null, { follows: new Set([ANA]) }))).toBe("you");
    expect(reaches(ANA, trust(0.02))).toBe("you");
    expect(reaches(ANA, trust(0.019))).toBe("others");
    expect(reaches(ANA, trust(null))).toBe("others");
  });
  it("nobody before their score is in, and never someone muted", () => {
    expect(reaches(ANA, trust(undefined))).toBe("waiting");
    expect(reaches(ANA, trust(0.9, { follows: new Set([ANA]), mutedOf: () => true }))).toBe("never");
  });
});

describe("the list", () => {
  const repost = (by: string, at: number, of = mine.id) =>
    noticeOf(
      event({
        id: by.slice(0, 32) + of.slice(0, 32),
        pubkey: by,
        kind: 6,
        content: "",
        created_at: at,
        tags: [
          ["e", of],
          ["p", ME],
        ],
      }),
      ME,
      held,
    )!;
  it("puts reposts of one post together, at the newest, each person once", () => {
    const reply = noticeOf(
      event({
        created_at: 20,
        tags: [
          ["e", mine.id, "", "root"],
          ["p", ME],
        ],
      }),
      ME,
      held,
    )!;
    const rows = grouped([repost(ANA, 10), reply, repost(RUI, 30), repost(ANA, 5), repost(ANA, 1, id("9"))]);
    expect(rows.map((r) => [r.what, r.at, r.people])).toEqual([
      ["repost", 30, [RUI, ANA]],
      ["reply", 20, [ANA]],
      ["repost", 1, [ANA]],
    ]);
  });
  it("is new after the last look", () => {
    const [row] = grouped([repost(ANA, 10), repost(RUI, 30)]);
    expect(isNew(row, 29)).toBe(true);
    expect(isNew(row, 30)).toBe(false);
  });
});
