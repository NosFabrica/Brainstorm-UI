// @vitest-environment jsdom
/**
 * Score tuning in Settings > Trust Perspective: the algorithm picker and the
 * custom weights editor. Both are drawn from what the server sends; neither
 * holds a label, an explanation or a range of its own.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { AlgorithmPicker, CustomWeightsEditor } from "./ScoreTuning";

afterEach(cleanup);

const PARAMS = [
  { name: "rigor", label: "Rigor", explanation: "How much evidence it takes.", min: 0, max: 1 },
  { name: "muteRating", label: "Mute: rating", explanation: "The rating a mute gives.", min: -1, max: 1 },
];
const DEFAULTS = { rigor: 0.5, muteRating: -0.1 };

describe("CustomWeightsEditor", () => {
  it("opens on the defaults when nothing is saved, explaining every weight", () => {
    render(<CustomWeightsEditor params={PARAMS} defaults={DEFAULTS} saved={null} saving={false} onSave={vi.fn()} />);

    expect((screen.getByTestId("weight-rigor") as HTMLInputElement).value).toBe("0.5");
    expect((screen.getByTestId("weight-muteRating") as HTMLInputElement).value).toBe("-0.1");
    expect(screen.getByText("Rigor")).toBeTruthy();
    expect(screen.getByText("How much evidence it takes.")).toBeTruthy();
    expect((screen.getByTestId("weight-muteRating") as HTMLInputElement).min).toBe("-1");
    expect((screen.getByTestId("weight-muteRating") as HTMLInputElement).max).toBe("1");
  });

  it("opens on the saved weights when there are some", () => {
    render(
      <CustomWeightsEditor
        params={PARAMS}
        defaults={DEFAULTS}
        saved={{ rigor: 0.9, muteRating: -0.4 }}
        saving={false}
        onSave={vi.fn()}
      />,
    );

    expect((screen.getByTestId("weight-rigor") as HTMLInputElement).value).toBe("0.9");
  });

  it("refills from the defaults on reset, and saves what is shown as numbers", () => {
    const onSave = vi.fn();
    render(
      <CustomWeightsEditor
        params={PARAMS}
        defaults={DEFAULTS}
        saved={{ rigor: 0.9, muteRating: -0.4 }}
        saving={false}
        onSave={onSave}
      />,
    );

    fireEvent.click(screen.getByTestId("button-weights-reset"));
    expect((screen.getByTestId("weight-rigor") as HTMLInputElement).value).toBe("0.5");
    fireEvent.change(screen.getByTestId("weight-rigor"), { target: { value: "0.7" } });
    fireEvent.click(screen.getByTestId("button-weights-save"));

    expect(onSave).toHaveBeenCalledWith({ rigor: 0.7, muteRating: -0.1 });
  });

  it("shows the server's reason under the field it refused", () => {
    render(
      <CustomWeightsEditor
        params={PARAMS}
        defaults={DEFAULTS}
        saved={null}
        saving={false}
        errors={{ rigor: "Input should be less than or equal to 1" }}
        onSave={vi.fn()}
      />,
    );

    expect(screen.getByTestId("weight-error-rigor").textContent).toContain("less than or equal to 1");
    expect(screen.queryByTestId("weight-error-muteRating")).toBeNull();
  });

  it("does not save an empty field", () => {
    const onSave = vi.fn();
    render(<CustomWeightsEditor params={PARAMS} defaults={DEFAULTS} saved={null} saving={false} onSave={onSave} />);

    fireEvent.change(screen.getByTestId("weight-rigor"), { target: { value: "" } });
    fireEvent.click(screen.getByTestId("button-weights-save"));

    expect(onSave).not.toHaveBeenCalled();
    expect(screen.getByTestId("weight-error-rigor")).toBeTruthy();
  });
});

describe("AlgorithmPicker", () => {
  const TWO = [
    { name: "graperank", label: "GrapeRank", explanation: "The standard scoring." },
    { name: "graperank_jacobi", label: "GrapeRank (synchronous)", explanation: "Under evaluation." },
  ];

  it("is not shown when there is only one algorithm to pick", () => {
    render(<AlgorithmPicker algorithms={TWO.slice(0, 1)} current="graperank" pending={false} onPick={vi.fn()} />);
    expect(screen.queryByTestId("algorithm-picker")).toBeNull();
  });

  it("offers each algorithm with its explanation and marks the current one", () => {
    render(<AlgorithmPicker algorithms={TWO} current="graperank" pending={false} onPick={vi.fn()} />);

    expect(screen.getByText("Under evaluation.")).toBeTruthy();
    expect(screen.getByTestId("algorithm-graperank").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("algorithm-graperank_jacobi").getAttribute("aria-pressed")).toBe("false");
  });

  it("picks another algorithm, and not the one already chosen", () => {
    const onPick = vi.fn();
    render(<AlgorithmPicker algorithms={TWO} current="graperank" pending={false} onPick={onPick} />);

    fireEvent.click(screen.getByTestId("algorithm-graperank"));
    expect(onPick).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("algorithm-graperank_jacobi"));
    expect(onPick).toHaveBeenCalledWith("graperank_jacobi");
  });
});
