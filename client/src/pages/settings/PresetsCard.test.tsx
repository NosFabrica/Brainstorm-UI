// @vitest-environment jsdom
/**
 * Settings > Trust Perspective. An account saved on Custom is told so; the three
 * built-in presets stay the only choices.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { PresetsCard } from "./PresetsCard";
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

describe("PresetsCard", () => {
  it("offers the three built-in presets", () => {
    render(<PresetsCard choice={choice("default")} />);

    expect(screen.getByTestId("chip-preset-relax")).toBeTruthy();
    expect(screen.getByTestId("chip-preset-default")).toBeTruthy();
    expect(screen.getByTestId("chip-preset-strict")).toBeTruthy();
    expect(screen.queryByTestId("text-preset-custom-active")).toBeNull();
  });

  it("says so when the account is on Custom, and still lets a preset be picked", () => {
    const pick = vi.fn();
    render(<PresetsCard choice={choice("custom", pick)} />);

    expect(screen.getByTestId("text-preset-custom-active").textContent).toContain("Custom");
    fireEvent.click(screen.getByTestId("chip-preset-strict"));
    expect(pick).toHaveBeenCalledWith("strict");
  });
});
