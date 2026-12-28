import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import type { NostrEvent } from "nostr-tools";

vi.mock("@/hooks/useLiveProfile", () => ({ useLiveProfiles: () => new Map() }));

import { ACT_MOST, held, type Act, type HeldAct } from "@/lib/assistant/actions/act";
import { ActCard } from "./ActCard";

const key = (i: number) => i.toString(16).padStart(64, "0");
const many = (n: number) => Array.from({ length: n }, (_, i) => ({ pubkey: key(i), name: `P${i}` }));
const act = (over: Partial<Act & HeldAct>): HeldAct => ({ ...held({ id: "x", does: "follow", people: many(2), posts: [], ...over }), ...over }); // prettier-ignore
const draw = (a: HeldAct, picked?: boolean) => {
  const on = { onConfirm: vi.fn(), onDecline: vi.fn(), onUndo: vi.fn() };
  render(<ActCard act={a} working={false} picked={picked} {...on} />);
  return on;
};
const confirm = () => screen.getByTestId("act-confirm");

describe("an act's card", () => {
  it("lists everyone, each with a way to their page", () => {
    draw(act({ people: many(30) }));
    expect(screen.getAllByTestId("act-row")).toHaveLength(30);
    expect(screen.getAllByRole("link")).toHaveLength(30);
  });

  it("starts with none ticked where the person didn't name them, and does it for those they tick", () => {
    const { onConfirm } = draw(act({ does: "unfollow", people: many(3) }), false);
    expect(confirm()).toBeDisabled();
    fireEvent.click(screen.getByRole("checkbox", { name: /^P1/ }));
    fireEvent.click(confirm());
    expect(onConfirm).toHaveBeenCalledWith([key(1)], undefined);
  });

  it("does it for no more at once than an act may be for", () => {
    draw(act({ does: "report", reason: "spam", people: many(ACT_MOST.report + 1) }), false);
    fireEvent.click(screen.getByTestId("act-all"));
    expect(confirm()).toHaveTextContent(`Report ${ACT_MOST.report} people`);
    fireEvent.click(screen.getByRole("checkbox", { name: new RegExp(`^P${ACT_MOST.report},`) }));
    expect(confirm()).toBeDisabled();
  });

  it("needs a report's reason", () => {
    draw(act({ does: "report", people: many(1) }));
    expect(confirm()).toBeDisabled();
  });

  it("shows a post by its author and its words", () => {
    const event = { id: key(9), pubkey: key(1), kind: 1, content: "hello there", tags: [], created_at: 1, sig: "" } as NostrEvent; // prettier-ignore
    draw(act({ does: "repost", people: [], posts: [{ event, author: "Ana" }] }));
    expect(screen.getByTestId("act-row")).toHaveTextContent("Anahello there");
  });

  it("offers the rest again where some weren't done, and undoing those that were", () => {
    const { onConfirm, onUndo } = draw(act({ state: "left", done: [key(0)], left: [key(1)], error: "No relay took it." })); // prettier-ignore
    expect(screen.getAllByTestId("act-row")).toHaveLength(1);
    fireEvent.click(screen.getByTestId("act-retry"));
    expect(onConfirm).toHaveBeenCalledWith([key(1)], undefined);
    fireEvent.click(screen.getByTestId("act-undo"));
    expect(onUndo).toHaveBeenCalled();
  });
});
