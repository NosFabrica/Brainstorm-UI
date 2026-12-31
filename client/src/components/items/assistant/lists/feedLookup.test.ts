/** What the assistant knows of News Feeds: a feed is its address, and it is some outlet's on News Outlets. */
import { beforeEach, describe, expect, it, vi } from "vitest";

const { whatAnswers } = vi.hoisted(() => ({ whatAnswers: vi.fn() }));
vi.mock("@/services/unfurl", () => ({ whatAnswers }));
const { loadItemsAt, searchListItems } = vi.hoisted(() => ({ loadItemsAt: vi.fn(), searchListItems: vi.fn() }));
vi.mock("@/services/dictionary", () => ({ loadItemsAt, searchListItems }));

import { conceptOfView } from "@/config/dictionary";
import { parseCoordinate } from "@/lib/dlistFields";
import { feedAddress, feedMarks, findFeed, resolveFeed, sameFeed, takeOutlet } from "./feedLookup";

const OUTLETS = conceptOfView("outlet")!;
const CURATOR = parseCoordinate(OUTLETS)!.pubkey;
const FEED = "https://www.tram.example/world/rss";
const listed = (d: string, tags: Record<string, string>, pubkey = CURATOR) => ({
  id: `${d}-${pubkey[0]}`,
  pubkey,
  kind: 39999,
  tags: [["d", d], ...Object.entries(tags)],
});
const tram = listed("tram-example", {
  name: "The Tram",
  website: "https://www.tram.example",
  country: "Portugal",
  language: "pt",
  image: "https://logo.example/a.svg",
});

beforeEach(() => {
  vi.clearAllMocks();
  whatAnswers.mockResolvedValue("other");
  loadItemsAt.mockImplementation(async (_: string[], ds: string[]) => [tram].filter((i) => ds.includes(i.tags[0][1])));
  searchListItems.mockResolvedValue([]);
});

