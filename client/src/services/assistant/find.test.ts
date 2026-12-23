/** What each kind of thing is found from, and what a card says of it. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NostrEvent } from "nostr-tools";
import type { FindAsk } from "@/lib/assistant/find/find";
import type { WavlakeSong } from "@/lib/wavlake";

const h = vi.hoisted(() => ({
  search: vi.fn(),
  songs: vi.fn(),
  trending: vi.fn(),
  artists: vi.fn(),
  by: vi.fn(),
  names: vi.fn(),
}));
vi.mock("@/services/assistant/search", () => ({ runAssistantSearch: h.search }));
vi.mock("@/services/nostr", () => ({ fetchProfileMap: h.names }));
vi.mock("@/lib/wavlake", async (original) => ({
  ...(await original<typeof import("@/lib/wavlake")>()),
  searchWavlakeTracks: h.songs,
  fetchWavlakeTrending: h.trending,
  wavlakeArtistsFor: h.artists,
  wavlakeArtistTracks: h.by,
}));

import { findThings } from "./find";

const DAY = 86_400;
const now = () => Math.floor(Date.now() / 1000);
let n = 0;
const event = (kind: number, tags: string[][], over: Partial<NostrEvent> = {}): NostrEvent => ({
  id: (++n).toString(16).padStart(64, "e"),
  pubkey: "a".repeat(64),
  kind,
  created_at: now() - 3600,
  content: "",
  tags: [["d", `d${n}`], ...tags],
  sig: "s",
  ...over,
});
const came = (...rows: (NostrEvent | [NostrEvent, { author?: string }])[]) =>
  h.search.mockResolvedValue({
    more: false,
    found: rows.map((r) => {
      const [e, over] = Array.isArray(r) ? r : [r, {}];
      return { event: e, author: "Ana", rank: null, ...over };
    }),
  });
const song = (title: string, artist: string, over: Partial<WavlakeSong> = {}): WavlakeSong => ({
  id: `wavlake:${title}`,
  title,
  artist,
  audio: `https://cdn.test/${title}.mp3`,
  url: `https://wavlake.com/track/${title}`,
  source: "wavlake",
  artistNpub: "",
  ...over,
});
const find = (over: Partial<FindAsk>) =>
  findThings({ what: "read", words: "", fresh: false, ...over }, { pov: "nosfabrica", userPubkey: "f".repeat(64) });

beforeEach(() => {
  vi.clearAllMocks();
  came();
  h.names.mockResolvedValue(new Map());
  for (const f of [h.songs, h.trending, h.artists, h.by]) f.mockResolvedValue([]);
});

describe("something to listen to", () => {
  it("is what was published on Nostr and what Wavlake has, each to be played", async () => {
    came(
      event(31337, [
        ["title", "Swamp"],
        ["artist", "Abel Marlow"],
        ["media", "https://a.test/swamp.mp3"],
        ["duration", "222"],
      ]),
    );
    h.songs.mockResolvedValue([song("Hollow", "Abel Marlow", { durationSec: 61 })]);
    const { things } = await find({ what: "listen", words: "abel marlow" });
    expect(things).toMatchObject([
      { title: "Swamp", by: "Abel Marlow", line: "3:42", act: { do: "play", src: "https://a.test/swamp.mp3" } },
      { title: "Hollow", line: "1:01 · Wavlake", href: "https://wavlake.com/track/Hollow" },
    ]);
  });

  it("looks for the artist by each word when nobody is spelled as asked", async () => {
    h.artists.mockImplementation(async (word: string) =>
      word === "marlow"
        ? [
            { id: "1", name: "Abel Marlow" },
            { id: "2", name: "Etta Marlow" },
          ]
        : [],
    );
    h.by.mockImplementation(async (id: string) =>
      id === "1" ? [song("Swamp", "Abel Marlow")] : [song("At Last", "Etta Marlow")],
    );
    const read = await find({ what: "listen", words: "able marlow" });
    expect(read.near).toEqual(["Abel Marlow"]);
    expect(read.things.map((t) => t.title)).toEqual(["Swamp"]);
  });

  it("is what people are playing and what is new, in turn, where nothing is named", async () => {
    h.trending.mockResolvedValue([song("Hit", "Rui")]);
    came(
      event(31337, [
        ["title", "New"],
        ["artist", "Ana"],
        ["media", "https://a.test/1.mp3"],
      ]),
      event(31337, [
        ["title", "Newer"],
        ["artist", "Bo"],
        ["media", "https://a.test/2.mp3"],
      ]),
    );
    expect((await find({ what: "listen" })).things.map((t) => t.title)).toEqual(["Hit", "New", "Newer"]);
  });

  it("is no test track, and still what Wavlake has when the relay doesn't answer", async () => {
    came(
      event(31337, [
        ["title", "QA storage"],
        ["t", "fanfares-qa"],
        ["media", "https://a.test/x.mp3"],
      ]),
    );
    expect((await find({ what: "listen", words: "storage" })).things).toEqual([]);
    h.search.mockRejectedValue(new Error("down"));
    h.songs.mockResolvedValue([song("Hollow", "Abel Marlow")]);
    expect((await find({ what: "listen", words: "hollow" })).things).toHaveLength(1);
  });
});

describe("something to watch", () => {
  const stream = (title: string, over: string[][], ago = 60) =>
    event(30311, [["title", title], ["streaming", "https://s.test/live.m3u8"], ...over], { created_at: now() - ago });

  it("is what is on air now and can be played, the most watched first", async () => {
    came(
      stream("Quiet", [
        ["status", "live"],
        ["current_participants", "2"],
      ]),
      stream("Over", [["status", "ended"]]),
      event(30311, [
        ["title", "No video"],
        ["status", "live"],
      ]),
      stream("Busy", [
        ["status", "live"],
        ["current_participants", "1204"],
        ["image", "https://i.test/p.jpg"],
      ]),
    );
    const { things } = await find({ what: "watch" });
    expect(things.map((t) => [t.title, t.line])).toEqual([
      ["Busy", "1,204 watching"],
      ["Quiet", "2 watching"],
    ]);
    expect(things[0]).toMatchObject({
      picture: "https://i.test/p.jpg",
      act: { do: "watch", src: "https://s.test/live.m3u8" },
    });
  });
});

describe("who a stream is by", () => {
  it("is its host, not the service that announced it: by their name", async () => {
    const [service, host] = ["c".repeat(64), "d".repeat(64)];
    h.names.mockResolvedValue(new Map([[host, { name: "Rui" }]]));
    came([
      event(
        30311,
        [
          ["title", "Late show"],
          ["status", "live"],
          ["streaming", "https://s.test/a.m3u8"],
          ["p", host, "", "Host"],
        ],
        {
          pubkey: service,
        },
      ),
      { author: "zap.stream" },
    ]);
    expect((await find({ what: "watch" })).things.map((t) => t.by)).toEqual(["Rui"]);
  });
});

describe("something to read", () => {
  const article = (title: string, tags: string[][] = [], over: Partial<NostrEvent> = {}) =>
    event(30023, [["title", title], ...tags], { content: "word ".repeat(900), ...over });

  it("is an article by its title, when it was written and how long it is", async () => {
    came(article("Night trams", [["published_at", String(new Date(2026, 0, 5, 23).getTime() / 1000)]]));
    const [thing] = (await find({})).things;
    expect(thing).toMatchObject({
      title: "Night trams",
      by: "Ana",
      line: "Jan 5, 2026 · 4 min read",
      act: { do: "read" },
    });
    expect(thing.href).toMatch(/^\/e\/naddr1/);
  });

  it("is new by when it was written, not by when it was last edited", async () => {
    came(article("Edited", [["published_at", String(now() - 90 * DAY)]]), article("New"));
    expect((await find({ fresh: true })).things.map((t) => t.title)).toEqual(["New"]);
    expect(h.search.mock.calls[0][0]).toMatchObject({
      tab: "articles",
      hours: 168,
      query: "sort:recent filter:rank:gte:10",
    });
  });

  it("is by people they trust, where nobody was asked for; and by whoever was asked for", async () => {
    came(article("Trams"));
    await find({});
    expect(h.search.mock.calls[0][0].query).toBe("sort:recent filter:rank:gte:10");
    await find({ words: "trams" });
    expect(h.search.mock.calls[1][0].query).toBe("trams");
  });

  it("sets automated accounts apart, and shows no cover its author warned of", async () => {
    came(
      [article("Wire"), { author: "Daily News Bot" }],
      article("Careful", [
        ["content-warning", "graphic"],
        ["image", "https://i.test/x.jpg"],
      ]),
    );
    const read = await find({ fresh: true });
    expect(read.feeds.map((t) => t.title)).toEqual(["Wire"]);
    expect(read.things[0].picture).toBeUndefined();
  });
});

describe("something to buy", () => {
  const listing = (title: string, tags: string[][] = []) =>
    event(30402, [["title", title], ["price", "12", "EUR"], ["image", "https://i.test/h.jpg"], ...tags]);

  it("is what is for sale, with its price and the seller's own page of it", async () => {
    came(
      listing("Wildflower honey", [
        ["r", "https://bees.test/honey"],
        ["location", "Crete"],
      ]),
      listing("Sold honey", [["status", "sold"]]),
    );
    const { things } = await find({ what: "shop", words: "honey" });
    expect(things).toHaveLength(1);
    expect(things[0]).toMatchObject({ line: "€12 · Crete", act: { do: "buy", to: "https://bees.test/honey" } });
  });

  it("is each product once, however often its seller listed it", async () => {
    came(listing("Honey"), listing("Honey"));
    expect((await find({ what: "shop", words: "honey" })).things).toHaveLength(1);
  });
});

describe("an app to get", () => {
  it("is one with a name, and where to get it", async () => {
    came(
      event(32267, [
        ["name", "Amber"],
        ["summary", "Signs for you"],
        ["icon", "https://i.test/a.png"],
      ]),
      event(32267, []),
    );
    const { things } = await find({ what: "apps" });
    expect(things).toHaveLength(1);
    expect(things[0]).toMatchObject({ title: "Amber", line: "Signs for you", picture: "https://i.test/a.png" });
    expect(things[0].act).toMatchObject({
      do: "get",
      to: expect.stringMatching(/^https:\/\/zapstore\.dev\/apps\/naddr1/),
    });
  });
});

it("links to the Search page with all of it", async () => {
  expect((await find({ what: "shop", words: "honey" })).href).toMatch(/honey.*shop|shop.*honey/);
});

it("fails where the relay doesn't answer and there is nowhere else to look", async () => {
  h.search.mockRejectedValue(new Error("the search relay didn't answer"));
  await expect(find({ what: "shop", words: "honey" })).rejects.toThrow("didn't answer");
});
