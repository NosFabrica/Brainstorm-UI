// @vitest-environment jsdom
/**
 * The account's saved preset, as the server names it and as people read it.
 * A saved Custom set is shown as Custom; it used to read as Default.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/accounts/display", () => ({ activePubkey: () => "a".repeat(64) }));

import {
  BUILTIN_PRESETS,
  getActivePreset,
  presetDescription,
  presetDisplayLabel,
  presetDisplayLabelFromBackend,
  presetFromBackend,
  presetToBackend,
  setActivePreset,
} from "@/services/trustThreshold";

afterEach(() => localStorage.clear());

describe("the saved preset", () => {
  it("reads the three built-in presets by the server's names", () => {
    expect(presetFromBackend("PERMISSIVE")).toBe("relax");
    expect(presetFromBackend("DEFAULT")).toBe("default");
    expect(presetFromBackend("restrictive")).toBe("strict");
  });

  it("reads a saved Custom set as Custom, not Default", () => {
    expect(presetFromBackend("CUSTOM")).toBe("custom");
    expect(presetDisplayLabel("custom")).toBe("Custom");
    expect(presetDescription("custom")).toBe("Your own weights");
    expect(presetDisplayLabelFromBackend("CUSTOM")).toBe("Custom");
  });

  it("falls back to Default for a name it does not know, or none", () => {
    expect(presetFromBackend("SOMETHING_NEW")).toBe("default");
    expect(presetFromBackend(null)).toBe("default");
    expect(presetDisplayLabelFromBackend("SOMETHING_NEW")).toBeNull();
  });

  it("names each preset to the server", () => {
    expect(presetToBackend("relax")).toBe("PERMISSIVE");
    expect(presetToBackend("default")).toBe("DEFAULT");
    expect(presetToBackend("strict")).toBe("RESTRICTIVE");
    expect(presetToBackend("custom")).toBe("CUSTOM");
  });

  it("offers only the built-in presets as choices", () => {
    expect([...BUILTIN_PRESETS]).toEqual(["relax", "default", "strict"]);
  });
});

describe("this device's feed filter", () => {
  it("follows a built-in preset", () => {
    setActivePreset("strict");
    expect(getActivePreset()).toBe("strict");
  });

  it("stays on Default for an account on Custom: custom weights have no feed floor", () => {
    setActivePreset("strict");
    setActivePreset("custom");
    expect(getActivePreset()).toBe("default");
  });
});
