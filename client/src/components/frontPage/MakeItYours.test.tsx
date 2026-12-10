import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MakeItYours } from "./MakeItYours";

const saved = {
  name: "The Daily Me",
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
      "Papers you print here use these: your name on the paper, and what the people you trust said about your topics and teams. A private section is left out of the paper you publish, from the next one, and is read on this device only. Your Assistant and Amethyst don't use these yet.",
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
      teams: ["Chicago Bulls", "Chicago Cubs"],
      topics: [],
      keptPrivate: [],
    });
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
});
