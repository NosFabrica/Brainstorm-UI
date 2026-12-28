/**
 * Searching Brainstorm's relay from the Assistant's chat (lib/assistant/search/search): what a search
 * asks, what the model is told of it, and the charts and picks made of what it found, counted
 * here and never by the model.
 */
import { describe, expect, it, vi } from "vitest";
import type { NostrEvent } from "nostr-tools";
import { assistantTurn, type TurnDeps, type Model, type ModelReply, type ModelRequest } from "@/lib/assistant";
import {
  chartOf,
  chartPoints,
  featureOf,
  hrefOf,
  searchAskOf,
  searchHref,
  searchOutput,
  searchOutputShort,
  todayOf,
  type SearchBench,
  type SearchFound,
  type SearchRead,
} from "@/lib/assistant/search/search";
import { pageFor } from "@/lib/assistant/pages/catalog";

function scripted(...replies: ModelReply[]): Model & { asked: ModelRequest[] } {
  const asked: ModelRequest[] = [];
  const model = async (request: ModelRequest) => {
    asked.push(structuredClone(request));
    const reply = replies[asked.length - 1];
    if (!reply) throw new Error("The script ran out of replies.");
    return reply;
  };
  return Object.assign(model, { asked });
}
const says = (text: string): ModelReply => ({ text, toolCalls: [] });
const calls = (...made: [string, unknown][]): ModelReply => ({
  text: null,
  toolCalls: made.map(([name, input], i) => ({ id: `call-${i}`, name, input })),
});

const deps = (model: Model, over: Partial<TurnDeps<{ tags: string[][] }>> = {}): TurnDeps<{ tags: string[][] }> => ({
  model,
  lists: [],
  tail: () => "t1",
  pages: true,
  ...over,
});

const A = "a".repeat(64);
const B = "b".repeat(64);
const note = (n: number, pubkey: string, created_at: number, tags: string[][] = []): NostrEvent => ({
  id: String(n).padStart(64, "0"),
  pubkey,
  kind: 1,
  created_at,
  content: `post ${n} about coffee`,
  tags,
  sig: "",
});
const at = (iso: string) => Math.floor(new Date(iso).getTime() / 1000);
const found = (event: NostrEvent, author = event.pubkey === A ? "alice" : "bob"): SearchFound => ({
  event,
  author,
  rank: null,
});

const results = [
  found(note(1, A, at("2026-12-01T10:00:00"), [["t", "Coffee"]])),
  found(
    note(2, A, at("2026-12-01T15:00:00"), [
      ["t", "coffee"],
      ["t", "espresso"],
    ]),
  ),
  found(note(3, B, at("2026-12-03T09:00:00"), [["t", "espresso"]])),
];
const readOf = (over: Partial<SearchRead> = {}): SearchRead => ({
  id: "search-x",
  ask: { query: "coffee sort:recent", tab: "notes", limit: 30 },
  found: results,
  more: false,
  href: searchHref("coffee sort:recent", "notes"),
  ...over,
});

