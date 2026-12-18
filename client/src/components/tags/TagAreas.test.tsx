// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import type { GeohashView } from "@/lib/geohash";
import { inArea, inPlace, placesOf, TagAreas } from "./TagAreas";

/** The map as the panel drives it: what it draws and lights, and a way to tap a box or move the view. */
const map: { pick?: (cell: string) => void; view?: (v: GeohashView) => void } = {};
vi.mock("@/components/maps/AreasMap", () => ({
  AreasMap: (p: {
    cells: string[];
    lit?: string[] | null;
    onPick?: (cell: string) => void;
    onView?: (v: GeohashView) => void;
    wheelZoom?: boolean;
  }) => {
    map.pick = p.onPick;
    map.view = p.onView;
    return (
      <div
        data-testid="areas-map"
        data-cells={p.cells.join(",")}
        data-lit={p.lit?.join(",") ?? "none"}
        data-wheel={String(!!p.wheelZoom)}
      />
    );
  },
}));

const placeNames = () => screen.queryAllByTestId("tag-areas-place").map((c) => c.firstChild?.textContent);

/** News on a tag's page: three stories, two about New York, one about New York and London. */
const things = [{ areas: ["dr5"] }, { areas: ["dr5r", "gcp"] }, { areas: [] }, {}];

describe("placesOf", () => {
  it("groups the areas by the city that names them, most named first, each thing once per place", () => {
    expect(placesOf(things)).toEqual([
      { name: "New York", cells: ["dr5", "dr5r"], count: 2 },
      { name: "London", cells: ["gcp"], count: 1 },
    ]);
  });

  it("puts the areas no city is near under one chip, last, never a geohash each", () => {
    // The Carolina coast in a storm story on the hub (2026-12-07): no city in the list is near.
    expect(placesOf([{ areas: ["dq1", "dq6", "dr5"] }, { areas: ["dq6"] }])).toEqual([
      { name: "New York", cells: ["dr5"], count: 1 },
      { name: "Other areas", cells: ["dq1", "dq6"], count: 2 },
    ]);
    expect(inPlace({ areas: ["dq6"] }, "Other areas")).toBe(true);
  });

  it("finds nothing where nothing names an area", () => {
    expect(placesOf([{}, { areas: [] }])).toEqual([]);
  });
});

describe("inPlace", () => {
  it("tells a thing about a place from one that isn't", () => {
    expect(inPlace(things[1], "London")).toBe(true);
    expect(inPlace(things[0], "London")).toBe(false);
    expect(inPlace(things[3], "London")).toBe(false);
  });
});

describe("inArea", () => {
  it("takes a box with the smaller areas inside it, and not the larger one around it", () => {
    expect(inArea({ areas: ["dr5"] }, { cell: "dr5" })).toBe(true);
    expect(inArea({ areas: ["dr5r"] }, { cell: "dr5" })).toBe(true);
    expect(inArea({ areas: ["dr5"] }, { cell: "dr5r" })).toBe(false);
    expect(inArea({ areas: ["gcp"] }, { cell: "dr5" })).toBe(false);
  });

  it("takes a place as its chip does", () => {
    expect(inArea(things[1], { place: "London" })).toBe(true);
    expect(inArea(things[0], { place: "London" })).toBe(false);
  });
});

describe("TagAreas", () => {
  it("maps every area, zooms on the wheel, and lights a place when its chip is pressed", () => {
    const onChoose = vi.fn();
    const { rerender } = render(
      <TagAreas tagName="News" things={things} total={4} chosen={null} onChoose={onChoose} />,
    );
    const drawn = screen.getByTestId("areas-map");
    expect(drawn.dataset.cells).toBe("dr5,dr5r,gcp");
    expect(drawn.dataset.lit).toBe("none");
    expect(drawn.dataset.wheel).toBe("true");
    expect(screen.getByTestId("tag-areas-all")).toHaveTextContent("Everywhere4");

    fireEvent.click(screen.getAllByTestId("tag-areas-place")[1]);
    expect(onChoose).toHaveBeenCalledWith({ place: "London" });

    rerender(<TagAreas tagName="News" things={things} total={4} chosen={{ place: "London" }} onChoose={onChoose} />);
    // Every area stays drawn, so another can be tapped; the place's are lit.
    expect(screen.getByTestId("areas-map").dataset.cells).toBe("dr5,dr5r,gcp");
    expect(screen.getByTestId("areas-map").dataset.lit).toBe("gcp");
    // Pressed again, the place lets go.
    fireEvent.click(screen.getAllByTestId("tag-areas-place")[1]);
    expect(onChoose).toHaveBeenLastCalledWith(null);
  });

  it("chooses a tapped box with what lies inside it, and lets it go on a second tap", () => {
    const onChoose = vi.fn();
    const { rerender } = render(
      <TagAreas tagName="News" things={things} total={4} chosen={null} onChoose={onChoose} />,
    );
    act(() => map.pick!("dr5"));
    expect(onChoose).toHaveBeenCalledWith({ cell: "dr5" });

    rerender(<TagAreas tagName="News" things={things} total={4} chosen={{ cell: "dr5" }} onChoose={onChoose} />);
    expect(screen.getByTestId("areas-map").dataset.lit).toBe("dr5,dr5r");
    // The box is said as a chip, by its size and city, with the things in it; pressing it lets go.
    const box = screen.getByTestId("tag-areas-box");
    expect(box).toHaveTextContent("Region: New York2");
    expect(box).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByTestId("tag-areas-all")).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(box);
    expect(onChoose).toHaveBeenLastCalledWith(null);

    act(() => map.pick!("dr5"));
    expect(onChoose).toHaveBeenLastCalledWith(null);
  });

  it("offers the places the map shows, and keeps a pressed one that has gone out of view", () => {
    const { rerender } = render(<TagAreas tagName="News" things={things} total={4} chosen={null} onChoose={vi.fn()} />);
    expect(placeNames()).toEqual(["New York", "London"]);

    act(() => map.view!({ south: 39, west: -76, north: 42, east: -72 }));
    expect(placeNames()).toEqual(["New York"]);

    rerender(<TagAreas tagName="News" things={things} total={4} chosen={{ place: "London" }} onChoose={vi.fn()} />);
    expect(placeNames()).toEqual(["New York", "London"]);
    expect(screen.getByTestId("tag-areas-all")).toHaveTextContent("Everywhere4");
  });

  it("draws nothing for a tag whose things name no area", () => {
    const { container } = render(
      <TagAreas tagName="News" things={[{}, { areas: [] }]} total={2} chosen={null} onChoose={vi.fn()} />,
    );
    expect(container).toBeEmptyDOMElement();
  });
});
