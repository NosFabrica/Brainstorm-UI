import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { RelayCard } from "./RelayCard";

describe("RelayCard", () => {
  it("lists what was done on relays, an AUTH as the person said so, and tells a refusal from no answer", () => {
    render(
      <RelayCard
        actions={[
          { relay: "wss://auth.nostr1.com/", op: "AUTH", as: "me", result: "accepted", outcome: "answered" },
          { relay: "wss://auth.nostr1.com/", op: "REQ", as: "none", result: "0 events, CLOSED", outcome: "refused" },
          { relay: "wss://nos.lol/", op: "EVENT", as: "test:alice", result: "no OK", outcome: "failed" },
        ]}
      />,
    );
    expect(screen.getByText(/3 relay actions on 2 relays, 1 refused, 1 unanswered/)).toBeTruthy();
    const rows = screen.getAllByTestId("assistant-relay-action").map((r) => r.textContent);
    expect(rows).toEqual([
      "AUTH auth.nostr1.com as you: accepted",
      "REQ auth.nostr1.com: 0 events, CLOSED",
      "EVENT nos.lol as test:alice: no OK",
    ]);
  });

  it("shows nothing for a turn that did nothing on relays", () => {
    const { container } = render(<RelayCard actions={[]} />);
    expect(container.textContent).toBe("");
  });
});
