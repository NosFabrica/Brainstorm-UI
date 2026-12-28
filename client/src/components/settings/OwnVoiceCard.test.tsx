// @vitest-environment jsdom
/** The switch for drafts written as the person writes (Settings › Assistants): on until they say otherwise, on this device. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { ownVoiceOn, setOwnVoice } from "@/lib/ownVoice";
import { OwnVoiceCard } from "./OwnVoiceCard";

beforeEach(() => {
  localStorage.clear();
  setOwnVoice(true);
});
afterEach(() => vi.restoreAllMocks());
const toggle = () => screen.getByRole("switch", { name: /write the way i write/i });

describe("OwnVoiceCard", () => {
  it("is on until the person turns it off, and remembers the choice on this device", () => {
    render(<OwnVoiceCard />);
    expect(toggle()).toHaveAttribute("aria-checked", "true");
    fireEvent.click(toggle());
    expect(ownVoiceOn()).toBe(false);
    expect(localStorage.length).toBe(1);
    fireEvent.click(toggle());
    expect(ownVoiceOn()).toBe(true);
  });

  it("shows a switch made elsewhere, as the Assistant's chat makes one", () => {
    render(<OwnVoiceCard />);
    act(() => setOwnVoice(false));
    expect(toggle()).toHaveAttribute("aria-checked", "false");
  });

  it("stays off where the browser won't keep it", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("full");
    });
    render(<OwnVoiceCard />);
    fireEvent.click(toggle());
    expect(ownVoiceOn()).toBe(false);
    expect(toggle()).toHaveAttribute("aria-checked", "false");
  });
});
