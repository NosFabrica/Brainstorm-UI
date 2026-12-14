import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MakeItYours } from "./MakeItYours";

const checked = vi.hoisted(() => vi.fn());
const offered = vi.hoisted(() => ({
  suggest: undefined as ((text: string) => { name: string; line?: string }[]) | undefined,
  listed: undefined as ((name: string) => boolean) | undefined,
}));
vi.mock("@/hooks/useTeamSuggestions", () => ({
  useTeamSuggestions: () => offered.suggest,
  useTeamListed: () => offered.listed,
}));
vi.mock("@/services/interestCheck", () => ({ checkReaderInterest: (...args: unknown[]) => checked(...args) }));

const saved = {
  name: "The Daily Me",
  motto: "",
  teams: ["Chicago Bulls"],
  topics: ["Jazz"],
  keptPrivate: [] as ("teams" | "topics")[],
};
const show = (props: Partial<Parameters<typeof MakeItYours>[0]> = {}) => {
  const onSave = vi.fn();
  const view = render(
    <MakeItYours {...saved} schedule="readable" saving={false} error={null} onSave={onSave} {...props} />,
  );
  return { onSave, view };
};
const save = () => screen.getByRole("button", { name: "Save" });

describe("MakeItYours (the Your paper panel: name, teams, topics)", () => {
  it("shows what the schedule holds, and says which prints use it", () => {
    show();
    expect(screen.getByRole("textbox", { name: "Paper's name" })).toHaveValue("The Daily Me");
    expect(screen.getByRole("button", { name: "Remove Chicago Bulls" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Remove Jazz" })).toBeInTheDocument();
    expect(screen.getByTestId("front-page-yours-note")).toHaveTextContent(
      "Papers you print here use these: your name and tagline on the paper, and what the people you trust said about your topics and teams. A private section is left out of the paper you publish, from the next one, and is read on this device only. Your Assistant and Amethyst don't use these yet.",
    );
    // Nothing changed: nothing to save.
    expect(save()).toBeDisabled();
  });

  it("saves every change in one go, only when asked", () => {
    const { onSave } = show();
    fireEvent.change(screen.getByRole("textbox", { name: "Paper's name" }), { target: { value: " The Morning Me " } });
    fireEvent.change(screen.getByRole("textbox", { name: "Teams" }), { target: { value: "Chicago Cubs" } });
    fireEvent.submit(screen.getByRole("textbox", { name: "Teams" }).closest("form")!);
    fireEvent.click(screen.getByRole("button", { name: "Remove Jazz" }));
    expect(onSave).not.toHaveBeenCalled();
    fireEvent.click(save());
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave).toHaveBeenCalledWith({
      name: "The Morning Me",
      motto: "",
      teams: ["Chicago Bulls", "Chicago Cubs"],
      topics: [],
      keptPrivate: [],
    });
  });

  it("the line under the name is the reader's to write, and the nameplate shows both as they will print", () => {
    const { onSave } = show();
    const plate = screen.getByTestId("front-page-nameplate");
    expect(plate).toHaveTextContent("The Daily Me");
    expect(plate).toHaveTextContent("Your paper writes its own line");
    fireEvent.change(screen.getByRole("textbox", { name: "Tagline" }), {
      target: { value: "  News from the people I trust " },
    });
    expect(plate).toHaveTextContent("News from the people I trust");
    expect(plate).not.toHaveTextContent("writes its own line");
    fireEvent.click(save());
    expect(onSave).toHaveBeenCalledWith({ ...saved, motto: "News from the people I trust" });
  });

  it("with no name of its own the nameplate shows the standing one", () => {
    show({ name: "" });
    expect(screen.getByTestId("front-page-nameplate")).toHaveTextContent("The Nostr Observer");
  });

  it("a change put back is nothing to save", () => {
    show();
    const name = screen.getByRole("textbox", { name: "Paper's name" });
    fireEvent.change(name, { target: { value: "Other" } });
    expect(save()).toBeEnabled();
    fireEvent.change(name, { target: { value: "The Daily Me  " } });
    expect(save()).toBeDisabled();
  });

  it("holds while it saves, says when the schedule didn't take it, and follows what the schedule then holds", () => {
    const { view } = show({ saving: true });
    expect(screen.getByRole("textbox", { name: "Paper's name" })).toBeDisabled();
    expect(screen.getByTestId("front-page-yours-saving")).toBeInTheDocument();
    view.rerender(
      <MakeItYours {...saved} schedule="readable" saving={false} error="No relay took it." onSave={vi.fn()} />,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("Not saved: No relay took it.");
    view.rerender(
      <MakeItYours
        {...saved}
        name="Renamed elsewhere"
        schedule="readable"
        saving={false}
        error={null}
        onSave={vi.fn()}
      />,
    );
    expect(screen.getByRole("textbox", { name: "Paper's name" })).toHaveValue("Renamed elsewhere");
  });

  it("with the schedule locked, says what is behind the lock and unlocks from here", () => {
    const onUnlock = vi.fn();
    const { view } = show({ schedule: "locked", onUnlock });
    expect(screen.getByTestId("front-page-yours-locked")).toHaveTextContent(
      "Your paper's name, teams and topics are locked with your schedule.",
    );
    expect(screen.queryByRole("textbox", { name: "Paper's name" })).toBeNull();
    const unlock = screen.getByRole("button", { name: "Unlock to edit your paper's name, teams and topics" });
    expect(unlock).toHaveTextContent("Unlock to edit");
    fireEvent.click(unlock);
    expect(onUnlock).toHaveBeenCalledTimes(1);
    view.rerender(<MakeItYours {...saved} schedule="unknown" saving={false} error={null} onSave={vi.fn()} />);
    expect(screen.queryByRole("textbox", { name: "Paper's name" })).toBeNull();
    expect(screen.getByTestId("front-page-yours-unknown")).toBeInTheDocument();
  });

  it("checks each team and topic through the reader's own lens, and warns about one nobody wrote about", async () => {
    checked
      .mockReset()
      .mockImplementation(async (_reader: string, name: string) =>
        name === "Jazz" ? { state: "found", posts: 30 } : { state: "quiet" },
      );
    show({ reader: "a".repeat(64) });
    expect(await screen.findByText("30 posts")).toBeInTheDocument();
    expect(await screen.findByTestId("list-field-quiet")).toHaveTextContent(
      "Nothing about Chicago Bulls from the people you trust this week.",
    );
    expect(checked.mock.calls.map((c) => [c[0], c[1]])).toEqual([
      ["a".repeat(64), "Chicago Bulls"],
      ["a".repeat(64), "Jazz"],
    ]);
  });

  it("checks nothing while it isn't told whose paper it is", () => {
    checked.mockReset();
    show();
    expect(checked).not.toHaveBeenCalled();
  });

  it("does not question the spelling of a quiet team the Sports Teams list holds, only of a topic", async () => {
    checked.mockReset().mockResolvedValue({ state: "quiet" });
    offered.listed = () => true;
    try {
      show({ reader: "a".repeat(64) });
      const [teams, topics] = await screen.findAllByTestId("list-field-quiet");
      expect(teams.textContent).toBe(
        "Nothing about Chicago Bulls from the people you trust this week. Keep it if it has only been quiet.",
      );
      expect(topics).toHaveTextContent("Nothing about Jazz from the people you trust this week. Check the spelling,");
    } finally {
      offered.listed = undefined;
    }
  });

  it("offers teams from the Sports Teams list as the reader types one, and never for a topic", () => {
    offered.suggest = (text) => (text ? [{ name: "Borussia Dortmund", line: "Football · Germany" }] : []);
    try {
      const { onSave } = show();
      fireEvent.change(screen.getByRole("textbox", { name: "Topics" }), { target: { value: "bor" } });
      expect(screen.queryByRole("group", { name: "Suggestions" })).toBeNull();
      fireEvent.change(screen.getByRole("textbox", { name: "Teams" }), { target: { value: "bor" } });
      fireEvent.click(within(screen.getByRole("group", { name: "Suggestions" })).getByRole("button"));
      fireEvent.click(save());
      expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ teams: ["Chicago Bulls", "Borussia Dortmund"] }));
    } finally {
      offered.suggest = undefined;
    }
  });
});
