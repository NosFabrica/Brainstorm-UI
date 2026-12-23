/** A chart's scale and what its values read as: counts, and shares below 1. */
import { render, screen } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ChartPlot } from "./ChartPlot";

const points = [
  { label: "a", value: 0.31 },
  { label: "b", value: 0.1 + 0.2 },
];

describe("a chart", () => {
  it("is drawn to its own highest value, below 1 too, and read out short", () => {
    render(<ChartPlot title="Share" points={points} layout="columns" table={false} />);
    expect(screen.getByText("Most: 0.31")).toBeInTheDocument();
    expect(screen.getAllByTestId("assistant-chart-column")[1]).toHaveAttribute("title", "b: 0.3");
  });

  it("fills the plot with the highest, whatever it is", () => {
    // As markup: the test DOM drops a max() in a style.
    const drawn = (layout: "rows" | "columns") =>
      renderToStaticMarkup(<ChartPlot title="Share" points={points} layout={layout} table={false} />);
    expect(drawn("columns")).toContain("height:max(2px, 100%)");
    expect(drawn("rows")).toContain("width:max(2px, 100%)");
  });
});
