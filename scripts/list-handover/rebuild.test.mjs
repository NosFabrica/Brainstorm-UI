import { describe, expect, it } from "vitest";
import { nip19 } from "nostr-tools";
import { accountsFrom, differences, live, rebuild } from "./rebuild.mjs";

const OLD = "a".repeat(64);
const SPORT = "1".repeat(64);
const LEAGUE = "2".repeat(64);
const NEWS = "3".repeat(64);
const FEED = "4".repeat(64);
const STRANGER = "9".repeat(64);
const LISTS = ["teams", "leagues", "outlets", "feeds"];
const ACCOUNTS = { teams: SPORT, leagues: LEAGUE, outlets: NEWS, feeds: FEED };

let seq = 0;
const ev = (o) => ({
  id: (++seq).toString(16).padStart(64, "0"),
  pubkey: OLD,
  created_at: 100,
  content: "",
  sig: "0".repeat(128),
  tags: [],
  ...o,
});
const header = (d, o = {}) =>
  ev({
    kind: 39998,
    tags: [
      ["d", d],
      ["names", d, d],
      ["b", `39998:${OLD}:${d}`, "pointer"],
      ["client", "Brainstorm"],
    ],
    ...o,
  });
const item = (list, d, tags = [], o = {}) =>
  ev({ kind: 39999, tags: [["d", d], ["z", `39998:${OLD}:${list}`], ["name", d], ...tags], ...o });
const FEED_URL = "https://example.com/rss:latest";
const published = () => [
  ...LISTS.map((d) => header(d)),
  item("teams", "benfica", [["league", `39999:${OLD}:liga`]]),
  item("leagues", "liga"),
  item("outlets", "example-com"),
  item("feeds", FEED_URL, [
    ["outlet", `39999:${OLD}:example-com`],
    ["i", FEED_URL],
  ]),
];
const from = (events, accounts = ACCOUNTS) => rebuild(events, { from: OLD, accounts });
const tag = (event, name) => event.tags.find((t) => t[0] === name)?.[1];

describe("the lists, rebuilt for the accounts that take them over", () => {
  it("files each list, and each of its items, under that list's own account", () => {
    const out = from(published());
    expect(Object.keys(out)).toEqual(LISTS);
    expect(out.teams.header.pubkey).toBe(SPORT);
    expect(tag(out.teams.header, "b")).toBe(`39998:${SPORT}:teams`);
    expect(out.teams.items[0].pubkey).toBe(SPORT);
    expect(tag(out.teams.items[0], "z")).toBe(`39998:${SPORT}:teams`);
    expect(tag(out.teams.items[0], "d")).toBe("benfica");
  });

  it("a link to an item on another list goes to the account that list moved to", () => {
    const out = from(published());
    expect(tag(out.teams.items[0], "league")).toBe(`39999:${LEAGUE}:liga`);
    expect(tag(out.feeds.items[0], "outlet")).toBe(`39999:${NEWS}:example-com`);
  });

  it("everything else stays as it was published, in its order", () => {
    const out = from(published());
    expect(out.teams.header.tags).toEqual([
      ["d", "teams"],
      ["names", "teams", "teams"],
      ["b", `39998:${SPORT}:teams`, "pointer"],
    ]);
    expect(out.feeds.items[0].tags).toEqual([
      ["d", FEED_URL],
      ["z", `39998:${FEED}:feeds`],
      ["name", FEED_URL],
      ["outlet", `39999:${NEWS}:example-com`],
      ["i", FEED_URL],
    ]);
  });

  it("is unsigned, and dated by whoever signs it", () => {
    const out = from(published());
    for (const event of [out.teams.header, out.teams.items[0]])
      expect(Object.keys(event).sort()).toEqual(["content", "kind", "pubkey", "tags"]);
  });

  it("works with one account for several lists too", () => {
    const out = from(published(), { teams: SPORT, leagues: SPORT, outlets: NEWS, feeds: NEWS });
    expect(tag(out.teams.items[0], "league")).toBe(`39999:${SPORT}:liga`);
    expect(tag(out.feeds.items[0], "outlet")).toBe(`39999:${NEWS}:example-com`);
  });

  it("stops at a link to something of the old account's that isn't moving", () => {
    const lost = item("teams", "porto", [["league", `39999:${OLD}:withdrawn`]]);
    expect(() => from([...published(), lost])).toThrow(/porto.*withdrawn/);
  });

  it("stops when a list or its header isn't there, rather than handing over part of it", () => {
    expect(() => from(published().filter((e) => !(e.kind === 39998 && tag(e, "d") === "feeds")))).toThrow(/feeds/);
    expect(() => from(published().filter((e) => !(e.kind === 39999 && tag(e, "d") === "liga")))).toThrow(/leagues/);
  });

  it("leaves out what other people filed under the lists", () => {
    const out = from([...published(), item("teams", "imposter", [], { pubkey: STRANGER })]);
    expect(out.teams.items.map((e) => tag(e, "d"))).toEqual(["benfica"]);
  });
});