describe("what a search asks", () => {
  it("reads the ask: newest first as a token, a tab, a limit kept in bounds", () => {
    expect(searchAskOf({ query: "  bitcoin   mining ", sort: "recent", tab: "notes", limit: 500 })).toEqual({
      query: "bitcoin mining sort:recent",
      tab: "notes",
      limit: 100,
    });
    // A sort they wrote stands; no tab is All.
    expect(searchAskOf({ query: "gm sort:text", sort: "recent" })).toEqual({
      query: "gm sort:text",
      tab: "all",
      limit: 30,
    });
    expect(searchAskOf({ query: "", tab: "live" })).toEqual({ query: "", tab: "live", limit: 30 });
    expect(searchAskOf({ query: "" })).toHaveProperty("problem");
    expect(searchAskOf({ query: "x", tab: "spaceships" })).toHaveProperty("problem");
  });

  it("asks what's trending as the last hours' best through their trust, a page of them, notes unless a tab is given", () => {
    expect(searchAskOf({ query: "", sort: "trending" })).toEqual({
      query: "sort:rank",
      tab: "notes",
      limit: 500,
      trending: true,
      hours: 6,
    });
    // Hours they asked for, kept to a week.
    expect(searchAskOf({ query: "", sort: "trending", hours: 24 })).toMatchObject({ hours: 24 });
    expect(searchAskOf({ query: "", sort: "trending", hours: 9000 })).toMatchObject({ hours: 168 });
    // A subject narrows it; a since: they gave stands, by the day; a sort of their own gives way to the rank.
    expect(
      searchAskOf({ query: "bitcoin sort:recent since:2025-12-25", sort: "trending", tab: "articles", hours: 6 }),
    ).toEqual({
      query: "bitcoin since:2025-12-25 sort:rank",
      tab: "articles",
      limit: 500,
      trending: true,
    });
    // The Search page can't go by hours: it opens on the day they began.
    expect(hrefOf({ query: "sort:rank", tab: "notes", limit: 500, hours: 6 }, new Date(2026, 0, 1, 3).getTime())).toBe(
      "/?q=since%3A2025-12-31&t=notes&f=sort%3Arank",
    );
  });

  it("links to the Search page with the box's words in q and the panel's tokens in f", () => {
    expect(searchHref("coffee #espresso sort:recent", "notes")).toBe("/?q=coffee+%23espresso&t=notes&f=sort%3Arecent");
    expect(searchHref("sort:recent", "live")).toBe("/?t=live&f=sort%3Arecent");
    // open_page takes the search to a tab; without one, to Top as before.
    expect(pageFor("search", "coffee", "notes")).toEqual({ path: "/?q=coffee&t=notes", name: "Search" });
    expect(pageFor("search", "coffee")).toEqual({ path: "/?q=coffee", name: "Search" });
  });
});

describe("charts of a search, counted here", () => {
  it("counts over time in the finest unit, the empty days too", () => {
    expect(chartPoints(results, "time")).toEqual([
      { label: "Dec 1", value: 2 },
      { label: "Dec 2", value: 0 },
      { label: "Dec 3", value: 1 },
    ]);
    // Five hours are thirty-one ten-minute bars: the finest unit that fits.
    const tens = chartPoints(results.slice(0, 2), "time");
    expect(tens).toHaveLength(31);
    expect(tens[0]).toEqual({ label: "Dec 1, 10:00", value: 1 });
    expect(tens[1]).toEqual({ label: "Dec 1, 10:10", value: 0 });
    expect(tens.at(-1)).toEqual({ label: "Dec 1, 15:00", value: 1 });
    // Ten hours are too many of those: by the hour.
    const hours = chartPoints([results[0], found(note(4, A, at("2026-12-01T20:30:00")))], "time");
    expect(hours).toHaveLength(11);
    expect(hours.at(-1)).toEqual({ label: "Dec 1, 20:00", value: 1 });
  });

  it("counts by who, by hashtag once a result, and folds the rest into Others", () => {
    expect(chartPoints(results, "author")).toEqual([
      { label: "alice", value: 2 },
      { label: "bob", value: 1 },
    ]);
    expect(chartPoints(results, "hashtag")).toEqual([
      { label: "#coffee", value: 2 },
      { label: "#espresso", value: 2 },
    ]);
    expect(chartPoints(results, "author", 1)).toEqual([
      { label: "alice", value: 2 },
      { label: "bob", value: 1 },
    ]);
    const many = Array.from({ length: 6 }, (_, i) => found(note(i, String(i).repeat(64).slice(0, 64), 1), `p${i}`));
    expect(chartPoints(many, "author", 3).at(-1)).toEqual({ label: "Others", value: 3 });
    // Two people of one name are two bars.
    expect(chartPoints([found(note(1, A, 1), "sam"), found(note(2, B, 1), "sam")], "author")).toEqual([
      { label: "sam", value: 1 },
      { label: "sam (2)", value: 1 },
    ]);
    expect(chartPoints(results, "weekday")).toHaveLength(7);
    expect(chartPoints(results, "hour-of-day")).toHaveLength(24);
  });

  it("tells the model what each bar came to, and that a partial search is partial", () => {
    const { chart, output } = chartOf(readOf({ more: true }), { by: "author", title: "Who posts" });
    expect(chart).toMatchObject({
      title: "Who posts",
      of: 3,
      layout: "rows",
      href: "/?q=coffee&t=notes&f=sort%3Arecent",
    });
    expect(output).toMatchObject({ status: "charted", of: 3, points: chart!.points });
    expect(output).toHaveProperty("partial");
    expect(chartOf(readOf(), { by: "mood" }).chart).toBeNull();
    expect(chartOf(readOf({ found: [found(note(9, A, 1))] }), { by: "hashtag" }).output).toMatchObject({
      status: "empty",
    });
  });

  it("picks results by ref, in the order given, and says which refs aren't there", () => {
    const { feature, output } = featureOf(readOf(), { refs: ["r3", "r1", "r1", "r9"], title: "Best of" });
    expect(feature?.events.map((e) => e.id)).toEqual([results[2].event.id, results[0].event.id]);
    expect(output).toMatchObject({ status: "shown", count: 2, unknown: "No such results: r9." });
    expect(featureOf(readOf(), { refs: ["x"], title: "t" }).feature).toBeNull();
  });
});

