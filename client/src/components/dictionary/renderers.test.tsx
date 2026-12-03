/**
 * A list item's results card and search-popup row: the same view as its
 * page — title, kind, link — from the governing definition.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen } from "@testing-library/react";
import type { NostrEvent } from "nostr-tools";
import { renderWithProviders } from "@/test/utils";
import { resolveConcept, type HeaderEvent, type ResolvedConcept } from "@/lib/conceptResolution";

const { COMMUNITY, TEMPLATE_ID } = vi.hoisted(() => ({
  COMMUNITY: "39998:b83a28b7e4e5d20bd960c5faeb6625f95529166b8bdb045d42634a2f35919450:github-accounts",
  TEMPLATE_ID: "f19f39daf75388ff0f19cc37dde5ae1b90124b0d60e35659160c48dc690deca4",
}));
const AVI = "b83a28b7e4e5d20bd960c5faeb6625f95529166b8bdb045d42634a2f35919450";
const ME = "1".repeat(64);

let concept: { data: ResolvedConcept | null; isPending: boolean } = { data: null, isPending: true };
vi.mock("@/hooks/useItemConcept", () => ({ useItemConcept: () => concept }));
vi.mock("@/hooks/useLinkTemplates", () => ({
  useLinkTemplates: () => ({
    data: new Map([
      [TEMPLATE_ID, { id: TEMPLATE_ID, pubkey: ME, name: "GitHub profile", template: "https://github.com/{username}" }],
    ]),
  }),
}));
vi.mock("@/components/share/things/shared", () => ({
  useAuthors: (pks: string[]) => new Map(pks.map((pk) => [pk, { pubkey: pk, npub: "npub", name: "Avi Burra" }])),
}));
vi.mock("@/hooks/useDictionaryConcepts", () => ({
  useDictionaryConcepts: () => ({ shown: [COMMUNITY], rendered: [COMMUNITY], known: true }),
}));

import type { ReactElement } from "react";
import { PresentationOverrideContext } from "@/hooks/useItemView";
import { DListItemCard } from "./DListItemCard";
import { DListSuggestionRow } from "./DListSuggestionRow";

const COVER = "https://covers.openlibrary.org/b/id/10092515-L.jpg";
/** An override that says the picture is a cover, as a tier-three view may (ADR 0007): a portrait tile, never a circle. */
const asCover = (ui: ReactElement) =>
  renderWithProviders(
    <PresentationOverrideContext.Provider
      value={(_item, _resolved, shown) => ({
        ...shown,
        title: "The storm before the storm",
        summary: "Michael Duncan",
        image: COVER,
        imageShape: "portrait",
      })}
    >
      {ui}
    </PresentationOverrideContext.Provider>,
  );

const LEAD = "https://www.example-times.com/img/harbour-bridge.jpg";
/** An override that says the picture runs wide, as a page's own lead picture does: a landscape tile, never a circle. */
const asStory = (ui: ReactElement) =>
  renderWithProviders(
    <PresentationOverrideContext.Provider
      value={(_item, _resolved, shown) => ({
        ...shown,
        title: "Harbour bridge reopens",
        summary: "Example Times",
        image: LEAD,
        imageShape: "wide",
      })}
    >
      {ui}
    </PresentationOverrideContext.Provider>,
  );

const header = (pubkey: string, tags: string[][]): HeaderEvent => ({
  id: pubkey.slice(0, 8).padEnd(64, "0"),
  pubkey,
  kind: 39998,
  created_at: 1,
  tags: [["d", "github-accounts"], ["names", "GitHub Account", "GitHub Accounts"], ...tags],
});
const community = header(AVI, [["required", "github-username"]]);
const item = {
  id: "9".repeat(64),
  pubkey: AVI,
  kind: 39999,
  created_at: 1_790_000_000,
  content: "",
  sig: "",
  tags: [
    ["d", "vcavallo-1i6dn0p"],
    ["z", COMMUNITY],
    ["description", "Vinney Cavallo"],
    ["github-username", "vcavallo"],
  ],
} as NostrEvent;

const mine = header(ME, [
  ["required", "github-username"],
  ["optional", "description"],
  ["display", "title", "description"],
  ["image", "https://x.example/gh.png"],
  ["link", TEMPLATE_ID, "wss://dcosl.brainstorm.world", "username", "github-username"],
  ["b", COMMUNITY, "pointer"],
]);

beforeEach(() => {
  concept = { data: resolveConcept({ community, communityCoordinate: COMMUNITY }), isPending: false };
});

