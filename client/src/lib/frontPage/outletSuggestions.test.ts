import { describe, expect, it } from "vitest";
import { outletFor, outletsFromItems, suggestOutlets, type ListedOutlet } from "./outletSuggestions";

const AUTHOR = "aa".repeat(32);
const item = (tags: string[][], pubkey = AUTHOR) => ({ pubkey, tags });

describe("the News Outlets list's items, as outlets to offer", () => {
  it("are the ones the list's author filed that have a name and a site, each with its site as a bare host", () => {
    const items = [
      item([
        ["name", "The Guardian"],
        ["website", "https://www.theguardian.com/international"],
        ["type", "Newspaper"],
        ["country", "United Kingdom"],
        ["known-as", "Guardian, Manchester Guardian"],
      ]),
      item([
        ["name", "NPR"],
        ["website", "https://www.npr.org/"],
      ]),
      // Anyone can file an item under a list: only the author's are offered.
      item(
        [
          ["name", "Not Theirs"],
          ["website", "https://example.com"],
        ],
        "bb".repeat(32),
      ),
      item([["name", "No Site"]]),
      item([["website", "https://nameless.example"]]),
      item([
        ["name", "Bad Site"],
        ["website", "not a site"],
      ]),
    ];
    expect(outletsFromItems(items, AUTHOR)).toEqual([
      {
        name: "The Guardian",
        site: "theguardian.com",
        type: "Newspaper",
        country: "United Kingdom",
        knownAs: "Guardian, Manchester Guardian",
      },
      { name: "NPR", site: "npr.org" },
    ]);
  });
});

const OUTLETS: ListedOutlet[] = [
  { name: "The Guardian", site: "theguardian.com", type: "Newspaper", country: "United Kingdom" },
  {
    name: "The New York Times",
    site: "nytimes.com",
    type: "Newspaper",
    country: "United States",
    knownAs: "NYT, Times",
  },
  { name: "Der Spiegel", site: "spiegel.de", type: "Magazine", country: "Germany" },
  { name: "Guardian Australia", site: "guardian.example", country: "Australia" },
  { name: "Le Monde", site: "lemonde.fr" },
];
const names = (text: string, most?: number) => suggestOutlets(OUTLETS, text, most).map((s) => s.name);

describe("suggestOutlets (what the Outlets field offers as a reader types)", () => {
  it("finds an outlet by the start of any word of its name, whatever the case", () => {
    expect(names("spie")).toEqual(["Der Spiegel"]);
    expect(names("NEW YO")).toEqual(["The New York Times"]);
  });

  it("needs two letters before it offers anything", () => {
    expect(names("s")).toEqual([]);
    expect(names("  ")).toEqual([]);
  });

  it("finds an outlet by another name it goes by, or by its site", () => {
    expect(names("nyt")).toEqual(["The New York Times"]);
    expect(names("lemonde.fr")).toEqual(["Le Monde"]);
    expect(names("https://www.spiegel.de/politik")).toEqual(["Der Spiegel"]);
  });

  it("puts names that start with what was typed first, and offers six at most", () => {
    expect(names("guardian")).toEqual(["Guardian Australia", "The Guardian"]);
    const many = Array.from({ length: 9 }, (_, n) => ({ name: `Daily ${n}`, site: `daily${n}.example` }));
    expect(suggestOutlets(many, "daily")).toHaveLength(6);
    expect(suggestOutlets(many, "daily", 3)).toHaveLength(3);
  });

  it("says what each is with a line: its kind, its country and its site", () => {
    expect(suggestOutlets(OUTLETS, "spiegel")).toEqual([
      { name: "Der Spiegel", line: "Magazine · Germany · spiegel.de" },
    ]);
    expect(suggestOutlets(OUTLETS, "le monde")).toEqual([{ name: "Le Monde", line: "lemonde.fr" }]);
  });
});

describe("outletFor (what a pick, or what a reader typed, is saved as)", () => {
  it("is the listed outlet of that name, whatever the case, as its site and its name", () => {
    expect(outletFor("the guardian", OUTLETS)).toEqual({ site: "theguardian.com", name: "The Guardian" });
  });

  it("is a typed site address: under the list's name for it where the list has it, else under the site itself", () => {
    expect(outletFor("https://www.lemonde.fr/international/", OUTLETS)).toEqual({
      site: "lemonde.fr",
      name: "Le Monde",
    });
    expect(outletFor("Example-News.org", OUTLETS)).toEqual({ site: "example-news.org", name: "example-news.org" });
    // With no list to offer from, a site can still be followed.
    expect(outletFor("npr.org", [])).toEqual({ site: "npr.org", name: "npr.org" });
  });

  it("is nothing for words that are neither a listed name nor a site", () => {
    expect(outletFor("guardian", OUTLETS)).toBeNull();
    expect(outletFor("my favourite paper", OUTLETS)).toBeNull();
    expect(outletFor("", OUTLETS)).toBeNull();
  });
});
