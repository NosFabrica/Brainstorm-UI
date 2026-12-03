/**
 * A food and drink place before it is listed, as its card in the assistant's
 * conversation (ADR 0007, tier three): what the item itself says of the
 * place, and whose record it is.
 */
import { describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import type { NostrEvent } from "nostr-tools";
import { renderWithProviders } from "@/test/utils";
import { resolveConcept, type HeaderEvent } from "@/lib/conceptResolution";

const { asked } = vi.hoisted(() => ({ asked: [] as (string | null)[] }));
// The map draws with Leaflet, and a site's picture is asked of our link-preview origin: neither in a test.
vi.mock("@/components/items/PlaceMap", () => ({
  PlaceMap: ({ lat, lon }: { lat: number; lon: number }) => (
    <div data-testid="place-map">
      {lat},{lon}
    </div>
  ),
}));
vi.mock("@/hooks/useSiteCard", () => ({
  useSiteCard: (url: string | null) => {
    asked.push(url);
    return null;
  },
}));

import PlaceDraft from "./PlaceDraft";

const CURATOR = "b83a28b7e4e5d20bd960c5faeb6625f95529166b8bdb045d42634a2f35919450";
const PLACES = `39998:${CURATOR}:food-and-drink-places`;
const header: HeaderEvent = {
  id: "d".repeat(64),
  pubkey: CURATOR,
  kind: 39998,
  created_at: 1,
  tags: [
    ["d", "food-and-drink-places"],
    ["names", "Food and Drink Place", "Food and Drink Places"],
    ...["name", "category"].map((f) => ["required", f]),
    ...[
      "address",
      "locality",
      "cuisine",
      "description",
      "country",
      "lat",
      "lon",
      "website",
      "phone",
      "opening-hours",
      "accepts-bitcoin",
      "source",
      "license",
    ].map((f) => ["optional", f]),
    ["b", PLACES, "pointer"],
  ],
};
const resolved = resolveConcept({ community: header, communityCoordinate: PLACES })!;
const draft = (tags: string[][]): NostrEvent => ({
  id: "1".repeat(64),
  pubkey: "2".repeat(64),
  kind: 39999,
  created_at: 1,
  content: "",
  sig: "",
  tags: [["d", "x"], ["z", PLACES], ...tags],
});

const fromTheMap = [
  ["name", "Coque"],
  ["category", "fast_food"],
  ["cuisine", "argentinian"],
  ["address", "El Pregón"],
  ["locality", "San Salvador de Jujuy"],
  ["country", "AR"],
  ["lat", "-24.172492"],
  ["lon", "-65.3713545"],
  ["phone", "+54 388 609 4025"],
  ["website", "https://www.coque.example/"],
  ["opening-hours", "Mo-Su 12:00-23:00"],
  ["accepts-bitcoin", "lightning"],
  ["source", "openstreetmap"],
  ["license", "ODbL-1.0"],
];

describe("PlaceDraft", () => {
  it("draws the place the item describes: where, what, when and how to reach it, and whose record it is", () => {
    renderWithProviders(<PlaceDraft event={draft(fromTheMap)} resolved={resolved} />);

    expect(screen.getByTestId("place-draft-name")).toHaveTextContent("Coque");
    expect(screen.getByTestId("place-draft-kind")).toHaveTextContent("Fast food · Argentinian");
    expect(screen.getByTestId("place-map")).toHaveTextContent("-24.172492,-65.3713545");
    expect(screen.getByTestId("place-address")).toHaveTextContent("El Pregón");
    expect(screen.getByTestId("place-phone")).toHaveTextContent("+54 388 609 4025");
    expect(screen.getByTestId("place-website")).toHaveTextContent("coque.example");
    expect(screen.getByTestId("place-bitcoin")).toHaveTextContent("Accepts Bitcoin · Lightning");
    expect(screen.getByTestId("place-open-status")).toHaveTextContent(/Open now|Closed/);
    expect(screen.getAllByRole("row")).toHaveLength(7);
    expect(screen.getByTestId("place-draft-attribution")).toHaveTextContent("© OpenStreetMap contributors");
    // The site's picture is asked of our origin; nothing is fetched from the site itself.
    expect(asked).toContain("https://www.coque.example/");
    expect(screen.getByTestId("place-draft").querySelector('img[src*="coque.example"]')).toBeNull();
  });

  it("doesn't call a place the map's record when it was drafted from what was said of it", () => {
    const said = fromTheMap.filter(([name]) => name !== "source" && name !== "license");
    renderWithProviders(<PlaceDraft event={draft([...said, ["source", "website"]])} resolved={resolved} />);
    expect(screen.getByTestId("place-draft-attribution")).toHaveTextContent("isn't on OpenStreetMap");
    expect(screen.getByTestId("place-draft-attribution")).not.toHaveTextContent("©");
  });

  it("shows only what the item has: no map without a spot, no rows without a value", () => {
    renderWithProviders(
      <PlaceDraft
        event={draft([
          ["name", "Nameless Corner"],
          ["category", "cafe"],
        ])}
        resolved={resolved}
      />,
    );
    expect(screen.getByTestId("place-draft-name")).toHaveTextContent("Nameless Corner");
    for (const absent of ["place-map", "place-address", "place-phone", "place-website", "place-open-status"])
      expect(screen.queryByTestId(absent)).toBeNull();
  });

  it("draws nothing for an item that names no place", () => {
    renderWithProviders(<PlaceDraft event={draft([["category", "cafe"]])} resolved={resolved} />);
    expect(screen.queryByTestId("place-draft")).toBeNull();
  });
});