describe("what is live on the relays", () => {
  it("is the newest of each address, less what its author withdrew", () => {
    const first = item("teams", "benfica", [["sport", "Futsal"]]);
    const second = item("teams", "benfica", [["sport", "Football"]], { created_at: 200 });
    const gone = item("teams", "gone");
    const back = item("teams", "back", [], { created_at: 400 });
    const withdrawals = [
      ev({
        kind: 5,
        created_at: 300,
        tags: [
          ["a", `39999:${OLD}:gone`],
          ["a", `39999:${OLD}:back`],
        ],
      }),
      ev({
        kind: 5,
        created_at: 300,
        pubkey: STRANGER,
        tags: [
          ["a", `39999:${OLD}:benfica`],
          ["e", second.id],
        ],
      }),
    ];
    expect(live([first, second, gone, back, ...withdrawals])).toEqual([second, back]);
  });
});

describe("the accounts file", () => {
  const npub = nip19.npubEncode(SPORT);
  it("takes an npub for every list", () => {
    expect(accountsFrom({ teams: npub, leagues: nip19.npubEncode(LEAGUE) }, ["teams", "leagues"])).toEqual({
      teams: SPORT,
      leagues: LEAGUE,
    });
  });
  it("says which list has none, and which name isn't a list", () => {
    expect(() => accountsFrom({ teams: npub, leagues: "" }, ["teams", "leagues"])).toThrow(/leagues/);
    expect(() => accountsFrom({ teams: npub, taems: npub }, ["teams"])).toThrow(/taems/);
  });
  it("refuses a secret key, without repeating it", () => {
    const nsec = nip19.nsecEncode(new Uint8Array(32).fill(7));
    expect(() => accountsFrom({ teams: nsec }, ["teams"])).toThrow(/secret key/);
    try {
      accountsFrom({ teams: nsec }, ["teams"]);
    } catch (error) {
      expect(error.message).not.toContain(nsec);
    }
  });
  it("refuses hex, which reads the same for a public key and a secret one", () => {
    expect(() => accountsFrom({ teams: SPORT }, ["teams"])).toThrow(/npub/);
  });
  it("refuses the account the lists are leaving", () => {
    expect(() => accountsFrom({ teams: nip19.npubEncode(OLD) }, ["teams"], OLD)).toThrow(/teams/);
  });
});

describe("checking what was published against what was handed over", () => {
  const wanted = () => from(published()).teams;
  const signed = (e) => ({ ...e, id: "f".repeat(64), created_at: 500, sig: "0".repeat(128) });
  it("nothing to say when it is all there", () => {
    const { header, items } = wanted();
    expect(differences({ header, items }, [header, ...items].map(signed))).toEqual([]);
    // The signer's app may have put its own name on it.
    const stamped = signed({ ...header, tags: [...header.tags, ["client", "nak"]] });
    expect(differences({ header, items }, [stamped, ...items.map(signed)])).toEqual([]);
  });
  it("names what is missing, what differs, and what another account signed", () => {
    const { header, items } = wanted();
    expect(differences({ header, items }, [signed(header)])).toEqual(["missing: benfica"]);
    const other = signed({ ...items[0], tags: [...items[0].tags, ["sport", "Chess"]] });
    expect(differences({ header, items }, [signed(header), other])).toEqual(["differs: benfica"]);
    const wrongKey = signed({ ...items[0], pubkey: STRANGER });
    expect(differences({ header, items }, [signed(header), wrongKey])).toEqual(["missing: benfica"]);
    expect(differences({ header, items }, items.map(signed))).toEqual(["missing: the list itself"]);
  });
});
