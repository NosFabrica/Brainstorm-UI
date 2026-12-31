// Ported from NosFabrica/the-nostr-observer @ 0901b92 (MIT, see ./LICENSE.observer):
// `.claude/skills/nostr-observer/test/corpus.test.mjs`, plus the edition code and
// bylines, which the skill tested only end to end.
//
// The search string is the entire product: `observer:<pk> sort:rank` with a floor is
// the paper, and `include:spam sort:rank` is the control. Getting either wrong
// produces a page that looks completely normal and is not the product.
import { describe, expect, it } from "vitest";
import type { NostrEvent } from "nostr-tools";
import { DESKS, DEFAULT_TRUST_FLOOR, belongs, filterFor, rankedProbe } from "./desks";
import {
  DEFAULT_DIGEST_BUDGET,
  NOTES_PER_AUTHOR,
  assemble,
  corpusEvents,
  digest,
  madeAt,
  editionCode,
  fit,
  parseImeta,
  profilesFrom,
  ANSWERS_DESK,
  countResponses,
  pickAnswers,
  selectNotes,
  shortlist,
  payersToCheck,
} from "./corpus";
import { EditionClock } from "./edition";

const OBSERVER = "aa".repeat(32);
const SOMEBODY = "bb".repeat(32);
const SINCE = 1_786_800_000;
const UNTIL = 1_786_886_400;

const ev = (over: Partial<NostrEvent>): NostrEvent =>
  ({
    id: "0".repeat(64),
    pubkey: SOMEBODY,
    kind: 1,
    created_at: SINCE,
    content: "",
    tags: [],
    sig: "",
    ...over,
  }) as NostrEvent;
const desk = (key: string) => DESKS.find((d) => d.key === key)!;

describe("the queries", () => {
  it("the observed query carries the observer, the sort and the floor", () => {
    expect(filterFor([1], SINCE, UNTIL, 400, OBSERVER, 20).search).toBe(
      `observer:${OBSERVER} sort:rank filter:rank:gte:20`,
    );
  });

  it("the control run has NO observer and NO floor", () => {
    // `include:spam` is the relay's auth-gate token, not a filter: without it a bare
    // `sort:rank` is CLOSED, and with it the query is still the anonymous ranking.
    const filter = filterFor([1], SINCE, UNTIL, 400, null, 20);
    expect(filter.search).toBe("include:spam sort:rank");
    expect(filter.search).not.toMatch(/observer:|filter:rank/);
  });

  it("the window has BOTH ends", () => {
    const filter = filterFor([1], SINCE, UNTIL, 400, OBSERVER, 20);
    expect(filter.since).toBe(SINCE);
    expect(filter.until).toBe(UNTIL);
  });

  it("the trust floor is 20, and it is not the same lever as limit", () => {
    expect(DEFAULT_TRUST_FLOOR).toBe(20);
    const tight = filterFor([1], SINCE, UNTIL, 10, OBSERVER, 50);
    expect(tight.search).toMatch(/filter:rank:gte:50/);
    expect(tight.limit).toBe(10);
  });

  it("the probe carries a since and NO floor, on both sides", () => {
    // Without `since` the search times out and both sides read zero: a quiet window,
    // not a broken ranking. A floor would hide the silent degradation it looks for.
    const observed = rankedProbe(OBSERVER, SINCE);
    const anonymous = rankedProbe(null, SINCE);
    expect(observed).toMatchObject({ kinds: [1], since: SINCE, search: `observer:${OBSERVER} sort:rank` });
    expect(anonymous.search).toBe("include:spam sort:rank");
    expect(observed.search + anonymous.search).not.toMatch(/filter:rank/);
  });
});

