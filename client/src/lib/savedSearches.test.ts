import type { NostrEvent } from "nostr-tools";
import { describe, expect, it } from "vitest";
import { askOf, freshOf, keptOf, listIn, sameSearch, titleOf, withSearch, type SavedSearch } from "./savedSearches";

const kept = (query: string, tab: SavedSearch["tab"] = "all", at = 1): SavedSearch => ({ query, tab, at });
const post = (id: string, created_at: number, pubkey = "b"): NostrEvent => ({
  id,
  pubkey,
  created_at,
  kind: 1,
  tags: [],
  content: "",
  sig: "",
});

describe("a search worth keeping", () => {
  it("is its words, filters and tab, without the order it was read in: a card is always the newest", () => {
    expect(keptOf("  honey   sort:rank #bees since:2026-01-01 ", "shop")).toEqual({
      query: "honey #bees since:2026-01-01",
      tab: "shop",
    });
  });
  it("is everything where it was run on Top, which has no newest of its own", () => {
    expect(keptOf("honey", "top")).toEqual({ query: "honey", tab: "all" });
  });
  it("is the one a card opens in Search, where it reads at a floor of its own", () => {
    expect(keptOf(askOf(kept("honey", "shop")), "shop")).toEqual({ query: "honey", tab: "shop" });
    expect(keptOf("honey filter:rank:gte:50", "shop")).toEqual({ query: "honey filter:rank:gte:50", tab: "shop" });
  });
  it("can be a tab alone, but not nothing at all, nor people, who aren't new", () => {
    expect(keptOf("", "articles")).toEqual({ query: "", tab: "articles" });
    expect(keptOf("sort:recent", "all")).toBeNull();
    expect(keptOf("filter:rank:gte:50", "all")).toBeNull();
    expect(keptOf("ana", "people")).toBeNull();
  });
  it("is the same one however its words are cased", () => {
    expect(sameSearch(kept("Honey"), kept("honey"))).toBe(true);
    expect(sameSearch(kept("honey"), kept("honey", "shop"))).toBe(false);
  });
});

describe("the list", () => {
  it("has the last saved first, each once, and says when it is full", () => {
    const two = withSearch([kept("honey")], kept("trams", "all", 2))!;
    expect(two.map((s) => s.query)).toEqual(["trams", "honey"]);
    expect(withSearch(two, kept("HONEY", "all", 3))).toEqual(two);
    const twelve = Array.from({ length: 12 }, (_, i) => kept(`word${i}`));
    expect(withSearch(twelve, kept("one more"))).toBeNull();
  });
  it("is read back as it was written, leaves out what isn't a search, and is null where it isn't a list", () => {
    expect(listIn(JSON.stringify({ searches: [kept("honey"), { query: 4 }, kept("x", "nonsense" as "all")] }))).toEqual(
      [kept("honey")],
    );
    expect(listIn("[]")).toBeNull();
    expect(listIn("not json")).toBeNull();
  });
});

describe("a card", () => {
  it("asks for the newest, from people with some trust unless the search chose for itself", () => {
    expect(askOf(kept("honey", "shop"))).toBe("honey sort:recent filter:rank:gte:10");
    expect(askOf(kept(""))).toBe("sort:recent filter:rank:gte:10");
    expect(askOf(kept("honey filter:rank:gte:50"))).toBe("honey filter:rank:gte:50 sort:recent");
  });
  it("goes by its words, or by its tab where it has none", () => {
    expect(titleOf(kept("honey filter:rank:gte:50 since:2026-01-01"))).toEqual({ words: "honey", tab: null });
    expect(titleOf(kept("honey", "shop"))).toEqual({ words: "honey", tab: "Shop" });
    expect(titleOf(kept("", "articles"))).toEqual({ words: "New in Articles", tab: null });
  });
  it("counts what was posted since the last look, but not the person's own or what is dated ahead", () => {
    const all = [post("1", 500), post("2", 90), post("3", 80, "me"), post("4", 40)];
    expect(freshOf(all, { since: 50, now: 100, me: "me" })).toEqual(new Set(["2"]));
  });
});
