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
  inList: vi.fn(),
  list: vi.fn(),
  statuses: vi.fn(),
  rsvps: vi.fn(),
  once: vi.fn(),
}));
vi.mock("@/services/rsvp", () => ({ fetchMyRsvps: h.rsvps }));
vi.mock("@/lib/searchOnce", () => ({ searchOnce: h.once }));
vi.mock("@/services/assistant/search", () => ({ runAssistantSearch: h.search }));
vi.mock("@/services/nostr", async (original) => ({ ...(await original<object>()), fetchProfileMap: h.names }));
vi.mock("@/services/search", async (original) => ({ ...(await original<object>()), fetchGitStatuses: h.statuses }));
vi.mock("@/services/dictionary", () => ({ searchListItems: h.inList, loadConceptItems: h.list }));
vi.mock("@/lib/wavlake", async (original) => ({
  ...(await original<typeof import("@/lib/wavlake")>()),
  searchWavlakeTracks: h.songs,
  fetchWavlakeTrending: h.trending,
  wavlakeArtistsFor: h.artists,
  wavlakeArtistTracks: h.by,
}));

const kept = vi.hoisted(() => ({ open: vi.fn(), refs: vi.fn() }));
vi.mock("@/services/saves", () => ({ openSaves: kept.open }));
vi.mock("@/services/refBatch", () => ({ fetchRefBatched: kept.refs }));

import { findGoing, findSaved, findThings, type Listed } from "./find";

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
const came = (...rows: (NostrEvent | [NostrEvent, { author?: string; rank?: number }])[]) =>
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
const find = (over: Partial<FindAsk>, listed?: Listed | null) =>
  findThings(
    { what: "read", words: "", fresh: false, ...over },
    { pov: "nosfabrica", userPubkey: "f".repeat(64), listed: () => listed ?? null },
  );

