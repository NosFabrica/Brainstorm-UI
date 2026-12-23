/** A link and a podcast before they are listed, as their cards in the assistant's conversation. */
import { describe, expect, it } from "vitest";
import { screen } from "@testing-library/react";
import type { NostrEvent } from "nostr-tools";
import { renderWithProviders } from "@/test/utils";
import { conceptOfView } from "@/config/dictionary";
import { resolveConcept, type HeaderEvent } from "@/lib/conceptResolution";
import LinkDraft from "./LinkDraft";
import PodcastDraft from "./PodcastDraft";

function listOf(at: string, fields: string[]) {
  const [, pubkey, d] = at.split(":");
  const header: HeaderEvent = {
    id: "d".repeat(64),
    pubkey,
    kind: 39998,
    created_at: 1,
    tags: [["d", d], ["names", "Thing", "Things"], ...fields.map((f) => ["optional", f]), ["b", at, "pointer"]],
  };
  const resolved = resolveConcept({ community: header, communityCoordinate: at })!;
  const draft = (values: Record<string, string>) =>
    ({
      id: "1",
      pubkey: "2",
      kind: 39999,
      created_at: 1,
      content: "",
      sig: "",
      tags: Object.entries(values),
    }) as NostrEvent;
  return { resolved, draft };
}

describe("LinkDraft", () => {
  const { resolved, draft } = listOf(conceptOfView("url")!, [
    ...["url", "title", "description", "site-name", "image", "author", "published-at", "format", "language", "paywall"],
  ]);
  it("draws the page as the item describes it: where it's from, its headline, who wrote it and when", () => {
    const event = draft({
      url: "https://www.paper.example/trams",
      title: "Night trams, please",
      "site-name": "The Paper",
      image: "https://img.example/a.jpg",
      author: "Abel Marlow",
      "published-at": "2026-12-01",
      paywall: "partial",
    });
    renderWithProviders(<LinkDraft event={event} resolved={resolved} />);
    expect(screen.getByTestId("link-draft-site")).toHaveTextContent("The Paper");
    expect(screen.getByTestId("link-draft-title")).toHaveTextContent("Night trams, please");
    expect(screen.getByTestId("link-draft-facts")).toHaveTextContent(
      /By Abel Marlow · .*2026.* · Some of it behind a paywall/,
    );
    expect(screen.getByTestId("link-draft-image")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "paper.example/trams" })).toHaveAttribute(
      "rel",
      expect.stringContaining("nofollow"),
    );
  });
  it("draws nothing for what isn't a page's address", () => {
    renderWithProviders(<LinkDraft event={draft({ url: "javascript:alert(1)", title: "x" })} resolved={resolved} />);
    expect(screen.queryByTestId("link-draft")).toBeNull();
  });
});

describe("PodcastDraft", () => {
  const { resolved, draft } = listOf(conceptOfView("podcast")!, [
    ...["title", "feed-url", "author", "description", "language", "category", "website", "image"],
  ]);
  it("draws the show: its name, whose it is, what it is about, and its feed", () => {
    const event = draft({
      title: "Night Lines",
      "feed-url": "https://feeds.example/night",
      author: "Abel Marlow",
      description: "Trams, after dark.",
      category: "Documentary",
      language: "en",
    });
    renderWithProviders(<PodcastDraft event={event} resolved={resolved} />);
    expect(screen.getByTestId("podcast-draft-title")).toHaveTextContent("Night Lines");
    expect(screen.getByTestId("podcast-draft-author")).toHaveTextContent("Abel Marlow");
    expect(screen.getByTestId("podcast-draft-facts")).toHaveTextContent("Documentary · en");
    expect(screen.getByText("Trams, after dark.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Feed at feeds.example" })).toHaveAttribute(
      "href",
      "https://feeds.example/night",
    );
    expect(screen.getByTestId("podcast-draft-cover-missing")).toBeInTheDocument();
  });
});
