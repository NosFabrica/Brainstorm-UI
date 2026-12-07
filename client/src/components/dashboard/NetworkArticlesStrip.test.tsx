// @vitest-environment jsdom
/**
 * "Reading from your network" as one row above the feed: each article a small
 * teaser that opens its page, the full list one link away.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { nip19 } from "nostr-tools";
import type { NetworkArticle } from "@/hooks/useNetworkArticles";

const pk = (i: number) => i.toString(16).padStart(64, "0");
const article = (i: number, extra: string[][] = [], followers = 4): NetworkArticle =>
  ({
    event: {
      id: `a${i}`.padEnd(64, "0"),
      kind: 30023,
      pubkey: pk(i),
      created_at: 1,
      content: "",
      tags: [["d", `piece-${i}`], ["title", `Piece ${i}`], ...extra],
    },
    author: { pubkey: pk(i), trustedFollowerCount: followers, hops: 2 },
  }) as unknown as NetworkArticle;

vi.mock("@/hooks/useLiveProfile", () => ({
  useLiveProfiles: () => new Map([[pk(1), { display_name: "Writer One" }]]),
}));
vi.mock("@/components/ui/media-img", () => ({
  MediaImg: ({ src }: { src: string }) => <img data-testid="strip-cover" src={src} alt="" />,
}));

import { NetworkArticlesStrip } from "./NetworkArticlesStrip";

function show(articles: NetworkArticle[], loading = false) {
  const location = memoryLocation({ path: "/dashboard", record: true });
  render(
    <Router hook={location.hook}>
      <NetworkArticlesStrip articles={articles} loading={loading} />
    </Router>,
  );
  return location;
}

afterEach(() => vi.restoreAllMocks());

describe("NetworkArticlesStrip", () => {
  it("is each article as a teaser that opens its page: the title, who wrote it, and why it is here", () => {
    show([article(1, [["image", "https://example.com/cover.jpg"]]), article(2, [], 1)]);
    const [first, second] = screen.getAllByTestId("network-strip-article");
    expect(first).toHaveAttribute(
      "href",
      `/e/${nip19.naddrEncode({ kind: 30023, pubkey: pk(1), identifier: "piece-1" })}`,
    );
    expect(first).toHaveTextContent("Piece 1");
    expect(first).toHaveTextContent("Writer One");
    expect(first).toHaveTextContent("Followed by 4 accounts you trust");
    expect(within(first).getByTestId("strip-cover")).toHaveAttribute("src", "https://example.com/cover.jpg");
    // No name on the relays yet, and one co-follow: the same words the full card uses.
    expect(second).toHaveTextContent("Unknown");
    expect(second).toHaveTextContent("Followed by 1 account you trust");
  });

  it("shows no picture of an article its author marked sensitive", () => {
    show([
      article(1, [
        ["image", "https://example.com/cover.jpg"],
        ["content-warning", "nsfw"],
      ]),
    ]);
    expect(screen.queryByTestId("strip-cover")).toBeNull();
    expect(screen.getByTestId("network-strip-article")).toHaveTextContent("Piece 1");
  });

  it("holds twelve at most, and says how many there are on the way to the full list", () => {
    const location = show(Array.from({ length: 23 }, (_, i) => article(i + 1)));
    expect(screen.getAllByTestId("network-strip-article")).toHaveLength(12);
    const all = screen.getByTestId("network-strip-see-all");
    expect(all).toHaveTextContent("See all 23");
    fireEvent.click(all);
    expect(location.history.at(-1)).toBe("/reading");
  });

  it("offers the full list only when there is more than the row holds", () => {
    show([article(1), article(2)]);
    expect(screen.queryByTestId("network-strip-see-all")).toBeNull();
  });

  it("is nothing at all with no articles: no empty card over the feed", () => {
    show([]);
    expect(screen.queryByTestId("card-network-strip")).toBeNull();
  });

  it("holds its place while the articles are on their way, so the feed under it doesn't jump when they land", () => {
    show([], true);
    const card = screen.getByTestId("card-network-strip");
    expect(card).toHaveAttribute("aria-busy", "true");
    expect(card).toHaveTextContent("Reading from your network");
    expect(screen.getAllByTestId("network-strip-placeholder").length).toBeGreaterThan(0);
    expect(screen.queryByTestId("network-strip-article")).toBeNull();
  });

  it("shows the articles it has rather than placeholders, while more are still arriving", () => {
    show([article(1)], true);
    expect(screen.getAllByTestId("network-strip-article")).toHaveLength(1);
    expect(screen.queryByTestId("network-strip-placeholder")).toBeNull();
    expect(screen.getByTestId("card-network-strip")).not.toHaveAttribute("aria-busy", "true");
  });

  it("pages the row with arrows when it holds more than fits, for a reader with a mouse wheel", () => {
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(600);
    vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockReturnValue(2000);
    const scrollBy = vi.fn();
    HTMLElement.prototype.scrollBy = scrollBy as unknown as typeof HTMLElement.prototype.scrollBy;
    show(Array.from({ length: 12 }, (_, i) => article(i + 1)));
    expect(screen.getByRole("button", { name: "Earlier articles" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "More articles" }));
    expect(scrollBy).toHaveBeenCalledWith(expect.objectContaining({ left: 480 }));
  });

  it("shows no arrows when every teaser fits", () => {
    show([article(1), article(2)]);
    expect(screen.queryByRole("button", { name: "More articles" })).toBeNull();
  });
});
