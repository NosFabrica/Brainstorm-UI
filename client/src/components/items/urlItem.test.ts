/**
 * A URL item as tier three reads it (ADR 0007): the page's own facts, taken
 * through the governing definition as it is on the relay, never from a tag
 * the definition doesn't declare.
 */
import { describe, expect, it } from "vitest";
import { resolveConcept } from "@/lib/conceptResolution";
import { bareLink, bridgeStory, urlItem, urlsHeader, URLS_COMMUNITY } from "@/test/urlListFixtures";
import { presentItem } from "@/lib/itemPresentation";
import { urlItemOf, urlPresentation } from "./urlItem";

const definition = resolveConcept({ community: urlsHeader, communityCoordinate: URLS_COMMUNITY })!.governing;

describe("urlItemOf", () => {
  it("reads what the page says of itself: where it is, its headline, who published it and when", () => {
    expect(urlItemOf(bridgeStory, definition)).toEqual({
      url: "https://www.example-times.com/world/harbour-bridge-reopens",
      host: "example-times.com",
      title: "Harbour bridge reopens after two-year repair",
      description: "Traffic returned to the crossing at dawn, a month ahead of schedule and under budget.",
      site: "Example Times",
      image: "https://www.example-times.com/img/harbour-bridge.jpg",
      publishedAt: Date.UTC(2026, 11, 3, 14, 5) / 1000,
      updatedAt: Date.UTC(2026, 11, 3, 16, 30) / 1000,
      author: "Staff reporter",
      format: "html",
      paywall: "partial",
      language: "en",
      archiveUrl: "https://web.archive.org/web/2026/https://www.example-times.com/world/harbour-bridge-reopens",
    });
  });

  it("calls a page with nothing but an address and a title by its host", () => {
    expect(urlItemOf(bareLink, definition)).toMatchObject({
      url: "https://www.example.org/notes/plain",
      host: "example.org",
      title: "A plain page",
      site: "example.org",
      description: null,
      image: null,
      publishedAt: null,
      paywall: null,
    });
  });

  it("isn't a page without an http(s) address", () => {
    expect(urlItemOf(urlItem("no-address", [["title", "Nowhere"]]), definition)).toBeNull();
    expect(urlItemOf(urlItem("a-script", [["url", "javascript:alert(1)"]]), definition)).toBeNull();
  });

  it("leaves out what it can't read: a date that isn't one, a picture that isn't an address, a paywall it doesn't know", () => {
    const odd = urlItem("odd-fields", [
      ["url", "https://example.org/a"],
      ["title", "Odd"],
      ["published-at", "last Tuesday"],
      ["image", "data:image/png;base64,AAAA"],
      ["paywall", "maybe"],
    ]);
    expect(urlItemOf(odd, definition)).toMatchObject({ publishedAt: null, image: null, paywall: null });
  });

  it("reads only what the governing definition declares: a copy without the address leaves the item to tier two", () => {
    const copy = { ...urlsHeader, tags: urlsHeader.tags.filter((t) => t[1] !== "url") };
    const governing = resolveConcept({ community: copy, communityCoordinate: URLS_COMMUNITY })!.governing;
    expect(urlItemOf(bridgeStory, governing)).toBeNull();
  });
});

describe("urlPresentation", () => {
  const among = (item: { tags: string[][] }) => urlPresentation(item, definition, presentItem(item, definition));

  it("reads among many as a headline with its publication leading the line, and a picture cut wide", () => {
    expect(among(bridgeStory)).toMatchObject({
      title: "Harbour bridge reopens after two-year repair",
      summary: "Example Times · Traffic returned to the crossing at dawn, a month ahead of schedule and under budget.",
      image: "https://www.example-times.com/img/harbour-bridge.jpg",
      imageShape: "wide",
    });
  });

  it("gives a bare address its host for a line, and no picture shape to fill", () => {
    const shown = among(bareLink);
    expect(shown).toMatchObject({ title: "A plain page", summary: "example.org", image: null });
    expect(shown.imageShape).toBeUndefined();
  });

  it("keeps the title and picture a copy's own hints found, when the copy names those fields otherwise", () => {
    // A reader's copy of the list that calls the headline `headline` and the picture `cover`.
    const renamed = (name: string) => (name === "title" ? "headline" : name === "image" ? "cover" : name);
    const copy = resolveConcept({
      community: {
        ...urlsHeader,
        tags: urlsHeader.tags.map((t) =>
          t[0] === "display" ? [t[0], t[1], renamed(t[2]), ...t.slice(3)] : [t[0], renamed(t[1]), ...t.slice(2)],
        ),
      },
      communityCoordinate: URLS_COMMUNITY,
    })!.governing;
    const item = urlItem("renamed", [
      ["url", "https://www.example-times.com/a"],
      ["headline", "Harbour bridge reopens"],
      ["cover", "https://www.example-times.com/img/a.jpg"],
    ]);
    expect(urlPresentation(item, copy, presentItem(item, copy))).toMatchObject({
      title: "Harbour bridge reopens",
      titleField: "headline",
      image: "https://www.example-times.com/img/a.jpg",
      imageField: "cover",
      imageShape: "wide",
    });
  });

  it("leaves an item that isn't a page as the hints read it", () => {
    const nowhere = urlItem("no-address", [["title", "Nowhere"]]);
    const hinted = presentItem(nowhere, definition);
    expect(urlPresentation(nowhere, definition, hinted)).toBe(hinted);
  });
});