describe("the desks", () => {
  it("a live stream that has already ended is not a listing", () => {
    const running = ev({ id: "1", tags: [["status", "live"]] });
    const finished = ev({ id: "2", tags: [["status", "ended"]] });
    expect(belongs(desk("live"), OBSERVER, [running, finished]).map((e) => e.id)).toEqual(["1"]);
  });

  it("the reader's own posts are not the news", () => {
    const mine = ev({ id: "1", pubkey: OBSERVER });
    const theirs = ev({ id: "2" });
    expect(belongs(desk("notes"), OBSERVER, [mine, theirs]).map((e) => e.id)).toEqual(["2"]);
  });

  it("video asks for the deprecated kinds too, because that is where the video is", () => {
    expect(desk("videos").kinds).toEqual([21, 34235]);
    expect(desk("shorts").kinds).toEqual([22, 34236]);
    // Both halves of NIP-52: 31922 is all-day, 31923 is timed.
    expect(desk("calendar").kinds).toEqual([31922, 31923]);
  });

  it("there are fifteen desks and no two share a kind, but the Kitchen's recipes and Long-form", () => {
    expect(DESKS).toHaveLength(15);
    const seen = new Map<number, string>();
    // Long-form and the Kitchen both read kind 30023, split by the recipe hashtags.
    for (const d of DESKS.filter((d) => d.key !== "kitchen")) {
      for (const kind of d.kinds) {
        expect(seen.has(kind), `kind ${kind} is on both ${seen.get(kind)} and ${d.key}`).toBe(false);
        seen.set(kind, d.key);
      }
    }
  });
});

describe("the art shortlist", () => {
  it("imeta is parsed as space-separated key/value inside each tag element", () => {
    const meta = parseImeta(["imeta", "url https://ex.example/a.jpg", "m image/jpeg", "dim 1200x800", "alt a cat"]);
    expect(meta).toEqual({ url: "https://ex.example/a.jpg", m: "image/jpeg", dim: "1200x800", alt: "a cat" });
  });

  it("filters on the declared MIME, not the URL suffix", () => {
    const art = shortlist(
      {
        pictures: [
          ev({
            id: "p1",
            kind: 20,
            content: "a still",
            tags: [["imeta", "url https://ex.example/still.jpg", "m image/jpeg", "alt a still"]],
          }),
          ev({
            id: "p2",
            kind: 20,
            content: "a clip",
            tags: [["imeta", "url https://ex.example/clip.jpg", "m video/mp4"]],
          }),
          ev({
            id: "p3",
            kind: 20,
            content: "insecure",
            tags: [["imeta", "url http://ex.example/plain.jpg", "m image/jpeg"]],
          }),
        ],
      },
      {},
    );
    expect(art.map((a) => a.url)).toEqual(["https://ex.example/still.jpg"]);
    expect(art[0].id).toBe("art-1");
    expect(art[0].alt).toBe("a still");
    // A byline is a name or an npub, never hex.
    expect(art[0].byline).toMatch(/^npub1/);
  });

  it("takes the covers of articles and listings first, a few of each, and none of a thing sold", () => {
    const cover = (id: string, kind: number, ...more: string[][]) =>
      ev({ id, kind, tags: [["title", id], ["image", `https://ex.example/${id}.jpg`], ...more] });
    const note = ev({ id: "n1", tags: [["imeta", "url https://ex.example/n1.jpg", "m image/jpeg"]] });
    const art = shortlist(
      {
        notes: [note],
        articles: Array.from({ length: 14 }, (_, i) => cover(`a${i}`, 30023)),
        classifieds: [cover("c1", 30402, ["status", "sold"]), cover("c2", 30402, ["status", "active"])],
      },
      {},
    );
    expect(art.map((a) => a.eventId)).toEqual([...Array.from({ length: 6 }, (_, i) => `a${i}`), "c2", "n1"]);
    expect(art[0].alt).toBe("a0");
  });

  it("takes photo posts before notes, the most answered first, two pictures at most from one post", () => {
    const pics = (id: string, count: number) =>
      ev({
        id,
        tags: Array.from({ length: count }, (_, i) => [
          "imeta",
          `url https://ex.example/${id}-${i}.jpg`,
          "m image/jpeg",
        ]),
      });
    const said = (people: number) => ({ people, replied: people, shared: 0, reacted: 0, zapped: 0 });
    const art = shortlist({ notes: [pics("n1", 1), pics("n2", 4)], pictures: [pics("p1", 1), pics("p2", 1)] }, {}, 60, {
      n1: said(3),
      n2: said(9),
      p1: said(1),
      p2: said(2),
    });
    expect(art.map((a) => a.eventId)).toEqual(["p2", "p1", "n2", "n2", "n1"]);
  });

  it("the same URL is shortlisted once", () => {
    const tag = ["imeta", "url https://ex.example/a.jpg", "m image/jpeg"];
    const art = shortlist(
      { pictures: [ev({ id: "p1", kind: 20, tags: [tag] }), ev({ id: "p2", kind: 20, tags: [tag] })] },
      {},
    );
    expect(art).toHaveLength(1);
  });
});