describe("DListItemCard", () => {
  it("a GitHub account under a definition that names the GitHub URL template: its title, its logo, its GitHub link", () => {
    concept = {
      data: resolveConcept({ community, communityCoordinate: COMMUNITY, personal: mine }),
      isPending: false,
    };
    renderWithProviders(<DListItemCard event={item} />);
    expect(screen.getByTestId("dlist-item-card-title")).toHaveTextContent("Vinney Cavallo");
    expect(screen.getByTestId("dlist-item-card-image")).toBeInTheDocument();
    const link = screen.getByTestId(`dlist-item-card-link-${item.id}`);
    expect(link).toHaveAttribute("href", "https://github.com/vcavallo");
    expect(link).toHaveAttribute("title", "GitHub profile");
  });

  it("a definition that names no URL template: titled by its first required field, and no link", () => {
    renderWithProviders(<DListItemCard event={item} />);
    expect(screen.getByTestId("dlist-item-card-title")).toHaveTextContent("vcavallo");
    expect(screen.getByTestId("dlist-item-card-kind")).toHaveTextContent("GitHub Account");
    expect(screen.queryByTestId(`dlist-item-card-link-${item.id}`)).toBeNull();
    expect(screen.getByText("Avi Burra")).toBeInTheDocument();
  });

  it("goes to the item's page by its address, which outlives the next import, with a relay hint", () => {
    renderWithProviders(<DListItemCard event={item} />);
    expect(screen.getByTestId(`dlist-item-card-${item.id}`).querySelector("a")?.getAttribute("href")).toMatch(
      /^\/e\/naddr1/,
    );
  });

  it("a cover is a portrait tile, as on a shelf — not the round crop a face gets", () => {
    asCover(<DListItemCard event={item} />);
    const img = screen.getByTestId("dlist-item-card-image");
    expect(img).toHaveAttribute("src", expect.stringContaining("10092515-L.jpg"));
    expect(img.parentElement).toHaveAttribute("data-shape", "portrait");
    expect(img.parentElement?.className).not.toMatch(/rounded-full/);
  });

  it("a page's lead picture is a wide tile, as a front page runs one", () => {
    asStory(<DListItemCard event={item} />);
    const img = screen.getByTestId("dlist-item-card-image");
    expect(img).toHaveAttribute("src", expect.stringContaining("harbour-bridge.jpg"));
    expect(img.parentElement).toHaveAttribute("data-shape", "wide");
    expect(img.parentElement?.className).not.toMatch(/rounded-full/);
  });

  it("a picture that won't load leaves the tile of an item without one", () => {
    asStory(<DListItemCard event={item} />);
    const tile = screen.getByTestId("dlist-item-card-image").parentElement!;
    fireEvent.error(screen.getByTestId("dlist-item-card-image"));
    expect(screen.queryByTestId("dlist-item-card-image")).toBeNull();
    expect(tile).not.toHaveAttribute("data-shape");
  });

  it("says so while the definition loads", () => {
    concept = { data: null, isPending: true };
    renderWithProviders(<DListItemCard event={item} />);
    expect(screen.getByTestId("dlist-item-card-pending")).toHaveTextContent("Reading this list item");
  });
});

describe("DListSuggestionRow", () => {
  it("under a definition that names the GitHub URL template: the title, and what it is with where it links", () => {
    concept = {
      data: resolveConcept({ community, communityCoordinate: COMMUNITY, personal: mine }),
      isPending: false,
    };
    renderWithProviders(<DListSuggestionRow event={item} />);
    expect(screen.getByTestId("dlist-suggestion-title")).toHaveTextContent("Vinney Cavallo");
    expect(screen.getByTestId("dlist-suggestion-line")).toHaveTextContent("GitHub Account · github.com/vcavallo");
  });

  it("under a definition that names no URL template: what it is, and the list it's in", () => {
    renderWithProviders(<DListSuggestionRow event={item} />);
    expect(screen.getByTestId("dlist-suggestion-title")).toHaveTextContent("vcavallo");
    expect(screen.getByTestId("dlist-suggestion-line")).toHaveTextContent("GitHub Account · in GitHub Accounts");
  });

  it("a cover is a portrait tile in the popup row too", () => {
    asCover(<DListSuggestionRow event={item} />);
    const tile = screen.getByTestId("dlist-suggestion-tile");
    expect(tile).toHaveAttribute("data-shape", "portrait");
    expect(tile.className).not.toMatch(/rounded-full/);
    expect(screen.getByTestId("dlist-suggestion-line")).toHaveTextContent("Michael Duncan");
  });

  it("a page's lead picture is a wide tile in the popup row too", () => {
    asStory(<DListSuggestionRow event={item} />);
    const tile = screen.getByTestId("dlist-suggestion-tile");
    expect(tile).toHaveAttribute("data-shape", "wide");
    expect(tile.className).not.toMatch(/rounded-full/);
  });

  it("a picture that won't load leaves the popup row the tile of an item without one", () => {
    asStory(<DListSuggestionRow event={item} />);
    const tile = screen.getByTestId("dlist-suggestion-tile");
    fireEvent.error(tile.querySelector("img")!);
    expect(tile.querySelector("img")).toBeNull();
    expect(tile).not.toHaveAttribute("data-shape");
  });

  it("shows nothing until it can name the item", () => {
    concept = { data: null, isPending: true };
    const { container } = renderWithProviders(<DListSuggestionRow event={item} />);
    expect(container).toBeEmptyDOMElement();
  });
});
