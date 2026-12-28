import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { heldEvent, type EventProposal } from "@/lib/assistant/events/propose";
import { EventCard } from "./EventCard";

const shown = (over: Partial<EventProposal>, state: "waiting" | "done" = "waiting") => {
  const on = { onSign: vi.fn(), onDecline: vi.fn(), onDelete: vi.fn() };
  const event = { ...heldEvent({ id: "e", kind: 1, content: "", tags: [], relays: [], ...over }), state };
  render(<EventCard event={event} working={false} {...on} />);
  return on;
};

describe("EventCard", () => {
  it("shows all that would be signed, hidden characters written out, and signs on the press alone", async () => {
    const on = shown({
      kind: 30315,
      content: "hi\u202eevil\u{e0041}👩‍🚀",
      tags: [["d", "general"]],
      relays: ["wss://x.test/"],
    });
    expect(screen.getByTestId("event-content")).toHaveTextContent("hi\\u202eevil\\u{e0041}👩‍🚀");
    expect(screen.getByTestId("event-tags")).toHaveTextContent('["d","general"]');
    expect(screen.getByTestId("event-relays")).toHaveTextContent("wss://x.test/");
    expect(on.onSign).not.toHaveBeenCalled();
    await userEvent.click(screen.getByTestId("event-sign"));
    expect(on.onSign).toHaveBeenCalledOnce();
  });

  it("says what is replaced and taken away", () => {
    shown({
      kind: 0,
      content: '{"name":"b"}',
      was: { id: "v", created_at: 1, content: '{"name":"a","lud16":"x"}', added: [], removed: [["i", "y"]] },
    });
    expect(screen.getByTestId("event-card")).toHaveTextContent("Change: Profile (kind 0)");
    expect(screen.getByTestId("event-replaces")).toBeInTheDocument();
    expect(screen.getByTestId("event-fields")).toHaveTextContent(/nameab.*lud16xTaken out/);
    expect(screen.getByTestId("event-removed")).toHaveTextContent('["i","y"]');
  });

  it("warns that a deletion can't be taken back, and offers no undo of it or of a replaced version", () => {
    shown({ kind: 5, tags: [["e", "1"]] });
    expect(screen.getByTestId("event-warning")).toBeInTheDocument();
    shown({ kind: 5 }, "done");
    shown({ kind: 0, content: "{}" }, "done");
    expect(screen.queryByTestId("event-delete")).toBeNull();
    shown({ kind: 1 }, "done");
    expect(screen.getByTestId("event-delete")).toBeInTheDocument();
  });
});
