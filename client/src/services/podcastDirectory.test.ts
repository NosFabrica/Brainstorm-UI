import { beforeEach, describe, expect, it, vi } from "vitest";

const { fetchUnfurl } = vi.hoisted(() => ({ fetchUnfurl: vi.fn() }));
vi.mock("@/services/unfurl", () => ({ fetchUnfurl }));
import { aboutShow, showById, searchShows } from "./podcastDirectory";

const fetchMock = vi.fn();
vi.stubGlobal("fetch", fetchMock);
const answers = (results: unknown[]) =>
  fetchMock.mockResolvedValue(new Response(JSON.stringify({ resultCount: results.length, results }), { status: 200 }));
const row = (over = {}) => ({
  kind: "podcast",
  collectionId: 7,
  collectionName: "Night Lines",
  artistName: "Abel Marlow",
  feedUrl: "https://feeds.example/night",
  artworkUrl600: "https://art.example/600x600bb.jpg",
  primaryGenreName: "Documentary",
  ...over,
});
beforeEach(() => {
  fetchMock.mockReset();
  fetchUnfurl.mockReset();
});

describe("the podcast directory", () => {
  it("is asked through our own origin, in words, and gives each show with its feed", async () => {
    answers([row(), row({ collectionId: 8, feedUrl: undefined }), row({ collectionId: 9, feedUrl: "javascript:x" })]);
    expect(await searchShows("night lines & more")).toEqual([
      {
        id: "7",
        title: "Night Lines",
        author: "Abel Marlow",
        feed: "https://feeds.example/night",
        image: "https://art.example/600x600bb.jpg",
        category: "Documentary",
      },
    ]);
    expect(fetchMock.mock.calls[0][0]).toBe("/applepodcasts/search?term=night%20lines%20%26%20more");
  });

  it("is asked for the one show a page there is of", async () => {
    answers([row()]);
    expect((await showById("7"))?.[0].title).toBe("Night Lines");
    expect(fetchMock.mock.calls[0][0]).toBe("/applepodcasts/lookup?id=7");
  });

  it("says no answer apart from no such show", async () => {
    answers([]);
    expect(await searchShows("nothing")).toEqual([]);
    fetchMock.mockResolvedValue(new Response("", { status: 503 }));
    expect(await searchShows("night")).toBeNull();
    fetchMock.mockRejectedValue(new Error("offline"));
    expect(await showById("7")).toBeNull();
  });

  it("reads what a show is about from its page, without the page's own words before it", async () => {
    fetchUnfurl.mockResolvedValue({ description: "Documentary Podcast · Updated Weekly · Trams, after dark." });
    expect(await aboutShow("7")).toBe("Trams, after dark.");
    fetchUnfurl.mockResolvedValue({ description: "Documentary Podcast · Updated Weekly" });
    expect(await aboutShow("7")).toBeNull();
    fetchUnfurl.mockResolvedValue(null);
    expect(await aboutShow("7")).toBeNull();
  });
});