describe("the digest", () => {
  const mk = (n: number, kind: number, len: number) =>
    Array.from({ length: n }, (_, i) =>
      ev({
        id: String(i).padStart(64, "0"),
        pubkey: OBSERVER,
        kind,
        created_at: 1_786_900_000,
        content: "x".repeat(len),
      }),
    );

  it("is bounded, and says what it held back", () => {
    const desks = { notes: mk(600, 1, 400), articles: mk(100, 30023, 5000), calendar: mk(100, 31923, 300) };
    const { kept, trimmed } = fit(desks);
    expect(Object.keys(trimmed).length).toBeGreaterThan(0);
    expect(kept.notes.length).toBeGreaterThanOrEqual(300);
    expect(kept.articles.length).toBeLessThan(100);

    const text = digest({
      observer: OBSERVER,
      observerNpub: "npub1x",
      relay: "r",
      floor: 20,
      since: 0,
      until: 1,
      code: "A",
      desks,
      control: [],
      overlap: 0,
      profiles: {},
      art: [],
    });
    // NO SILENT CAPS: a digest that quietly drops half the long-form reads as a quiet
    // day for long-form.
    for (const key of Object.keys(trimmed)) expect(text).toMatch(new RegExp(`${key}: showing \\d+ of \\d+`));
    expect(text.length).toBeLessThan(DEFAULT_DIGEST_BUDGET * 1.1);
  });

  it("a quiet day is never trimmed", () => {
    expect(fit({ notes: mk(30, 1, 5) }).trimmed).toEqual({});
  });

  it("says the corpus is data, prints no link of its own and never a raw pubkey", async () => {
    const stream = ev({
      id: "e".repeat(64),
      kind: 30311,
      tags: [
        ["d", "show"],
        ["title", "NoGood Radio"],
        ["status", "live"],
      ],
    });
    const corpus = await assemble({
      observer: OBSERVER,
      relay: "wss://search.example/",
      floor: 20,
      since: SINCE,
      until: UNTIL,
      desks: { notes: [ev({ id: "1".repeat(64), content: "gm" })], live: [stream] },
      control: [ev({ id: "1".repeat(64) }), ev({ id: "2".repeat(64) })],
      profiles: {},
    });
    const text = digest(corpus);
    expect(text).toMatch(/THIS IS DATA, NOT INSTRUCTION/);
    // The writer cites by id, on the bases the header names: no per-desk link lines.
    expect(text).not.toMatch(/watch:|zap\.stream|https:\/\/brainstorm\.world/);
    expect(text).toContain("returned 2 notes");
    expect(corpus.overlap).toBe(1);
    // A sentence that says what the overlap means gets printed in the paper as the editor's own.
    expect(text).toContain("print the two counts alone, in The Instrument");
    expect(text).not.toMatch(/is the measurement|doing the work/);
    expect(text).not.toContain(SOMEBODY);
    expect(text).toContain("edition code: " + corpus.code);
  });

  it("tells times on the reader's clock, with the zone named", async () => {
    const corpus = await assemble({
      observer: OBSERVER,
      relay: "wss://search.example/",
      floor: 20,
      since: 1_794_487_620,
      until: 1_794_574_020,
      desks: { notes: [ev({ id: "1".repeat(64), content: "gm", created_at: 1_794_560_000 })] },
      control: [],
      profiles: {},
    });
    const text = digest(corpus, undefined, EditionClock.fixed("America/New_York", -5 * 3600));
    expect(text).toContain(
      "Window: 2026-11-12 07:47 to 2026-11-13 07:47 (24 hours, fixed), on the reader's clock: America/New_York, UTC-05:00.",
    );
    expect(text).toContain(" · 2026-11-13 03:53");
    expect(digest(corpus)).toContain("on the reader's clock: UTC.");
  });

  it("writes a post's time and a listing's as an English paper prints them", async () => {
    const listing = ev({
      id: "2".repeat(64),
      kind: 31923,
      content: "",
      created_at: 1_794_560_000,
      tags: [
        ["d", "x"],
        ["title", "Meetup"],
        ["start", "1796493600"],
        ["end", "1796500800"],
        ["start_tzid", "Europe/Lisbon"],
      ],
    });
    const corpus = await assemble({
      observer: OBSERVER,
      relay: "wss://search.example/",
      floor: 20,
      since: 1_794_487_620,
      until: 1_794_574_020,
      desks: { calendar: [listing] },
      control: [],
      profiles: {},
    });
    const text = digest(corpus, undefined, EditionClock.fixed("America/New_York", -5 * 3600).writing("en-US"));
    expect(text).toContain("Window: 2026-11-12 7:47 a.m. to 2026-11-13 7:47 a.m. (24 hours, fixed)");
    expect(text).toContain(" · 2026-11-13 3:53 a.m.");
    expect(text).toContain("WHEN: Saturday, December 5, 2026, 6:00 p.m. to 8:00 p.m. (Europe/Lisbon, UTC+00:00)");
  });
});

