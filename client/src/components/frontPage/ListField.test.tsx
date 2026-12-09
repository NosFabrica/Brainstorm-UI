import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { ListField } from "./ListField";

const show = (items: string[], props: Partial<Parameters<typeof ListField>[0]> = {}) => {
  const onChange = vi.fn();
  render(<ListField label="Teams" items={items} onChange={onChange} placeholder="A team you follow" {...props} />);
  return onChange;
};
const add = (text: string) => {
  fireEvent.change(screen.getByRole("textbox", { name: "Teams" }), { target: { value: text } });
  fireEvent.click(screen.getByRole("button", { name: "Add" }));
};

describe("ListField (a reader's teams or topics)", () => {
  it("lists what it holds, says how many of five, and adds what is typed", () => {
    const onChange = show(["Chicago Bulls"]);
    expect(within(screen.getByRole("list", { name: "Teams" })).getAllByRole("listitem")).toHaveLength(1);
    expect(screen.getByTestId("list-field-count")).toHaveTextContent("1 of 5");
    expect(screen.getByRole("button", { name: "Add" })).toBeDisabled();
    add("  Chicago Cubs ");
    expect(onChange).toHaveBeenCalledWith(["Chicago Bulls", "Chicago Cubs"]);
    // The field is ready for the next one.
    expect(screen.getByRole("textbox", { name: "Teams" })).toHaveValue("");
  });

  it("removes one by its own button", () => {
    const onChange = show(["Chicago Bulls", "Chicago Cubs"]);
    fireEvent.click(screen.getByRole("button", { name: "Remove Chicago Bulls" }));
    expect(onChange).toHaveBeenCalledWith(["Chicago Cubs"]);
  });

  it("doesn't add one it already holds, whatever its case", () => {
    const onChange = show(["Jazz"]);
    add("jazz");
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole("textbox", { name: "Teams" })).toHaveValue("");
  });

  it("at five, takes no more", () => {
    show(["A", "B", "C", "D", "E"]);
    expect(screen.queryByRole("textbox", { name: "Teams" })).toBeNull();
    expect(screen.getByTestId("list-field-count")).toHaveTextContent("5 of 5");
  });

  it("offers ideas it doesn't hold yet, and adds one at a press", () => {
    const onChange = show(["Jazz"], { ideas: ["Jazz", "Space", "Food"] });
    const ideas = screen.getByRole("group", { name: "Ideas" });
    expect(
      within(ideas)
        .getAllByRole("button")
        .map((b) => b.textContent),
    ).toEqual(["Space", "Food"]);
    fireEvent.click(within(ideas).getByRole("button", { name: "Space" }));
    expect(onChange).toHaveBeenCalledWith(["Jazz", "Space"]);
  });

  it("holds still while disabled", () => {
    show(["Jazz"], { disabled: true, ideas: ["Space"] });
    expect(screen.getByRole("textbox", { name: "Teams" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Remove Jazz" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Space" })).toBeDisabled();
  });
});