describe("a turn that searches", () => {
  const bench = (more = false): SearchBench & { run: ReturnType<typeof vi.fn> } => ({
    run: vi.fn(async () => ({ found: results, more })),
  });

  it("searches, charts and picks in one reply, in order, and hands back what to show", async () => {
    const search = bench(true);
    const doing = vi.fn();
    const model = scripted(
      calls(
        ["search_relay", { query: "coffee", sort: "recent", tab: "notes" }],
        ["chart_search", { search: "search-t1", by: "time", title: "Coffee posts by day" }],
        ["feature_results", { search: "search-t1", refs: ["r2"], title: "Most tagged" }],
      ),
      says("Coffee talk peaked on Dec 1."),
    );
    const turn = await assistantTurn([], "chart coffee posts", deps(model, { search, doing }));
    expect(search.run).toHaveBeenCalledWith({ query: "coffee sort:recent", tab: "notes", limit: 30 });
    expect(doing).toHaveBeenCalledWith({ at: "search", query: "coffee sort:recent" });
    // What is done with a search is offered once there is one, and told of before.
    const offered = (at: number) => model.asked[at].tools.map((t) => t.name);
    expect(offered(0)).toContain("search_relay");
    expect(offered(0)).not.toContain("chart_search");
    expect(model.asked[0].system).toContain("call chart_search");
    expect(offered(1)).toEqual(expect.arrayContaining(["search_relay", "chart_search", "feature_results"]));
    expect(model.asked[0].system).toContain("search_relay");
    expect(turn.shown.map((s) => s.kind)).toEqual(["search", "chart", "feature"]);
    expect(turn.searches[0]).toMatchObject({ id: "search-t1", more: true, href: "/?q=coffee&t=notes&f=sort%3Arecent" });
    const told = model.asked[1].messages.filter((m) => m.role === "tool").map((m) => m.output);
    expect(told[0]).toMatchObject({ status: "found", id: "search-t1", count: 3, more: true });
    expect((told[0] as { results: { ref: string; author: string }[] }).results[0]).toMatchObject({
      ref: "r1",
      author: "alice",
    });
    expect(told[1]).toMatchObject({
      status: "charted",
      points: [
        { label: "Dec 1", value: 2 },
        { label: "Dec 2", value: 0 },
        { label: "Dec 3", value: 1 },
      ],
    });
    expect(told[2]).toMatchObject({ status: "shown", count: 1 });
    expect(turn.reply).toBe("Coffee talk peaked on Dec 1.");
  });

  it("orders a trending search by how much each was talked about, says so, and charts its hashtags by it", async () => {
    const [one, , three] = results.map((f) => f.event);
    const react = (target: NostrEvent, pubkey: string, i: number): NostrEvent => ({
      ...note(100 + i, pubkey, 1),
      kind: 7,
      content: "+",
      tags: [["e", target.id]],
    });
    const stranger = "9".repeat(64);
    const engagement = vi.fn(async () => ({
      events: [
        { ...note(200, A, 1), tags: [["e", three.id, "", "root"]] }, // a reply: 3
        react(three, A, 1), // 1
        react(one, B, 2), // 1
        react(one, stranger, 3), // not in their web of trust: not counted
      ],
      counts: (pubkey: string) => pubkey !== stranger,
    }));
    const search = { ...bench(), engagement };
    const model = scripted(
      calls(
        ["search_relay", { query: "", sort: "trending" }],
        ["chart_search", { search: "search-t1", by: "hashtag-engagement" }],
      ),
      says("#espresso is the talk."),
    );
    const turn = await assistantTurn([], "what's trending", deps(model, { search }));
    expect(engagement).toHaveBeenCalledWith(results.map((f) => f.event));
    expect(turn.searches[0]).toMatchObject({ talk: "counted" });
    const told = model.asked[1].messages.filter((m) => m.role === "tool").map((m) => m.output) as Record<
      string,
      unknown
    >[];
    expect(told[0].ranked).toMatch(
      /^Trending: the 3 posts the relay ranks highest through their trust in the last 6 hours,/,
    );
    // The most talked about first; the two not talked about keep the relay's order.
    expect((told[0].results as { author: string; talk: unknown }[]).map((r) => r.talk)).toEqual([
      { replies: 1, reposts: 0, reactions: 1, zaps: 0 },
      { replies: 0, reposts: 0, reactions: 1, zaps: 0 },
      { replies: 0, reposts: 0, reactions: 0, zaps: 0 },
    ]);
    // Post 3 (#espresso) weighs 4, post 1 (#coffee) 1, post 2 nothing.
    expect(told[1]).toMatchObject({
      status: "charted",
      points: [
        { label: "#espresso", value: 4 },
        { label: "#coffee", value: 1 },
      ],
    });
    expect(told[1].measures).toMatch(/Not a count of posts/);
    expect(turn.shown[1]).toMatchObject({ kind: "chart", chart: { measures: "talk" } });
  });

  it("tells the model only the most talked about of a trending search's many posts, and charts them all", () => {
    const many = Array.from({ length: 120 }, (_, i) => ({
      ...found(note(i + 1, A, 1, [["t", "nostr"]])),
      engagement: { replies: 0, reposts: 0, reactions: 1, zaps: 0, sats: 0 },
    }));
    const read = readOf({
      ask: { query: "sort:rank", tab: "notes", limit: 500, trending: true, hours: 6 },
      found: many,
      talk: "counted",
    });
    const out = searchOutput(read) as { count: number; told: string; results: { ref: string }[] };
    expect(out.count).toBe(120);
    expect(out.results.map((r) => r.ref)).toEqual(Array.from({ length: 30 }, (_, i) => `r${i + 1}`));
    expect(out.told).toMatch(/first 30 of the 120/);
    expect(chartOf(read, { by: "hashtag-engagement" }).chart).toMatchObject({
      of: 120,
      hours: 6,
      points: [{ label: "#nostr", value: 120 }],
    });
  });

  it("says a trending search couldn't be counted when the relays don't answer, and won't weigh its chart", async () => {
    const search = { ...bench(), engagement: vi.fn(async () => Promise.reject(new Error("timeout"))) };
    const model = scripted(
      calls(
        ["search_relay", { query: "", sort: "trending" }],
        ["chart_search", { search: "search-t1", by: "hashtag-engagement" }],
      ),
      says("Couldn't tell."),
    );
    const turn = await assistantTurn([], "what's trending", deps(model, { search }));
    const told = model.asked[1].messages.filter((m) => m.role === "tool").map((m) => m.output) as Record<
      string,
      unknown
    >[];
    expect(turn.searches[0]).toMatchObject({ talk: "unread", found: results });
    expect(told[0].ranked).toMatch(/not trending\. Say so\./);
    expect(told[1]).toMatchObject({ status: "error", message: expect.stringMatching(/chart by hashtag instead/) });
    // A search that wasn't trending can't be weighed either.
    expect(chartOf(readOf(), { by: "hashtag-engagement" }).output).toMatchObject({
      status: "error",
      message: expect.stringMatching(/sort trending first/),
    });
  });

  it("tells the model today's date, since it can't know it and since: is reckoned from it", async () => {
    vi.useFakeTimers({ now: new Date(2026, 11, 18, 23, 30), toFake: ["Date"] });
    try {
      const model = scripted(says("Nothing to search."));
      await assistantTurn([], "bitcoin this week", deps(model, { search: bench() }));
      expect(model.asked[0].system).toContain(todayOf(new Date()));
      expect(todayOf(new Date())).toContain("Today is 2026-12-18.");
    } finally {
      vi.useRealTimers();
    }
  });

  it("charts an earlier turn's search while it is in hand, and says so when it isn't", async () => {
    const search = bench();
    const first = await assistantTurn(
      [],
      "search coffee",
      deps(scripted(calls(["search_relay", { query: "coffee" }]), says("Found some.")), { search }),
    );
    const held = new Map(first.searches.map((s) => [s.id, s]));
    const later = scripted(calls(["chart_search", { search: "search-t1", by: "author" }]), says("Alice."));
    const turn = await assistantTurn(
      first.messages,
      "who posts most?",
      deps(later, { search: { ...search, recall: (id) => held.get(id) } }),
    );
    expect(turn.shown[0]).toMatchObject({ kind: "chart", chart: { by: "author" } });
    // The earlier search is sent cut down: its refs, without its words.
    const earlier = later.asked[0].messages.find((m) => m.role === "tool" && m.name === "search_relay");
    expect(earlier && "output" in earlier && earlier.output).toHaveProperty("earlier");

    const lost = scripted(calls(["chart_search", { search: "search-t1", by: "author" }]), says("Searching again."));
    const gone = await assistantTurn(first.messages, "who posts most?", deps(lost, { search }));
    expect(gone.shown).toEqual([]);
    expect(lost.asked[1].messages.at(-1)).toMatchObject({ role: "tool", output: { status: "error" } });
  });

  it("tells the model a search that failed or found nothing, and says it plainly when the model doesn't", async () => {
    const broken = scripted(calls(["search_relay", { query: "coffee" }]), says("It failed."));
    await assistantTurn(
      [],
      "search",
      deps(broken, {
        search: {
          run: async () => {
            throw new Error("relay down");
          },
        },
      }),
    );
    expect(broken.asked[1].messages.at(-1)).toMatchObject({ output: { status: "error" } });

    const empty = scripted(calls(["search_relay", { query: "zzzz" }]), says(""));
    const turn = await assistantTurn(
      [],
      "search zzzz",
      deps(empty, { search: { run: async () => ({ found: [], more: false }) } }),
    );
    expect(empty.asked[1].messages.at(-1)).toMatchObject({ output: { status: "none" } });
    expect(turn.reply).toBe("Nothing matched that search.");
  });

  it("cuts an earlier search down to refs, authors and how each starts", () => {
    const short = searchOutputShort({
      status: "found",
      results: [{ ref: "r1", kind: "Note", author: "alice", posted: "x", text: "y".repeat(200) }],
    }) as { earlier: string; results: { starts: string }[] };
    expect(short.earlier).toBeTruthy();
    expect(short.results[0].starts).toHaveLength(81);
    expect(searchOutputShort(short)).toBe(short);
  });
});
