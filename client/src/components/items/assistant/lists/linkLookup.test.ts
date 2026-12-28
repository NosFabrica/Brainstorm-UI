/**
 * What the assistant knows of URLs: a link is described by its own page, read through our
 * link-preview origin before it is drafted.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Unfurled } from "@/services/unfurl";

const { fetchUnfurl } = vi.hoisted(() => ({ fetchUnfurl: vi.fn<(url: string) => Promise<Unfurled | null>>() }));
// The page is read over the network (services/unfurl, tested there).
vi.mock("@/services/unfurl", () => ({ fetchUnfurl }));
const { loadItemsNaming, searchListItems } = vi.hoisted(() => ({
  loadItemsNaming: vi.fn<(headers: string[], urls: string[]) => Promise<{ id: string; tags: string[][] }[]>>(),
  searchListItems: vi.fn<(headers: string[], words: string[]) => Promise<{ id: string; tags: string[][] }[]>>(),
}));
// The list is asked of the relay (services/dictionary).
vi.mock("@/services/dictionary", () => ({ loadItemsNaming, searchListItems }));

import { findLink, linkMarks, resolveLink, sameLink } from "./linkLookup";

const page = (over: Partial<Unfurled> = {}): Unfurled => ({
  kind: "page",
  title: "Night trams, please - The Paper",
  description: "Three cities tried it.",
  image: "https://img.example/a.jpg?utm_source=x",
  siteName: "The Paper",
  ...over,
});
beforeEach(() => fetchUnfurl.mockReset().mockResolvedValue(page()));

describe("resolveLink", () => {
  it("describes a link as its page describes itself, whatever was said of it", async () => {
    expect(await resolveLink({ url: "https://paper.example/trams?utm_source=x", title: "that tram thing" })).toEqual({
      found: "one",
      values: {
        url: "https://paper.example/trams",
        i: "https://paper.example/trams",
        title: "Night trams, please",
        description: "Three cities tried it.",
        "site-name": "The Paper",
        image: "https://img.example/a.jpg",
      },
    });
    expect(fetchUnfurl).toHaveBeenCalledWith("https://paper.example/trams");
  });

  it("takes the link from whichever field it came in, and keeps what the page doesn't say", async () => {
    const found = await resolveLink({ title: "https://paper.example/trams", author: "Abel Marlow" });
    expect(found).toMatchObject({ values: { url: "https://paper.example/trams", author: "Abel Marlow" } });
  });

  it("drops the site's name from a headline however it is joined, and nothing else", async () => {
    const titleOf = async (title: string, siteName: string | null) => {
      fetchUnfurl.mockResolvedValue(page({ title, siteName }));
      const found = await resolveLink({ url: "https://en.pedia.example/wiki/Trams" });
      return found.found === "one" ? found.values.title : null;
    };
    expect(await titleOf("Trams in Lisbon | Pedia", "en.pedia.example")).toBe("Trams in Lisbon");
    expect(await titleOf("Trams – a history", "Pedia")).toBe("Trams – a history");
    expect(await titleOf("Pedia", "Pedia")).toBe("Pedia");
  });

  it("names a site by its address when the page gives no name", async () => {
    fetchUnfurl.mockResolvedValue(page({ siteName: "paper.example" }));
    expect(await resolveLink({ url: "https://www.paper.example/trams" })).not.toHaveProperty("values.site-name");
  });

  it("says what kind of file a link to one is", async () => {
    fetchUnfurl.mockResolvedValue(null);
    expect(await resolveLink({ url: "https://paper.example/map.PDF", title: "Tram map" })).toMatchObject({
      values: { format: "pdf", title: "Tram map" },
    });
  });

  it("goes by what was said of a page that can't be read, and says so", async () => {
    fetchUnfurl.mockResolvedValue(null);
    expect(await resolveLink({ url: "https://paper.example/trams", title: "Night trams" })).toMatchObject({
      found: "one",
      values: { title: "Night trams" },
      note: expect.stringMatching(/couldn't be read/),
    });
    expect(await resolveLink({ url: "https://paper.example/trams" })).toMatchObject({
      found: "none",
      why: expect.stringMatching(/headline/),
    });
  });

  it("takes a wall for no page: its words aren't the page's", async () => {
    for (const title of ["Just a moment...", "Access Denied", "404 Not Found", "Are you a robot?"]) {
      fetchUnfurl.mockResolvedValue(page({ title }));
      expect(await resolveLink({ url: "https://paper.example/trams" }), title).toMatchObject({ found: "none" });
    }
  });

  it("asks for the link when there is none", async () => {
    expect(await resolveLink({ title: "the tram story" })).toMatchObject({
      found: "none",
      why: expect.stringMatching(/link/),
    });
    expect(fetchUnfurl).not.toHaveBeenCalled();
  });
});

describe("a link on the list", () => {
  const item = (id: string, url: string) => ({ id, tags: [["url", url]] });

  it("is the same link however it was written", () => {
    expect(sameLink({ url: "https://paper.example/trams" }, item("a", "http://www.paper.example/trams/"))).toBe(true);
    expect(sameLink({ url: "https://paper.example/trams" }, item("a", "https://paper.example/buses"))).toBe(false);
  });

  it("is asked for by its address and by its headline, each item once", async () => {
    loadItemsNaming.mockResolvedValue([item("a", "x")]);
    searchListItems.mockResolvedValue([item("a", "x"), item("b", "y")]);
    const found = await findLink(["h"], { url: "https://paper.example/trams", title: "Night trams" });
    expect(found.map((one) => one.id)).toEqual(["a", "b"]);
    expect(loadItemsNaming.mock.calls[0][1]).toEqual(
      expect.arrayContaining(["https://paper.example/trams", "https://paper.example/trams/"]),
    );
  });

  it("says it is a web page, so relays can find every submission of it", () => {
    expect(linkMarks({ url: "https://paper.example/trams" })).toEqual([["k", "web"]]);
  });
});