beforeEach(() => {
  vi.clearAllMocks();
  came();
  h.names.mockResolvedValue(new Map());
  h.statuses.mockResolvedValue(new Map());
  for (const f of [h.songs, h.trending, h.artists, h.by, h.inList, h.list]) f.mockResolvedValue([]);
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

describe("somewhere to go", () => {
  const start = (days: number) => String(now() + days * DAY);
  const meetup = (title: string, days: number, over: string[][] = []) =>
    event(31923, [["title", title], ["start", start(days)], ...over]);

  it("is what is still to come and still on, the soonest first, with when and where", async () => {
    came(
      meetup("Later", 9),
      meetup("Over", -3),
      meetup("Cancelled: Picnic", 2),
      meetup("Soon", 1, [["location", "Fábrica Braço de Prata, 1 Rua da Fábrica, Lisbon, Portugal"]]),
      event(31924, [["title", "A calendar"]]),
    );
    const { things } = await find({ what: "events" });
    expect(things.map((t) => t.title)).toEqual(["Soon", "Later"]);
    expect(things[0].line).toMatch(/\d{4} · .+ · Fábrica Braço de Prata, Lisbon$/);
    expect(things[0].act).toEqual({ do: "go" });
  });

  it("is within the days asked for", async () => {
    came(meetup("This week", 3), meetup("Next month", 40));
    expect((await find({ what: "events", when: "week" })).things.map((t) => t.title)).toEqual(["This week"]);
  });

  it("says the time where it is held, in a town whose clocks differ from the reader's, and the reader's own online", async () => {
    // 05:00 the next day in Tokyo, 20:00 in Lisbon.
    const at = Date.parse(`${new Date().getFullYear() + 1}-06-01T19:00:00Z`) / 1000;
    const inTokyo = new Date(at * 1000).getHours() !== 4;
    const [zone, said] = inTokyo
      ? ["Asia/Tokyo", /4:00\sAM in Tokyo · Tram Hall/]
      : ["Europe/Lisbon", /8:00\sPM in Lisbon · Tram Hall/];
    const held = (title: string, ...more: string[][]) =>
      event(31923, [["title", title], ["start", String(at)], ["start_tzid", zone], ...more]);
    came(held("There", ["location", "Tram Hall"]), held("Online"));
    const { things } = await find({ what: "events" });
    const line = (title: string) => things.find((t) => t.title === title)!.line;
    expect(line("There")).toMatch(said);
    expect(line("Online")).not.toMatch(/ in /);
  });

  it("is found by its town, and says who holds one listed for them", async () => {
    came(
      event(39999, [
        ["title", "Tram Night"],
        ["start", start(4)],
        ["location", "Lisbon"],
        ["organizer", "Tram Friends"],
      ]),
      meetup("Porto night", 2, [["location", "Porto"]]),
    );
    const { things } = await find({ what: "events", words: "lisbon" });
    expect(things).toMatchObject([{ title: "Tram Night", by: "Tram Friends" }]);
  });
});

describe("something on a list", () => {
  const item = (name: string, about: string) =>
    event(39999, [
      ["name", name],
      ["about", about],
    ]);
  const listed: Listed = {
    headers: ["39998:x:places"],
    read: (e) => ({ title: e.tags.find((t) => t[0] === "name")![1], line: e.tags.find((t) => t[0] === "about")![1] }),
  };

  it("is looked for in the whole list, and opens its page", async () => {
    h.inList.mockResolvedValue([item("Tram Coffee", "Cafe · Lisbon"), item("Old Mill", "Bakery · Porto")]);
    const read = await find({ what: "places", words: "coffee lisbon" }, listed);
    expect(h.inList).toHaveBeenCalledWith(["39998:x:places"], ["coffee", "lisbon"]);
    expect(read.things).toMatchObject([{ title: "Tram Coffee", line: "Cafe · Lisbon", act: { do: "see" } }]);
    expect(read.href).toBe("/?q=coffee+lisbon&t=places");
    expect(h.search).not.toHaveBeenCalled();
  });

  it("is the closest name on the list where nothing is spelled as asked", async () => {
    h.list.mockResolvedValue([item("Hornblower", "C. S. Forester")]);
    const read = await find({ what: "books", words: "hornblowr" }, listed);
    expect(read.near).toEqual(["Hornblower"]);
    expect(read.things[0].act).toEqual({ do: "read" });
  });

  it("isn't said to be missing when the list couldn't be read", async () => {
    await expect(find({ what: "books", words: "dune" }, null)).rejects.toThrow();
  });
});

describe("something to cook", () => {
  it("is a recipe, not a food story nor one taken from a newspaper", async () => {
    const dish = (title: string, ...topics: string[]) =>
      event(30023, [["title", title], ...topics.map((t) => ["t", t])], { content: "Bake it." });
    came(
      dish("Sourdough", "zapcooking"),
      dish("Why we bake", "zapcooking", "zapreads"),
      dish("Paper bread", "nostrcooking", "nytcooking"),
    );
    const { things } = await find({ what: "recipes" });
    expect(things).toMatchObject([{ title: "Sourdough", act: { do: "read" } }]);
  });
});

describe("someone, and somewhere to talk", () => {
  it("is a person by who they say they are, whose page it opens", async () => {
    const who = event(0, [], {
      content: JSON.stringify({
        name: "ana",
        about: "Photographer\nin Lisbon",
        picture: "https://a.test/a.jpg",
        nip05: "_@ana.test",
      }),
    });
    came([who, { author: "Ana Costa" }]);
    const { things } = await find({ what: "people", words: "photographer" });
    expect(things).toMatchObject([
      {
        title: "Ana Costa",
        by: "ana.test",
        line: "Photographer in Lisbon",
        picture: "https://a.test/a.jpg",
        act: { do: "see" },
      },
    ]);
    expect(things[0].href).toMatch(/npub1|nprofile1/);
    // A person isn't replied to or reposted.
    expect(things[0].event).toBeUndefined();
  });

  it("is a community, a group or a public chat, and browsed, one that says what it is about", async () => {
    came(
      event(34550, [
        ["name", "Tram people"],
        ["description", "All about trams"],
      ]),
      event(40, [], { content: JSON.stringify({ name: "test" }) }),
      event(39000, [
        ["name", "Bakers"],
        ["about", "Bread, mostly"],
      ]),
    );
    const { things } = await find({ what: "communities" });
    expect(things).toMatchObject([
      { title: "Tram people", by: "Community", line: "All about trams", act: { do: "see" } },
      { title: "Bakers", by: "Group" },
    ]);
  });
});

describe("code to look at or work on", () => {
  const repo = (name: string, over: string[][] = []) =>
    event(30617, [["name", name], ["description", `${name}, in one line`], ...over]);
  const issue = (subject: string, over: string[][] = []) =>
    event(1621, [["subject", subject], ["a", "30617:x:night-bus"], ...over], { content: "It stops." });

  it("is one codebase once, by its most trusted maintainer, with what it is", async () => {
    const root = ["r", "abc", "euc"];
    came([repo("copy", [root]), { author: "Bo", rank: 1 }], [repo("night-bus", [root]), { author: "Ana", rank: 9 }]);
    const { things } = await find({ what: "repos" });
    expect(things).toMatchObject([
      { title: "night-bus", by: "Ana", line: "night-bus, in one line", act: { do: "see" } },
    ]);
  });

  it("is an issue with its state and its repo, those still open first", async () => {
    const [done, open] = [issue("Wrong stop at night"), issue("Night stops are missing")];
    came(done, open);
    h.statuses.mockResolvedValue(new Map([[done.id, { kind: 1632, at: 1 }]]));
    const { things } = await find({ what: "issues", words: "night" });
    expect(things).toMatchObject([
      { title: "Night stops are missing", line: "Open · night-bus" },
      { title: "Wrong stop at night", line: "Closed · night-bus" },
    ]);
    // Browsed, it is something to work on.
    expect((await find({ what: "issues" })).things.map((t) => t.title)).toEqual(["Night stops are missing"]);
  });

  it("sets what agents file apart from what people do", async () => {
    came([issue("Job 14"), { author: "build-bot" }], issue("The clock is wrong"));
    const { things, feeds } = await find({ what: "issues" });
    expect(things.map((t) => t.title)).toEqual(["The clock is wrong"]);
    expect(feeds.map((t) => t.title)).toEqual(["Job 14"]);
  });

  it("is a pull request or a patch, merged where it was", async () => {
    const pr = event(1618, [
      ["subject", "Add night stops"],
      ["a", "30617:x:night-bus"],
    ]);
    came(pr);
    h.statuses.mockResolvedValue(new Map([[pr.id, { kind: 1631, at: 1 }]]));
    const { things } = await find({ what: "prs", words: "stops" });
    expect(things).toMatchObject([{ title: "Add night stops", line: "Merged · night-bus" }]);
  });

  it("is a NIP, with the kinds it defines", async () => {
    came(
      event(
        30817,
        [
          ["title", "Night timetables"],
          ["k", "30999"],
          ["k", "30998"],
        ],
        { content: "# Night timetables" },
      ),
    );
    const { things } = await find({ what: "nips", words: "timetables" });
    expect(things).toMatchObject([
      { title: "Night timetables", line: expect.stringMatching(/\d{4} · Kinds 30999, 30998$/), act: { do: "see" } },
    ]);
  });
});

describe("something to give to", () => {
  it("is what is still raising, with its goal and its last day", async () => {
    const goal = (title: string, ends: number) =>
      event(
        33863,
        [
          ["title", title],
          ["goal", "250000"],
          ["deadline", String(now() + ends * DAY)],
        ],
        { content: "Tracks." },
      );
    came(goal("Over", -2), goal("Fix the depot roof", 20));
    const { things } = await find({ what: "fundraisers" });
    expect(things).toHaveLength(1);
    expect(things[0]).toMatchObject({ title: "Fix the depot roof", act: { do: "see" } });
    expect(things[0].line).toMatch(/^Goal 250,000 sats · Ends .+ \d{4}$/);
  });
});

describe("what people thought of something", () => {
  it("is what was reviewed, out of five, in the reviewer's words", async () => {
    came(
      event(31987, [], {
        tags: [
          ["d", "wss://relay.tram.test"],
          ["rating", "0.8"],
        ],
        content: "Fast,\nand always up.",
      }),
      event(34259, [
        ["m", "book"],
        ["rating", "1"],
      ]),
    );
    const { things } = await find({ what: "reviews" });
    // One with no words says nothing to choose by.
    expect(things).toMatchObject([{ title: "relay.tram.test", by: "Ana", line: "4 of 5 · Fast, and always up." }]);
  });

  it("leaves out one that doesn't say what it is of: a rating of some book, or a number on a map", async () => {
    came(
      event(34259, [["m", "book"]], { content: "Couldn't put it down." }),
      event(31987, [], { tags: [["d", "openstreetmap:node/1492173509"]], content: "Cheap, and lots of it." }),
      event(31987, [], { tags: [["d", "wss://relay.tram.test"]], content: "Fast." }),
    );
    const { things } = await find({ what: "reviews" });
    expect(things.map((t) => t.title)).toEqual(["relay.tram.test"]);
  });
});

describe("lists people made", () => {
  it("is each by its name once, with what it holds, and none that are empty or unnamed", async () => {
    const pack = (title: string, ...who: string[]) => event(39089, [["title", title], ...who.map((p) => ["p", p])]);
    came(
      pack("Tram drivers", "1".repeat(64)),
      [pack("Tram driver", "1".repeat(64), "2".repeat(64)), { author: "Bo", rank: 9 }],
      pack("Empty"),
      event(30003, [
        ["d", "x"],
        ["e", "3".repeat(64)],
      ]),
    );
    const { things } = await find({ what: "lists" });
    expect(things).toMatchObject([{ title: "Tram driver", by: "Bo", line: "2 people", act: { do: "see" } }]);
  });

  it("doesn't call a pack of emoji empty: it holds no people or links to count", async () => {
    came(
      event(30030, [
        ["title", "Trams"],
        ["emoji", "tram", "https://a.test/t.png"],
      ]),
    );
    const { things } = await find({ what: "lists" });
    expect(things).toMatchObject([{ title: "Trams" }]);
    expect(things[0].line).not.toBe("Empty");
  });
});

describe("the events they said they're going to", () => {
  const held = (d: string, days: number) => ({
    ...event(31923, [
      ["title", d],
      ["start", String(now() + days * DAY)],
    ]),
    tags: [
      ["d", d],
      ["title", d],
      ["start", String(now() + days * DAY)],
    ],
  });
  const at = (d: string) => `31923:${"a".repeat(64)}:${d}`;
  const answered = (byAddress: Record<string, string>, finished = true) =>
    h.rsvps.mockResolvedValue({ answered: finished, byAddress: new Map(Object.entries(byAddress)) });
  beforeEach(() => h.names.mockResolvedValue(new Map()));

  it("are those still to come they said yes or maybe to, the soonest first", async () => {
    answered({
      [at("fair")]: "tentative",
      [at("night")]: "accepted",
      [at("no")]: "declined",
      [at("over")]: "accepted",
    });
    h.once.mockResolvedValue({ answered: true, events: [held("fair", 9), held("night", 2), held("over", -4)] });
    const read = await findGoing("me");
    expect(read.things.map((t) => [t.title, t.said])).toEqual([
      ["night", "going"],
      ["fair", "maybe"],
    ]);
    expect(read).not.toHaveProperty("lost");
    expect(JSON.stringify(h.once.mock.calls[0][0])).not.toContain('"no"');
  });

  it("counts those whose event isn't found", async () => {
    answered({ [at("night")]: "accepted", [at("gone")]: "accepted" });
    h.once.mockResolvedValue({ answered: true, events: [held("night", 2)] });
    expect(await findGoing("me")).toMatchObject({ lost: 1 });
  });

  it("fails where the relay didn't say, rather than have there be none", async () => {
    answered({}, false);
    await expect(findGoing("me")).rejects.toThrow("didn't answer");
  });

  it("asks for no events where they answered none", async () => {
    h.once.mockClear();
    answered({});
    expect((await findGoing("me")).things).toEqual([]);
    expect(h.once).not.toHaveBeenCalled();
  });
});

describe("what they saved", () => {
  const held = new Map<string, NostrEvent>();
  const saved = (...events: NostrEvent[]) => {
    held.clear();
    const all = events.map((e) => {
      const target = e.kind < 30000 ? e.id : `${e.kind}:${e.pubkey}:${e.tags.find((t) => t[0] === "d")![1]}`;
      held.set(target, e);
      return { target, open: false };
    });
    kept.open.mockResolvedValue({ success: true, saved: all });
    kept.refs.mockImplementation(async (r: { id?: string; addr?: string }) => {
      const found = held.get(r.id ?? r.addr ?? "");
      return found ? [found] : [];
    });
    return all;
  };
  const past = String(now() - 9 * DAY);

  it("is found by its words, each as what it is, in the order it was saved", async () => {
    saved(
      event(1, [], { content: "Honey keeps for years.\nMore below." }),
      event(30402, [
        ["title", "Raw honey"],
        ["price", "12", "EUR"],
      ]),
      event(30023, [["title", "Trams"]]),
    );
    const read = await findSaved("me", { words: "honey" });
    expect(read.things.map((t) => [t.title, t.what, t.act.do])).toEqual([
      ["Honey keeps for years.", undefined, "see"],
      ["Raw honey", "shop", "buy"],
    ]);
    expect(read.href).toBe("/saved");
  });

  it("is still theirs once it is over, sold or gone from the shop", async () => {
    saved(
      event(31923, [
        ["title", "Last week's meetup"],
        ["start", past],
      ]),
    );
    expect((await findSaved("me", { words: "" })).things).toMatchObject([
      { title: "Last week's meetup", what: "events", act: { do: "see" } },
    ]);
  });

  it("is one kind of thing where that is asked, posts among them", async () => {
    saved(event(1, [], { content: "A post" }), event(30023, [["title", "An article"]]));
    expect((await findSaved("me", { words: "", what: "read" })).things.map((t) => t.title)).toEqual(["An article"]);
    expect((await findSaved("me", { words: "", what: "posts" })).things.map((t) => t.title)).toEqual(["A post"]);
  });

  it("reads a place as its list does, and can be saved from its card but not answered there", async () => {
    const place = event(39999, [
      ["z", "39998:cur:places"],
      ["name", "Tram Stop"],
    ]);
    saved(place);
    const listed = { headers: ["39998:cur:places"], read: () => ({ title: "Tram Stop", line: "Cafe · Lisbon" }) };
    const [thing] = (await findSaved("me", { words: "" }, (what) => (what === "places" ? listed : null))).things;
    expect(thing).toMatchObject({ title: "Tram Stop", what: "places", line: "Cafe · Lisbon", keep: place });
    expect(thing.event).toBeUndefined();
  });

  it("counts what isn't found, and fails where the list didn't open rather than say it is empty", async () => {
    saved(event(30023, [["title", "One"]]));
    kept.open.mockResolvedValue({ success: true, saved: [{ target: "9".repeat(64), open: false }] });
    expect(await findSaved("me", { words: "" })).toMatchObject({ things: [], lost: 1 });
    kept.open.mockResolvedValue({ success: false, why: "unread" });
    await expect(findSaved("me", { words: "" })).rejects.toThrow(/saved list/);
  });
});
