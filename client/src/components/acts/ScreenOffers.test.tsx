/** What a screen offers doing to what it found: from a program's blocks to what is signed (docs/adr/0017). */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

const ME = "f".repeat(64);
const [ANA, BO] = ["a", "b"].map((c) => c.repeat(64));
const h = vi.hoisted(() => ({ run: vi.fn(), undo: vi.fn(), standing: vi.fn(), recover: vi.fn() }));
vi.mock("@/services/assistant/actions", () => ({ runAct: h.run, undoAct: h.undo, standingOf: h.standing }));
vi.mock("@/services/socialActions", () => ({ recoverFollowListFromRelay: h.recover }));
vi.mock("@/accounts/display", () => ({ activePubkey: () => ME }));
vi.mock("@/hooks/useLiveProfile", () => ({ useLiveProfiles: () => new Map() }));
vi.mock("@/components/share/ShareNoteCard", () => ({ ShareNoteCard: () => null }));

import { blocksOf, type Block } from "@/lib/assistant/screens/view";
import type { Does } from "@/lib/assistant/actions/act";
import { usePageActs } from "@/components/acts/usePageActs";
import { ScreenPane } from "@/components/screens/ScreenPane";

const ALL: Does[] = ["follow", "unfollow", "mute", "unmute", "report", "react"];
let screens = 0;
function Page({ id, blocks, at = 1 }: { id: string; blocks: Block[]; at?: number }) {
  const { acts, dialog } = usePageActs(ME, id);
  const run = { blocks, controls: [], posts: [], names: { [ANA]: "Ana", [BO]: "Bo" }, logs: [], at };
  return (
    <>
      <ScreenPane me={ME} screen={{ id, title: "t", code: "", values: {} }} run={run} onRan={() => {}} acts={acts} />
      {dialog}
    </>
  );
}
const screenOf = (offer: unknown, people = [ANA, BO, ME]) => {
  const blocks = blocksOf([{ type: "people", items: people.map((pubkey) => ({ pubkey })), offer }], () => undefined, ALL); // prettier-ignore
  const id = `s${screens++}`;
  return { id, blocks, ...render(<Page id={id} blocks={blocks} />) };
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
    screenOf(["mute"]);
    fireEvent.click(screen.getByTestId("screen-offer-mute"));
    await screen.findByTestId("act-card");
    // Not themselves, and nobody ticked for them.
    expect(screen.getAllByTestId("act-row")).toHaveLength(2);
    expect(screen.getByTestId("act-confirm")).toBeDisabled();
    expect(h.run).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("checkbox", { name: /^Bo/ }));
    fireEvent.click(screen.getByTestId("act-confirm"));
    await waitFor(() => expect(screen.getByTestId("act-card")).toHaveAttribute("data-state", "done"));
    expect(screen.getAllByTestId("act-row")).toHaveLength(1);
    expect(h.run.mock.calls[0].slice(1, 3)).toEqual([[BO], ME]);
  });

  it("leaves out whoever it is so for already", async () => {
    h.standing.mockResolvedValue({ already: new Set([ANA, BO]) });
    screenOf(["follow"]);
    fireEvent.click(screen.getByTestId("screen-offer-follow"));
    expect(await screen.findByRole("status")).toHaveTextContent("already done");
    expect(screen.queryByTestId("act-card")).toBeNull();
  });

  it("says who isn't listed and why, and takes nobody left for no more than it is", async () => {
    h.standing.mockResolvedValue({ already: new Set(), unseen: new Set([ANA, BO]) });
    screenOf(["unmute"]);
    fireEvent.click(screen.getByTestId("screen-offer-unmute"));
    expect(await screen.findByRole("status")).toHaveTextContent("2 may be on the private part of your mute list");
    expect(screen.getByRole("status")).not.toHaveTextContent("already done");
    h.standing.mockResolvedValue({ already: new Set([ANA]) });
    fireEvent.click(screen.getByTestId("screen-offer-unmute"));
    await screen.findByTestId("act-card");
    expect(screen.getByRole("status")).toHaveTextContent("Not listed: 1 is done already");
  });

  it("asks nothing of a relay where only they are here", async () => {
    screenOf(["follow"], [ME]);
    fireEvent.click(screen.getByTestId("screen-offer-follow"));
    expect(await screen.findByRole("status")).toHaveTextContent("you're the only person here");
    expect(h.standing).not.toHaveBeenCalled();
  });

  it("keeps what was done to undo, closed, run again or left and come back to", async () => {
    h.run.mockResolvedValue({ done: [ANA], left: [], made: [] });
    const { id, blocks, rerender, unmount } = screenOf(["mute"], [ANA]);
    fireEvent.click(screen.getByTestId("screen-offer-mute"));
    fireEvent.click(await screen.findByTestId("act-confirm"));
    await screen.findByTestId("act-undo");
    expect(screen.queryByTestId("screen-acts")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(within(screen.getByTestId("screen-acts")).getByTestId("act-undo")).toBeInTheDocument();
    rerender(<Page id={id} blocks={blocks} at={2} />);
    expect(screen.getAllByTestId("act-undo")).toHaveLength(1);
    unmount();
    render(<Page id={id} blocks={blocks} />);
    h.undo.mockResolvedValue({ done: [], left: [ANA], made: [], error: "No relay took it" });
    fireEvent.click(screen.getByTestId("act-undo"));
    expect(await screen.findByText("Not undone. No relay took it")).toBeInTheDocument();
    h.undo.mockResolvedValue({ done: [ANA], left: [], made: [] });
    fireEvent.click(screen.getByTestId("act-undo"));
    await waitFor(() => expect(screen.queryByTestId("screen-acts")).toBeNull());
  });

  it("holds one still being signed as the screen is run again", async () => {
    let signed = (_: object) => {};
    h.run.mockReturnValue(new Promise((r) => (signed = r)));
    const { id, blocks, rerender } = screenOf(["mute"], [ANA]);
    fireEvent.click(screen.getByTestId("screen-offer-mute"));
    fireEvent.click(await screen.findByTestId("act-confirm"));
    rerender(<Page id={id} blocks={blocks} at={2} />);
    expect(screen.getByTestId("screen-offer-mute")).toBeDisabled();
    await act(async () => signed({ done: [ANA], left: [], made: [] }));
    expect(within(screen.getByTestId("screen-acts")).getByTestId("act-undo")).toBeInTheDocument();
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
