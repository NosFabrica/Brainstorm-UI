// @vitest-environment jsdom
/**
 * Settings > Trust Perspective. An account saved on Custom is told so; the three
 * built-in presets stay the only choices.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { PresetsCard } from "./PresetsCard";
import type { ScoreTuningControl } from "./useScoreTuning";
import type { TrustPresetChoice } from "./useTrustPresetChoice";
import type { TrustPreset } from "@/services/trustThreshold";

afterEach(cleanup);

function choice(activePreset: TrustPreset, handlePresetChange = vi.fn()): TrustPresetChoice {
  return {
    serverPreset: activePreset,
    presetLoading: false,
    activePreset,
    setPresetMutation: { isPending: false, variables: undefined },
    handlePresetChange,
  } as unknown as TrustPresetChoice;
}

const TUNING = {
  canTune: true,
  algorithm: "graperank",
  algorithms: [
    { name: "graperank", label: "GrapeRank", explanation: "The standard scoring." },
    { name: "graperank_jacobi", label: "GrapeRank (synchronous)", explanation: "Under evaluation." },
  ],
  defaults: { rigor: 0.5 },
  custom: null as Record<string, number> | null,
  params: [{ name: "rigor", label: "Rigor", explanation: "How much evidence it takes.", min: 0, max: 1 }],
};

function control(tuning: typeof TUNING | null): ScoreTuningControl {
  return {
    tuning,
    weightErrors: {},
    saveWeights: { isPending: false, mutate: vi.fn() },
    pickAlgorithm: { isPending: false, mutate: vi.fn() },
  } as unknown as ScoreTuningControl;
}

describe("PresetsCard", () => {
  it("offers the three built-in presets", () => {
    render(<PresetsCard choice={choice("default")} />);

    expect(screen.getByTestId("chip-preset-relax")).toBeTruthy();
    expect(screen.getByTestId("chip-preset-default")).toBeTruthy();
    expect(screen.getByTestId("chip-preset-strict")).toBeTruthy();
    expect(screen.queryByTestId("text-preset-custom-active")).toBeNull();
    expect(screen.queryByTestId("chip-preset-custom")).toBeNull();
  });

  it("shows nothing of score tuning to an account whose Policy does not include it", () => {
    render(<PresetsCard choice={choice("default")} tuning={control({ ...TUNING, canTune: false })} />);

    expect(screen.queryByTestId("chip-preset-custom")).toBeNull();
    expect(screen.queryByTestId("algorithm-picker")).toBeNull();
    expect(screen.queryByTestId("custom-weights-editor")).toBeNull();
  });

  it("offers Custom and the algorithms to an account that may tune", () => {
    render(<PresetsCard choice={choice("default")} tuning={control(TUNING)} />);

    expect(screen.getByTestId("chip-preset-custom")).toBeTruthy();
    expect(screen.getByTestId("algorithm-graperank_jacobi")).toBeTruthy();
    expect(screen.queryByTestId("custom-weights-editor")).toBeNull();
  });

  it("opens the editor on the defaults, and saves through score tuning", () => {
    const tuning = control(TUNING);
    render(<PresetsCard choice={choice("default")} tuning={tuning} />);

    fireEvent.click(screen.getByTestId("chip-preset-custom"));
    expect((screen.getByTestId("weight-rigor") as HTMLInputElement).value).toBe("0.5");
    fireEvent.change(screen.getByTestId("weight-rigor"), { target: { value: "0.8" } });
    fireEvent.click(screen.getByTestId("button-weights-save"));

    expect(tuning.saveWeights.mutate).toHaveBeenCalledWith({ rigor: 0.8 });
  });

  it("opens the editor on the saved weights", () => {
    render(<PresetsCard choice={choice("custom")} tuning={control({ ...TUNING, custom: { rigor: 0.9 } })} />);

    fireEvent.click(screen.getByTestId("chip-preset-custom"));
    expect((screen.getByTestId("weight-rigor") as HTMLInputElement).value).toBe("0.9");
  });

  it("switches algorithm through score tuning", () => {
    const tuning = control(TUNING);
    render(<PresetsCard choice={choice("default")} tuning={tuning} />);

    fireEvent.click(screen.getByTestId("algorithm-graperank_jacobi"));
    expect(tuning.pickAlgorithm.mutate).toHaveBeenCalledWith("graperank_jacobi");
  });

  it("says so when the account is on Custom, and still lets a preset be picked", () => {
    const pick = vi.fn();
    render(<PresetsCard choice={choice("custom", pick)} />);

    expect(screen.getByTestId("text-preset-custom-active").textContent).toContain("Custom");
    fireEvent.click(screen.getByTestId("chip-preset-strict"));
    expect(pick).toHaveBeenCalledWith("strict");
  });
});