describe("resolveFeed", () => {
  it("drafts the feed at that address as its outlet's, with what the outlet's own item says", async () => {
    expect(await resolveFeed({ "feed-url": FEED, section: "World", outlet: "the tram" })).toEqual({
      found: "one",
      values: {
        title: "The Tram: World",
        "feed-url": FEED,
        outlet: `39999:${CURATOR}:tram-example`,
        "site-name": "The Tram",
        section: "World",
        country: "Portugal",
        language: "pt",
        website: "https://www.tram.example",
        image: "https://logo.example/a.svg",
      },
      note: expect.stringMatching(/couldn't be opened/),
    });
    expect(loadItemsAt.mock.calls[0]).toEqual([[OUTLETS], ["tram-example"]]);
  });

  it("knows an outlet by a feed kept on a part of its site, and by its name where that is elsewhere", async () => {
    expect(await resolveFeed({ "feed-url": "https://feeds.tram.example/1001" })).toMatchObject({
      values: { title: "The Tram", "site-name": "The Tram" },
    });
    searchListItems.mockResolvedValue([listed("other", { name: "The Tram Museum" }), tram]);
    expect(await resolveFeed({ "feed-url": "https://cdn.example/tram.xml", "site-name": "the tram" })).toMatchObject({
      values: { "site-name": "The Tram" },
    });
    expect(searchListItems).toHaveBeenLastCalledWith([OUTLETS], ["the", "tram"]);
  });

  it("keeps the title and the language it was given, its outlet's name put first where the title lacks it", async () => {
    const said = { "feed-url": FEED, title: "World news", language: "en" };
    expect(await resolveFeed(said)).toMatchObject({ values: { title: "The Tram: World news", language: "en" } });
    expect(await resolveFeed({ ...said, title: "World | The Tram" })).toMatchObject({
      values: { title: "World | The Tram" },
    });
  });

  it("takes the outlet as the list's own author filed it over another's", async () => {
    loadItemsAt.mockResolvedValue([listed("tram-example", { name: "Trams!" }, "9".repeat(64)), tram]);
    expect(await resolveFeed({ "feed-url": FEED })).toMatchObject({ values: { "site-name": "The Tram" } });
  });

  it("drafts the feed of an outlet that isn't listed under the name it was given, and says so", async () => {
    loadItemsAt.mockResolvedValue([]);
    const found = await resolveFeed({ "feed-url": FEED, outlet: "Night Post", section: "World" });
    expect(found).toMatchObject({
      found: "one",
      values: { title: "Night Post: World", "site-name": "Night Post" },
      note: expect.stringMatching(/Night Post isn't on News Outlets/),
    });
    expect(found.found === "one" && found.values).not.toHaveProperty("outlet");
    expect(await resolveFeed({ "feed-url": FEED })).toMatchObject({
      found: "none",
      why: expect.stringMatching(/whose feed/i),
    });
  });

  it("asks for the feed's address when there is none, or when it is a web page's", async () => {
    expect(await resolveFeed({ title: "The Tram, world news" })).toMatchObject({
      found: "none",
      why: expect.stringMatching(/address/),
    });
    whatAnswers.mockResolvedValue("page");
    expect(await resolveFeed({ "feed-url": "https://www.tram.example/world" })).toMatchObject({
      found: "none",
      why: expect.stringMatching(/web page/),
    });
  });

  it("says when nothing answered at the address, and drafts it all the same", async () => {
    whatAnswers.mockResolvedValue(null);
    expect(await resolveFeed({ "feed-url": FEED })).toMatchObject({
      found: "one",
      note: expect.stringMatching(/Nothing answered/),
    });
  });

  it("reads the address wherever it was put", async () => {
    expect(await resolveFeed({ title: FEED })).toMatchObject({ values: { title: "The Tram", "feed-url": FEED } });
  });
});

describe("a feed on the list", () => {
  const values = { title: "The Tram", "feed-url": FEED };
  const item = (id: string, tags: Record<string, string>) => ({ id, tags: Object.entries(tags) });

  it("is the same feed by its address alone: an outlet has several", () => {
    expect(sameFeed(values, item("a", { "feed-url": "http://tram.example/world/rss/" }))).toBe(true);
    expect(sameFeed(values, item("a", { title: "The Tram", "feed-url": "https://tram.example/sport/rss" }))).toBe(
      false,
    );
  });

  it("sits at its address, is asked for there, and says it is a thing on the web", async () => {
    expect(feedAddress(values)).toBe(FEED);
    expect(feedAddress({ title: "The Tram" })).toBeNull();
    expect(feedMarks(values)).toEqual([
      ["i", FEED],
      ["k", "web"],
    ]);
    loadItemsAt.mockResolvedValue([item("a", {})]);
    expect(await findFeed(["h"], values)).toHaveLength(1);
    expect(loadItemsAt.mock.calls[0][1]).toContain(FEED);
  });
});

describe("takeOutlet", () => {
  const drafted = {
    values: { title: "Night Post", "feed-url": "https://nightpost.example/feed", "site-name": "Night Post" },
    note: "Couldn't be opened. Night Post isn't on News Outlets yet: it can be added there too.",
  };
  const outlet = { name: "Night Post", website: "https://nightpost.example", country: "Norway", language: "no" };

  it("takes what the outlet's draft says, and leaves the link until that is published", () => {
    const beside = takeOutlet(drafted, [{ values: outlet, at: null }]);
    expect(beside.values).toEqual({
      ...drafted.values,
      country: "Norway",
      language: "no",
      website: "https://nightpost.example",
    });
    expect(beside.note).toMatch(/publish its draft first/);
    const at = "39999:abc:nightpost-example";
    const after = takeOutlet(drafted, [{ values: outlet, at }]);
    expect(after.values.outlet).toBe(at);
    expect(after.note).toBe("Couldn't be opened.");
  });

  it("keeps what was said of the feed, and a field cleared by hand stays empty", () => {
    const values = { ...drafted.values, language: "en", country: "" };
    expect(takeOutlet({ values }, [{ values: outlet, at: null }]).values).toMatchObject({
      language: "en",
      country: "",
    });
  });

  it("knows the outlet by its name before its site, and takes nothing from any other", () => {
    const paper = { name: "Night Post Weekend", website: "https://nightpost.example", country: "Sweden" };
    const named = { ...outlet, website: "https://np.example" };
    const those = [paper, named].map((values) => ({ values, at: null }));
    expect(takeOutlet(drafted, those).values.country).toBe("Norway");
    expect(takeOutlet(drafted, those.slice(0, 1)).values.country).toBe("Sweden");
    const other = { values: { name: "The Tram", website: "https://www.tram.example", country: "Portugal" }, at: null };
    expect(takeOutlet(drafted, [other])).toBe(drafted);
  });
});
