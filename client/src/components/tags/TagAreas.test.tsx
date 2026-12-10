// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { inPlace, placesOf, TagAreas } from "./TagAreas";

vi.mock("@/components/maps/AreasMap", () => ({
  AreasMap: ({ cells }: { cells: string[] }) => <div data-testid="areas-map" data-cells={cells.join(",")} />,
}));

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

describe("TagAreas", () => {
  it("maps every area, and narrows the map to a place when one is pressed", () => {
    const onChoose = vi.fn();
    const places = placesOf(things);
    const { rerender } = render(
      <TagAreas tagName="News" places={places} total={4} chosen={null} onChoose={onChoose} />,
    );
    expect(screen.getByTestId("areas-map").dataset.cells).toBe("dr5,dr5r,gcp");
    expect(screen.getByTestId("tag-areas-all")).toHaveTextContent("Everywhere4");

    fireEvent.click(screen.getAllByTestId("tag-areas-place")[1]);
    expect(onChoose).toHaveBeenCalledWith("London");

    rerender(<TagAreas tagName="News" places={places} total={4} chosen="London" onChoose={onChoose} />);
    expect(screen.getByTestId("areas-map").dataset.cells).toBe("gcp");
    // Pressed again, the place lets go.
    fireEvent.click(screen.getAllByTestId("tag-areas-place")[1]);
    expect(onChoose).toHaveBeenLastCalledWith(null);
  });

  it("draws nothing for a tag whose things name no area", () => {
    const { container } = render(<TagAreas tagName="News" places={[]} total={2} chosen={null} onChoose={vi.fn()} />);
    expect(container).toBeEmptyDOMElement();
  });
});
