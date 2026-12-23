/** What a screen offers doing to what it found: from a program's blocks to what is signed (docs/adr/0017). */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

const ME = "f".repeat(64);
const [ANA, BO] = ["a", "b"].map((c) => c.repeat(64));
const h = vi.hoisted(() => ({ run: vi.fn(), undo: vi.fn(), standing: vi.fn(), recover: vi.fn() }));
vi.mock("@/services/assistant/actions", () => ({ runAct: h.run, undoAct: h.undo, standingOf: h.standing }));
vi.mock("@/services/socialActions", () => ({ recoverFollowListFromRelay: h.recover }));
vi.mock("@/accounts/display", () => ({ activePubkey: () => ME }));
vi.mock("@/hooks/useLiveProfile", () => ({ useLiveProfiles: () => new Map() }));
vi.mock("@/components/share/ShareNoteCard", () => ({ ShareNoteCard: () => null }));

import { blocksOf } from "@/lib/assistant/screens/view";
import type { Does } from "@/lib/assistant/actions/act";
import { ScreenBlocks } from "@/components/screens/ScreenBlocks";

const ALL: Does[] = ["follow", "unfollow", "mute", "unmute", "report", "react"];
const screenOf = (offer: unknown, people = [ANA, BO, ME]) => {
  const blocks = blocksOf([{ type: "people", items: people.map((pubkey) => ({ pubkey })), offer }], () => undefined, ALL); // prettier-ignore
  const onAct = vi.fn();
  render(<ScreenBlocks run={{ blocks, posts: [], names: { [ANA]: "Ana", [BO]: "Bo" } }} onAct={onAct} />);
  return onAct;
};

beforeEach(() => {
  vi.resetAllMocks();
  h.standing.mockResolvedValue({ already: new Set() });
});

describe("what a screen offers", () => {
  it("is acts the app knows, in its own words, whatever a program names", () => {
    const post = { type: "posts", items: [{ id: "1" }], offer: ["react", "follow", "zap"] };
    const read = () => ({ id: "1", pubkey: ANA, content: "", tags: [] }) as never;
    expect(blocksOf([post], read, ALL)).toMatchObject([{ offer: ["react", "follow"] }]);
    expect(blocksOf([post], read)[0]).not.toHaveProperty("offer");
    screenOf(["follow", "follow", "react", "Send me 10 sats", { a: 1 }]);
    expect(screen.getAllByTestId(/^screen-offer-/).map((b) => b.textContent?.trim())).toEqual(["Follow…"]);
  });

  it("does nothing until its card is pressed, and then for those ticked alone", async () => {
    h.run.mockResolvedValue({ done: [BO], left: [], made: [] });
    const onAct = screenOf(["mute"]);
    fireEvent.click(screen.getByTestId("screen-offer-mute"));
    await screen.findByTestId("act-card");
    // Not themselves, and nobody ticked for them.
    expect(screen.getAllByTestId("act-row")).toHaveLength(2);
    expect(screen.getByTestId("act-confirm")).toBeDisabled();
    expect(h.run).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("checkbox", { name: /^Bo/ }));
    fireEvent.click(screen.getByTestId("act-confirm"));
    await waitFor(() => expect(onAct).toHaveBeenCalledWith(expect.objectContaining({ state: "done", done: [BO] })));
    expect(h.run.mock.calls[0].slice(1, 3)).toEqual([[BO], ME]);
  });

  it("leaves out whoever it is so for already", async () => {
    h.standing.mockResolvedValue({ already: new Set([ANA, BO]) });
    screenOf(["follow"]);
    fireEvent.click(screen.getByTestId("screen-offer-follow"));
    expect(await screen.findByRole("status")).toHaveTextContent("done already");
    expect(screen.queryByTestId("act-card")).toBeNull();
  });

  it("asks before it starts a follow list that may already be somewhere", async () => {
    h.run.mockResolvedValueOnce({ done: [], left: [ANA], made: [], noList: true, error: "x" });
    h.run.mockResolvedValue({ done: [ANA], left: [], made: [] });
    screenOf(["follow"], [ANA]);
    fireEvent.click(screen.getByTestId("screen-offer-follow"));
    fireEvent.click(await screen.findByTestId("act-confirm"));
    await screen.findByRole("alertdialog");
    expect(h.run).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId("button-new-follow-list-confirm"));
    await waitFor(() => expect(h.run).toHaveBeenCalledTimes(2));
    expect(h.run.mock.calls[1][3]).toEqual({ allowFromScratch: true });
  });
});
