/**
 * What the chat says while a person's saved AI model isn't in hand yet. Looking on the relays
 * ends within seconds. A signer opening what was found may not: an extension answers one request
 * at a time across every tab, and may be asking its person to approve.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { SavedReading } from "./SavedReading";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

const said = () => screen.getByTestId("assistant-saved-reading");

describe("the chat, while the saved AI model isn't in hand", () => {
  it("says it's looking, however long that takes", () => {
    render(<SavedReading opening={false} onSkip={() => {}} />);
    expect(said()).toHaveTextContent("Looking for your saved AI model…");
    act(() => void vi.advanceTimersByTime(30_000));
    expect(said()).toHaveTextContent("Looking for your saved AI model…");
  });

  it("says it's the signer that is waited on, once what was found has gone unopened a few seconds", () => {
    const onSkip = vi.fn();
    render(<SavedReading opening onSkip={onSkip} />);
    // A signer that answers at once is never named: nothing flashes by.
    expect(said()).toHaveTextContent("Looking for your saved AI model…");
    act(() => void vi.advanceTimersByTime(4_000));
    expect(said()).toHaveTextContent(
      "Waiting for your signer to open your saved AI model. It may be busy, or asking you to approve.",
    );
    // And the way on without it is still there: Brainstorm AI.
    expect(screen.getByTestId("assistant-saved-skip")).toHaveTextContent("Use Brainstorm AI instead");
    fireEvent.click(screen.getByTestId("assistant-saved-skip"));
    expect(onSkip).toHaveBeenCalledTimes(1);
  });

  it("offers no way on where there is none to offer: Brainstorm AI isn't, and no key is typed here", () => {
    render(<SavedReading opening />);
    act(() => void vi.advanceTimersByTime(4_000));
    expect(screen.queryByTestId("assistant-saved-skip")).toBeNull();
  });

  it("starts the wait again for a signer asked again", () => {
    const { rerender } = render(<SavedReading opening onSkip={() => {}} />);
    act(() => void vi.advanceTimersByTime(4_000));
    rerender(<SavedReading opening={false} onSkip={() => {}} />);
    expect(said()).toHaveTextContent("Looking for your saved AI model…");
    rerender(<SavedReading opening onSkip={() => {}} />);
    expect(said()).toHaveTextContent("Looking for your saved AI model…");
  });
});