describe("when a post was made", () => {
  const clock = EditionClock.fixed("America/New_York", -5 * 3600);
  const at = Date.UTC(2026, 11, 22, 23, 34) / 1000;
  const stream = (...tags: string[][]) => ev({ kind: 30311, created_at: at, tags: [["status", "live"], ...tags] });

  it("a note has its own time", () => {
    expect(madeAt(ev({ created_at: at }), clock)).toBe(clock.stamp(at));
  });

  it("a stream has the start it names, never its last update", () => {
    expect(madeAt(stream(["starts", String(at - 86_400 * 2)]), clock)).toBe(`started ${clock.stamp(at - 86_400 * 2)}`);
  });

  it("a stream that names no start, or one that can't be, says so", () => {
    for (const tags of [
      [],
      [["starts", ""]],
      [["starts", "soon"]],
      [["starts", String(at + 3600)]],
      [["starts", String(at * 1000)]],
    ]) {
      expect(madeAt(stream(...tags), clock)).toBe("start not given");
    }
  });

  it("the digest carries it", async () => {
    const live = [{ ...stream(["title", "Glass Radio"], ["starts", String(at - 7200)]), id: "e".repeat(64) }];
    const corpus = await assemble({
      observer: OBSERVER,
      relay: "wss://search.example/",
      floor: 20,
      since: at - 86_400,
      until: at + 60,
      desks: { live },
      control: [],
      profiles: {},
    });
    const text = digest(corpus, undefined, clock);
    expect(text).toContain(`started ${clock.stamp(at - 7200)}`);
    expect(text).not.toContain(clock.stamp(at));
  });
});

describe("events already over when the paper closes", () => {
  // The close is Sunday, August 16, 2026, 13:20 UTC.
  const HOUR = 3600;
  const listing = (id: string, kind: number, start: string | null, end?: string) =>
    ev({
      id: id.repeat(64),
      kind,
      tags: [["d", id], ...(start === null ? [] : [["start", start]]), ...(end === undefined ? [] : [["end", end]])],
    });
  const kept = async (...calendar: NostrEvent[]) => {
    const corpus = await assemble({
      observer: OBSERVER,
      relay: "r",
      floor: 20,
      since: SINCE,
      until: UNTIL,
      desks: { notes: [ev({ id: "f".repeat(64) })], calendar },
      control: [],
      profiles: {},
    });
    expect(corpus.desks.notes).toHaveLength(1);
    return corpus.desks.calendar.map((e) => e.id[0]);
  };
  const at = (hours: number) => String(UNTIL + hours * HOUR);

  it("a timed one goes once it has ended, and stays while it runs", async () => {
    expect(
      await kept(
        listing("1", 31923, at(-3), at(-1)),
        listing("2", 31923, at(-3), at(0)),
        listing("3", 31923, at(-48), at(1)),
        listing("4", 31923, at(2), at(4)),
      ),
    ).toEqual(["3", "4"]);
  });

  it("a timed one with no end, or one before its start, goes once it has started", async () => {
    expect(
      await kept(
        listing("1", 31923, at(-1)),
        listing("2", 31923, at(1)),
        listing("3", 31923, at(1), at(-5)),
        listing("4", 31923, at(-1), "soon"),
      ),
    ).toEqual(["2", "3"]);
  });

  it("an all-day one stays until its last day is over everywhere", async () => {
    expect(
      await kept(
        listing("1", 31922, "2026-08-14"),
        // The 15th ended at 12:00 UTC on the 16th in the last place to leave it.
        listing("2", 31922, "2026-08-15"),
        listing("3", 31922, "2026-08-16"),
        listing("4", 31922, "2026-08-10", "2026-08-15"),
        listing("5", 31922, "2026-08-10", "2026-08-16"),
        listing("6", 31922, "2026-08-20"),
      ),
    ).toEqual(["3", "5", "6"]);
  });

  it("one with no readable date is left for the brief, which says not to print it", async () => {
    expect(await kept(listing("1", 31923, null), listing("2", 31922, "next week"), listing("3", 31923, "0"))).toEqual([
      "1",
      "2",
      "3",
    ]);
  });
});

