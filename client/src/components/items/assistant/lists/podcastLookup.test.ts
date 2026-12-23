/**
 * What the assistant knows of Podcasts: a show is its feed, found in the podcast directory by what
 * it is called, by its page there, or by a page of it somewhere else.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PodcastShow } from "@/services/podcastDirectory";

const { searchShows, showById, aboutShow, fetchUnfurl } = vi.hoisted(() => ({
  searchShows: vi.fn<(words: string) => Promise<PodcastShow[] | null>>(),
  showById: vi.fn<(id: string) => Promise<PodcastShow[] | null>>(),
  aboutShow: vi.fn<(id: string) => Promise<string | null>>(),
  fetchUnfurl: vi.fn(),
}));
vi.mock("@/services/podcastDirectory", () => ({ searchShows, showById, aboutShow }));
vi.mock("@/services/unfurl", () => ({ fetchUnfurl }));
const { loadItemsAt, searchListItems } = vi.hoisted(() => ({ loadItemsAt: vi.fn(), searchListItems: vi.fn() }));
vi.mock("@/services/dictionary", () => ({ loadItemsAt, searchListItems }));

import { findShow, resolveShow, sameShow, showAddress, showChoice, showMarks } from "./podcastLookup";

const show = (over: Partial<PodcastShow> = {}): PodcastShow => ({
  id: "7",
  title: "Night Lines",
  author: "Abel Marlow",
  feed: "https://feeds.example/night",
  image: "https://art.example/600.jpg",
  category: "Documentary",
  ...over,
});
const fan = show({ id: "8", author: "A Fan", feed: "https://feeds.example/fan" });

beforeEach(() => {
  searchShows.mockReset().mockResolvedValue([show()]);
  showById.mockReset().mockResolvedValue([show()]);
  aboutShow.mockReset().mockResolvedValue("Trams, after dark.");
  fetchUnfurl.mockReset().mockResolvedValue(null);
});

describe("resolveShow", () => {
  it("drafts the show of that name as the directory has it, with what it is about", async () => {
    searchShows.mockResolvedValue([
      show({ id: "9", title: "Night Lines Extra", feed: "https://feeds.example/x" }),
      show(),
    ]);
    expect(await resolveShow({ title: "night lines", language: "en" })).toEqual({
      found: "one",
      values: {
        title: "Night Lines",
        "feed-url": "https://feeds.example/night",
        author: "Abel Marlow",
        description: "Trams, after dark.",
        image: "https://art.example/600.jpg",
        category: "Documentary",
        language: "en",
      },
    });
  });

  it("asks which when two people's shows share the name, unless whose it is was said", async () => {
    searchShows.mockResolvedValue([show(), fan]);
    const which = await resolveShow({ title: "Night Lines" });
    expect(which).toMatchObject({ found: "several", choices: [{ author: "Abel Marlow" }, { author: "A Fan" }] });
    expect(await resolveShow({ title: "Night Lines", author: "a fan" })).toMatchObject({
      values: { "feed-url": "https://feeds.example/fan" },
    });
    expect(searchShows).toHaveBeenLastCalledWith("Night Lines a fan");
  });

  it("knows the show picked from the choices by its feed, without asking again", async () => {
    searchShows.mockResolvedValue([show(), fan]);
    await resolveShow({ title: "Night Lines" });
    searchShows.mockClear();
    expect(await resolveShow({ "feed-url": "https://feeds.example/fan" })).toMatchObject({
      found: "one",
      values: { author: "A Fan" },
    });
    expect(searchShows).not.toHaveBeenCalled();
  });

  it("takes one show listed twice for one", async () => {
    searchShows.mockResolvedValue([show(), show({ id: "10", feed: "https://old.example/night" })]);
    expect(await resolveShow({ title: "Night Lines" })).toMatchObject({
      values: { "feed-url": "https://feeds.example/night" },
    });
  });

  it("offers the nearest few when nothing has that name, in any alphabet", async () => {
    searchShows.mockResolvedValue(
      Array.from({ length: 9 }, (_, i) => show({ id: `${i}`, title: `夜${i}`, feed: `https://f.example/${i}` })),
    );
    const found = await resolveShow({ title: "夜の路面電車" });
    expect(found.found === "several" && found.choices.length).toBe(5);
  });

  it("reads which show from a link to its page in the directory", async () => {
    await resolveShow({ title: "https://podcasts.apple.com/pt/podcast/night-lines/id7?i=1000" });
    expect(showById).toHaveBeenCalledWith("7");
    expect(searchShows).not.toHaveBeenCalled();
  });

  it("finds a show by its page somewhere else, by what that page calls it", async () => {
    fetchUnfurl.mockResolvedValue({ title: "Night Lines | Player", siteName: "Player" });
    expect(await resolveShow({ "feed-url": "https://player.example/show/abc" })).toMatchObject({
      values: { "feed-url": "https://feeds.example/night" },
    });
    expect(searchShows).toHaveBeenCalledWith("Night Lines");
  });

  it("takes a feed the directory doesn't have as it was given, and says so", async () => {
    searchShows.mockResolvedValue([]);
    expect(await resolveShow({ title: "My Own Show", "feed-url": "https://feeds.example/mine" })).toMatchObject({
      found: "one",
      values: { title: "My Own Show", "feed-url": "https://feeds.example/mine" },
      note: expect.stringMatching(/directory/),
    });
    expect(await resolveShow({ "feed-url": "https://feeds.example/mine" })).toMatchObject({
      found: "none",
      why: expect.stringMatching(/name/),
    });
  });

  it("takes the directory's feed over one it doesn't know, for a show it does: a feed may have been made up", async () => {
    expect(await resolveShow({ title: "Night Lines", "feed-url": "https://feeds.example/guessed" })).toMatchObject({
      found: "one",
      values: { "feed-url": "https://feeds.example/night" },
      note: expect.stringMatching(/isn't the one the directory has/),
    });
  });

  it("drafts nothing for a show that isn't found, and says a failed ask is not that", async () => {
    searchShows.mockResolvedValue([]);
    expect(await resolveShow({ title: "No Such Show" })).toMatchObject({ why: expect.stringMatching(/No Such Show/) });
    searchShows.mockResolvedValue(null);
    expect(await resolveShow({ title: "Night Lines" })).toMatchObject({ why: expect.stringMatching(/reached/) });
    expect(await resolveShow({})).toMatchObject({ found: "none" });
    showById.mockResolvedValue(null);
    expect(await resolveShow({ title: "https://podcasts.apple.com/podcast/id7" })).toMatchObject({
      why: expect.stringMatching(/reached/),
    });
    showById.mockResolvedValue([]);
    expect(await resolveShow({ title: "https://podcasts.apple.com/podcast/id7" })).toMatchObject({
      why: expect.stringMatching(/no public feed/),
    });
  });
});

describe("a show on the list", () => {
  const item = (id: string, tags: Record<string, string>) => ({ id, tags: Object.entries(tags) });
  const values = { title: "Night Lines", author: "Abel Marlow", "feed-url": "https://feeds.example/night" };

  it("is the same show by its feed, or by its name and whose it is where the feed has moved", () => {
    expect(sameShow(values, item("a", { "feed-url": "http://feeds.example/night/" }))).toBe(true);
    expect(sameShow(values, item("a", { "feed-url": "x", title: "Night lines", author: "Abel Marlow" }))).toBe(true);
    expect(sameShow(values, item("a", { "feed-url": "x", title: "Night Lines", author: "A Fan" }))).toBe(false);
    expect(sameShow(values, item("a", { "feed-url": "x", title: "Night Lines" }))).toBe(false);
  });

  it("sits at its feed, where the list's own items sit, and is asked for there and by name", async () => {
    expect(showAddress(values)).toBe("https://feeds.example/night");
    expect(showAddress({ title: "Night Lines" })).toBeNull();
    loadItemsAt.mockResolvedValue([item("a", {})]);
    searchListItems.mockResolvedValue([item("a", {}), item("b", {})]);
    expect((await findShow(["h"], values)).map((one) => one.id)).toEqual(["a", "b"]);
    expect(loadItemsAt.mock.calls[0][1]).toContain("https://feeds.example/night");
  });

  it("carries its feed as a thing on the web, as the list's own items do", () => {
    expect(showMarks(values)).toEqual([
      ["i", "https://feeds.example/night"],
      ["k", "web"],
    ]);
  });

  it("is told from its namesakes by whose it is", () => {
    expect(showChoice(values)).toBe("Night Lines · Abel Marlow");
  });
});