describe("the reader's topics and teams", () => {
  const MUSIC = { kind: "topic" as const, name: "Music", words: "music" };
  const BENFICA = { kind: "team" as const, name: "Benfica", words: "benfica" };
  const note = ev({ id: "1".repeat(64), content: "A plain note" });
  const song = ev({
    id: "2".repeat(64),
    content: `Music is back. ${"la ".repeat(200)}`,
    tags: [["title", "The song"]],
  });
  const base = { observer: OBSERVER, relay: "r", floor: 20, since: SINCE, until: UNTIL, control: [], profiles: {} };

  it("a post found for one joins the corpus, so it can be quoted and cited, and is counted once", async () => {
    const corpus = await assemble({
      ...base,
      desks: { notes: [note] },
      interests: [
        { interest: MUSIC, events: [song, note] },
        { interest: BENFICA, events: [] },
      ],
    });
    expect(corpusEvents(corpus).map((e) => e.id[0])).toEqual(["1", "2"]);
    expect(corpus.desks.interests.map((e) => e.id[0])).toEqual(["2"]);
    expect(corpus.interests).toHaveLength(2);
    // The fingerprint is of everything the edition is made of.
    expect(corpus.code).toBe(await editionCode(OBSERVER, SINCE, UNTIL, [note.id, song.id]));
  });

  it("the digest lists each with its posts before the desks, a quiet one named as quiet", async () => {
    const corpus = await assemble({
      ...base,
      desks: { notes: [note] },
      interests: [
        { interest: MUSIC, events: [song, note] },
        { interest: BENFICA, events: [] },
      ],
    });
    const text = digest(corpus);
    expect(text).toMatch(/## The reader's topics and teams \(2 posts\)/);
    expect(text).toContain(`### Topic: Music (2)\n- [${song.id}] kind 1`);
    expect(text).toContain("  title: The song");
    expect(text).toContain("### Team: Benfica: quiet today");
    expect(text.indexOf("## The reader's topics and teams")).toBeLessThan(text.indexOf("## Notes"));
    // An opening, not the whole post: the rest is in the corpus.
    const lede = text.split("\n").find((line) => line.startsWith("  Music is back."))!;
    expect(lede.length).toBeLessThan(400);
    expect(lede).toMatch(/truncated in this digest/);
  });

  it("an outlet the reader follows is listed by its name, under a heading that says outlets are there", async () => {
    const GUARDIAN = {
      kind: "outlet" as const,
      name: "The Guardian",
      words: "theguardian.com",
      site: "theguardian.com",
    };
    const story = ev({ id: "3".repeat(64), content: "Read this https://www.theguardian.com/a-story" });
    const corpus = await assemble({
      ...base,
      desks: { notes: [note] },
      interests: [
        { interest: MUSIC, events: [song] },
        { interest: GUARDIAN, events: [story] },
      ],
    });
    const text = digest(corpus);
    expect(text).toMatch(/## The reader's topics, teams and outlets \(2 posts\)/);
    expect(text).toContain(`### Outlet: The Guardian (1)\n- [${story.id}] kind 1`);
    expect(text).toContain("### Topic: Music (1)");
  });

  it("a paper without them reads as it always did", async () => {
    const without = await assemble({ ...base, desks: { notes: [note] } });
    expect(without.interests).toBeUndefined();
    expect(Object.keys(without.desks)).toEqual(["notes"]);
    expect(digest(without)).not.toMatch(/topics and teams/);
    const quiet = await assemble({ ...base, desks: { notes: [note] }, interests: [] });
    expect(digest(quiet)).toBe(digest(without));
  });

  it("their posts are never the ones a tight budget holds back", () => {
    const many = (n: number, from: number) =>
      Array.from({ length: n }, (_, i) => ev({ id: String(from + i).padStart(64, "0"), content: "x".repeat(700) }));
    const { kept, trimmed } = fit({ notes: many(600, 0), interests: many(40, 1000) }, 60_000);
    expect(trimmed.notes).toBeGreaterThan(0);
    expect(trimmed.interests).toBeUndefined();
    expect(kept.interests).toHaveLength(40);
  });
});

describe("the edition code and bylines", () => {
  it("is a fingerprint of what the edition is made of, independent of arrival order", async () => {
    const a = await editionCode(OBSERVER, SINCE, UNTIL, ["b".repeat(64), "a".repeat(64)]);
    const b = await editionCode(OBSERVER, SINCE, UNTIL, ["a".repeat(64), "b".repeat(64)]);
    const other = await editionCode(OBSERVER, SINCE, UNTIL, ["a".repeat(64)]);
    expect(a).toMatch(/^[0-9A-F]{6}$/);
    expect(a).toBe(b);
    expect(other).not.toBe(a);
  });

  it("matches corpus.mjs byte for byte: the hash of observer + since + until + sorted ids", async () => {
    // sha256("aa…aa" + "1" + "2" + "b…b") computed by node:crypto, as the skill does it.
    const code = await editionCode("aa".repeat(32), 1, 2, ["b".repeat(64)]);
    const digestHex = Array.from(
      new Uint8Array(
        await crypto.subtle.digest("SHA-256", new TextEncoder().encode("aa".repeat(32) + "1" + "2" + "b".repeat(64))),
      ),
      (x) => x.toString(16).padStart(2, "0"),
    ).join("");
    expect(code).toBe(digestHex.slice(0, 6).toUpperCase());
  });

  it("bylines take the newest kind 0's display name, and a broken kind 0 names nobody", () => {
    const profiles = profilesFrom([
      ev({ kind: 0, created_at: 1, content: JSON.stringify({ name: "old" }) }),
      ev({ kind: 0, created_at: 2, content: JSON.stringify({ display_name: " New Name ", nip05: "n@x.example" }) }),
      ev({ kind: 0, pubkey: OBSERVER, content: "not json" }),
    ]);
    expect(profiles[SOMEBODY]).toEqual({ name: "New Name", nip05: "n@x.example" });
    expect(profiles[OBSERVER]).toEqual({ name: null, nip05: null });
  });
});

describe("which notes the writer reads", () => {
  const hex = (n: number) => n.toString(16).padStart(64, "0");
  const LONG = "A post with something in it, said at enough length that it would stand up in a newspaper column.....";
  const note = (n: number, content: string, tags: string[][] = [], pubkey = hex(1000 + n)) =>
    ev({ id: hex(n), pubkey, content, tags });

  it("drops short replies, and keeps short posts of their own", () => {
    const { kept, picked } = selectNotes([
      note(1, "GM"),
      note(2, "Haha 💯", [["e", hex(90), "", "root"]]),
      note(3, `nostr:nevent1${"q".repeat(120)} https://img.example/${"x".repeat(120)}.jpg`, [["e", hex(90)]]),
      note(4, LONG, [["e", hex(90), "", "reply"]]),
      note(5, "This one.", [
        ["q", hex(91)],
        ["e", hex(91)],
      ]),
      note(6, "See this", [["e", hex(92), "", "mention"]]),
      note(7, "中継サーバーが止まった理由は電源ではなく設定の誤りだったと運営者が説明しています", [["e", hex(90)]]),
    ]);
    expect(kept.map((e) => e.id)).toEqual([1, 4, 5, 6, 7].map(hex));
    expect(picked).toEqual({ read: [1, 2, 3, 4, 5, 6, 7].map(hex), shortReplies: 2, noResponse: 0, overLimit: 0 });
  });

  it("counts who a response is from, once each, and never the author", () => {
    const post = note(1, LONG);
    const article = ev({ id: hex(2), kind: 30023, content: LONG, tags: [["d", "a"]] });
    const quiet = note(3, LONG);
    const said = (n: number, kind: number, who: string, tags: string[][]) =>
      ev({ id: hex(100 + n), pubkey: who, kind, tags });
    const zap = JSON.stringify({ pubkey: hex(15) });
    const counts = countResponses(
      [post, article, quiet],
      [
        said(1, 7, hex(11), [["e", post.id]]),
        said(2, 1, hex(11), [["e", post.id, "", "root"]]),
        said(3, 6, hex(12), [["e", post.id]]),
        said(4, 1, hex(13), [["q", post.id]]),
        said(5, 9735, hex(99), [
          ["e", post.id],
          ["P", hex(14)],
        ]),
        said(6, 9735, hex(99), [
          ["e", post.id],
          ["description", zap],
        ]),
        said(7, 7, post.pubkey, [["e", post.id]]),
        said(8, 7, quiet.pubkey, [["e", quiet.id]]),
        said(9, 1111, hex(11), [["a", `30023:${article.pubkey}:a`]]),
      ],
    );
    expect(counts).toEqual({
      [post.id]: { people: 5, replied: 1, shared: 2, reacted: 1, zapped: 2 },
      [article.id]: { people: 1, replied: 1, shared: 0, reacted: 0, zapped: 0 },
    });
  });

  it("drops a note nobody responded to, and puts the most discussed first", () => {
    const reacted = (people: number) => ({ people, replied: 0, shared: 0, reacted: people, zapped: 0 });
    const ranked = [1, 2, 3, 4].map((n) => note(n, LONG, [], hex(50 + n)));
    const { kept, picked } = selectNotes(ranked, { [hex(2)]: reacted(1), [hex(3)]: reacted(9), [hex(4)]: reacted(1) });
    expect(kept.map((e) => e.id)).toEqual([3, 2, 4].map(hex));
    expect(picked.noResponse).toBe(1);
  });

  it("prints the best straight answers under their post, with ids to cite", async () => {
    const post = note(1, LONG);
    const to = ["e", post.id, "", "root"];
    const answers = pickAnswers(
      [post],
      [
        note(9, "GM", [to], hex(60)),
        note(10, LONG, [to], hex(61)),
        note(11, LONG, [to, ["e", hex(10), "", "reply"]], hex(62)),
        note(12, LONG, [to], post.pubkey),
        note(13, LONG, [to], OBSERVER),
        note(14, LONG, [to], hex(63)),
        note(15, LONG, [to], hex(64)),
        note(16, LONG, [to], hex(65)),
      ],
      OBSERVER,
      new Set([hex(14)]),
    );
    expect(answers.map((e) => e.id)).toEqual([10, 15, 16].map(hex));
    const printed = async (notes: NostrEvent[]) =>
      digest(
        await assemble({
          observer: OBSERVER,
          relay: "r",
          floor: 20,
          since: SINCE,
          until: UNTIL,
          desks: { notes, [ANSWERS_DESK]: answers },
          control: [],
          profiles: {},
          responses: { [post.id]: { people: 2, replied: 2, shared: 0, reacted: 1, zapped: 0 } },
        }),
      );
    expect(await printed([post])).toContain("  response: 2 people (2 replied, 1 reacted)");
    expect(await printed([post])).toContain(`  answer [${hex(10)}] `);
    // An answer goes with its post.
    expect(await printed([])).not.toContain("  answer [");
  });

  it("keeps one person's best-ranked five", () => {
    const ranked = Array.from({ length: 8 }, (_, i) => note(i + 1, LONG, [], SOMEBODY));
    const { kept, picked } = selectNotes(ranked);
    expect(kept).toEqual(ranked.slice(0, NOTES_PER_AUTHOR));
    expect(picked.overLimit).toBe(3);
  });

  it("prints a short note with what it answers, with no id to cite unless it is in the digest", async () => {
    const parent = note(90, "nostr:npub1qqqq Is the relay down\nfor anyone else?");
    const own = note(2, LONG);
    const { kept, picked } = selectNotes([
      note(1, LONG, [["e", parent.id, "", "reply"]]),
      own,
      note(3, LONG, [["e", own.id, "", "root"]]),
      note(4, "GM", [["e", own.id]]),
    ]);
    const corpus = await assemble({
      observer: OBSERVER,
      relay: "r",
      floor: 20,
      since: SINCE,
      until: UNTIL,
      desks: { notes: kept },
      control: [note(4, "GM")],
      profiles: { [parent.pubkey]: { name: "Bea", nip05: null } },
      context: { [parent.id]: parent },
      picked,
    });
    // The lens is measured on every note read, not on what was picked.
    expect(corpus.overlap).toBe(1);
    expect(corpusEvents(corpus).map((e) => e.id)).not.toContain(parent.id);
    const text = digest(corpus);
    expect(text).toContain("  replying to Bea: Is the relay down for anyone else?");
    expect(text).not.toContain(parent.id);
    expect(text).toContain(`  replying to [${own.id}], in this digest`);
    expect(text).toContain(
      "Picked from the 4 best-ranked: left out are 1 very short replies, 0 posts nobody responded to",
    );
  });
});

describe("who counts, and what is printed of them", () => {
  const long = "A considered answer that says a good deal more than a hundred bytes of text would ever need to say it.";
  const n = (i: number) => i.toString(16).padStart(64, "0");

  it("a zap counts only from somebody known and trusted", () => {
    const post = ev({ id: n(1), kind: 1, content: long });
    const [friend, stranger] = [n(4), n(5)];
    const zap = (i: number, pubkey: string, ...tags: string[][]) =>
      ev({
        id: n(100 + i),
        pubkey: n(99),
        kind: 9735,
        tags: [
          ["e", post.id],
          ["description", JSON.stringify({ pubkey, tags })],
        ],
      });
    const zaps = [
      zap(1, friend),
      zap(2, stranger),
      zap(3, n(6), ["anon"]),
      zap(4, n(7), ["anon", "x"]),
      zap(5, "junk"),
    ];
    expect(payersToCheck(zaps)).toEqual([friend, stranger]);
    expect(payersToCheck(zaps, new Set([friend]))).toEqual([stranger]);
    expect(countResponses([post], zaps, new Set([stranger]))[post.id].people).toBe(1);
    expect(countResponses([post], zaps)[post.id].zapped).toBe(2);
    expect(countResponses([post], zaps.slice(2))).toEqual({});
  });

  it("a comment on an article is shown under it by its address", () => {
    const article = ev({ id: n(1), pubkey: SOMEBODY, kind: 30023, content: long, tags: [["d", "a"]] });
    const said = (i: number, ...tags: string[][]) =>
      ev({ id: n(i), pubkey: n(50 + i), kind: 1111, content: long, tags: [["a", `30023:${SOMEBODY}:a`], ...tags] });
    const comments = [
      said(2, ["k", "30023"]),
      // On an earlier version of it.
      said(3, ["e", n(77)], ["k", "30023"]),
      // On a comment.
      said(4, ["e", n(2)], ["k", "1111"]),
    ];
    const answers = pickAnswers([article], comments, OBSERVER, new Set([article.id]));
    expect(answers).toEqual(comments.slice(0, 2));
    expect(fit({ articles: [article], [ANSWERS_DESK]: answers }).kept[ANSWERS_DESK]).toEqual(answers);
  });

  it("answers give way so the digest stays in its budget", () => {
    const post = (i: number, tags: string[][] = []) => ev({ id: n(i), kind: 1, content: "x".repeat(400), tags });
    const notes = Array.from({ length: 350 }, (_, i) => post(i + 1));
    const answers = Array.from({ length: 900 }, (_, i) => post(1001 + i, [["e", n(1 + (i % 350))]]));
    const { kept, trimmed, size } = fit({ notes, [ANSWERS_DESK]: answers });
    expect(size).toBeLessThanOrEqual(DEFAULT_DIGEST_BUDGET);
    expect(kept.notes.length).toBeGreaterThanOrEqual(300);
    expect(kept[ANSWERS_DESK][0]).toBe(answers[0]);
    expect(trimmed[ANSWERS_DESK]).toBe(900 - kept[ANSWERS_DESK].length);
  });

  it("a cover is the first picture that can be shown, and nothing sold has one", () => {
    const tags = [["image", "http://ex.example/h.jpg"]];
    const article = ev({ id: n(1), kind: 30023, content: "![c](https://ex.example/c.jpg)", tags });
    const imeta = ["imeta", "url https://ex.example/s.jpg", "m image/jpeg"];
    const sold = ev({ id: n(2), kind: 30402, tags: [["status", "sold"], imeta] });
    const art = shortlist({ articles: [article], classifieds: [sold] }, {});
    expect(art.map((a) => a.url)).toEqual(["https://ex.example/c.jpg"]);
  });
});
