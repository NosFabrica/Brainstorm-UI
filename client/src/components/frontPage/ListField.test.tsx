import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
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

  describe("with a check (what a print would find for each)", () => {
    const answers: Record<string, unknown> = {
      "Chicago Bulls": { state: "found", posts: 12 },
      "Chicago Bul": { state: "quiet" },
      "Borussia Dortmund": { state: "quiet" },
      "!!!": { state: "unsearchable" },
      Jazz: { state: "unknown" },
    };
    const check = () => vi.fn(async (name: string) => answers[name] as never);
    const item = (name: string) =>
      within(screen.getByRole("list", { name: "Teams" }))
        .getAllByRole("listitem")
        .find((li) => li.textContent?.includes(name))!;

    it("says how many posts the people the reader trusts wrote about one this week", async () => {
      const asked = check();
      show(["Chicago Bulls"], { check: asked });
      await waitFor(() => expect(item("Chicago Bulls")).toHaveTextContent("12 posts this week"));
      expect(asked).toHaveBeenCalledTimes(1);
      expect(asked.mock.calls[0][0]).toBe("Chicago Bulls");
      expect(screen.queryByTestId("list-field-quiet")).toBeNull();
    });

    it("warns about one nobody wrote about, without refusing it", async () => {
      const onChange = show(["Chicago Bul"], { check: check() });
      const warning = await screen.findByTestId("list-field-quiet");
      expect(warning).toHaveTextContent(
        "Nothing about Chicago Bul from the people you trust this week. Check the spelling, or keep it if it's just been quiet.",
      );
      // It stays in the list: the reader decides.
      expect(item("Chicago Bul")).toBeInTheDocument();
      expect(onChange).not.toHaveBeenCalled();
    });

    it("does not question the spelling of a quiet one the list holds", async () => {
      show(["Borussia Dortmund", "Chicago Bul"], {
        check: check(),
        listed: (name) => name === "Borussia Dortmund",
      });
      const said = () => within(screen.getByTestId("list-field-quiet")).getAllByRole("listitem");
      await waitFor(() => expect(said()).toHaveLength(2));
      const warnings = said();
      expect(warnings[0].textContent).toBe(
        "Nothing about Borussia Dortmund from the people you trust this week. Keep it if it's just been quiet.",
      );
      // One the reader typed themselves can still be a slip.
      expect(warnings[1]).toHaveTextContent("Check the spelling, or keep it if it's just been quiet.");
    });

    it("says when a name has nothing a paper can search for", async () => {
      show(["!!!"], { check: check() });
      expect(await screen.findByTestId("list-field-quiet")).toHaveTextContent(
        "!!! isn't something we can search for, so your paper leaves it out.",
      );
    });

    it("says nothing when the check couldn't be made", async () => {
      const asked = check();
      show(["Jazz"], { check: asked });
      await waitFor(() => expect(asked).toHaveBeenCalled());
      await waitFor(() => expect(item("Jazz")).not.toHaveTextContent("Checking"));
      expect(item("Jazz")).toHaveTextContent(/^Jazz$/);
      expect(screen.queryByTestId("list-field-quiet")).toBeNull();
    });

    it("checks one as it is added, and each only once", async () => {
      const asked = check();
      const { rerender } = render(
        <ListField label="Teams" items={["Chicago Bulls"]} onChange={() => {}} placeholder="A team" check={asked} />,
      );
      await waitFor(() => expect(asked).toHaveBeenCalledTimes(1));
      rerender(
        <ListField
          label="Teams"
          items={["Chicago Bulls", "Chicago Bul"]}
          onChange={() => {}}
          placeholder="A team"
          check={asked}
        />,
      );
      await screen.findByTestId("list-field-quiet");
      expect(asked.mock.calls.map((c) => c[0])).toEqual(["Chicago Bulls", "Chicago Bul"]);
    });
  });

  it("suggests what matches as the reader types, and adds the one they press by its name", () => {
    const suggest = (text: string) =>
      text.toLowerCase().startsWith("bor") ? [{ name: "Borussia Dortmund", line: "Football · Germany" }] : [];
    const onChange = show(["Jazz"], { suggest });
    expect(screen.queryByRole("group", { name: "Suggestions" })).toBeNull();
    fireEvent.change(screen.getByRole("textbox", { name: "Teams" }), { target: { value: "Bor" } });
    const offered = screen.getByRole("group", { name: "Suggestions" });
    expect(within(offered).getByRole("button", { name: /Borussia Dortmund/ })).toHaveTextContent("Football · Germany");
    fireEvent.click(within(offered).getByRole("button", { name: /Borussia Dortmund/ }));
    expect(onChange).toHaveBeenCalledWith(["Jazz", "Borussia Dortmund"]);
    expect(screen.getByRole("textbox", { name: "Teams" })).toHaveValue("");
  });

  it("doesn't suggest one it already holds", () => {
    const suggest = () => [{ name: "Borussia Dortmund" }, { name: "Borussia Mönchengladbach" }];
    show(["borussia dortmund"], { suggest });
    fireEvent.change(screen.getByRole("textbox", { name: "Teams" }), { target: { value: "Bor" } });
    const offered = within(screen.getByRole("group", { name: "Suggestions" })).getAllByRole("button");
    expect(offered.map((b) => b.textContent)).toEqual(["Borussia Mönchengladbach"]);
  });

  it("adds a suggestion by what it says it adds, and never offers one whose addition it holds", () => {
    const suggest = () => [
      { name: "Manchester United F.C.", adds: "Manchester United" },
      { name: "Manchester City F.C.", adds: "Manchester City" },
    ];
    const onChange = show(["manchester city"], { suggest });
    fireEvent.change(screen.getByRole("textbox", { name: "Teams" }), { target: { value: "man" } });
    const offered = within(screen.getByRole("group", { name: "Suggestions" })).getAllByRole("button");
    expect(offered.map((b) => b.textContent)).toEqual(["Manchester United F.C."]);
    fireEvent.click(offered[0]);
    expect(onChange).toHaveBeenCalledWith(["manchester city", "Manchester United"]);
  });

  it("reaches the suggestions from the field with the arrow keys, and comes back to it", () => {
    const suggest = () => [{ name: "Borussia Dortmund" }, { name: "Borussia Mönchengladbach" }];
    show([], { suggest });
    const field = screen.getByRole("textbox", { name: "Teams" });
    fireEvent.change(field, { target: { value: "bor" } });
    field.focus();
    const [first, second] = within(screen.getByRole("group", { name: "Suggestions" })).getAllByRole("button");
    fireEvent.keyDown(field, { key: "ArrowDown" });
    expect(first).toHaveFocus();
    fireEvent.keyDown(first, { key: "ArrowDown" });
    expect(second).toHaveFocus();
    // The last one is the end of the list.
    fireEvent.keyDown(second, { key: "ArrowDown" });
    expect(second).toHaveFocus();
    fireEvent.keyDown(second, { key: "ArrowUp" });
    expect(first).toHaveFocus();
    fireEvent.keyDown(first, { key: "ArrowUp" });
    expect(field).toHaveFocus();
    fireEvent.keyDown(field, { key: "ArrowDown" });
    fireEvent.keyDown(first, { key: "Escape" });
    expect(field).toHaveFocus();
  });

  it("after a suggestion is pressed, the field is ready for the next one", () => {
    const suggest = (text: string) => (text ? [{ name: "Borussia Dortmund" }] : []);
    show([], { suggest });
    const field = screen.getByRole("textbox", { name: "Teams" });
    fireEvent.change(field, { target: { value: "bor" } });
    const offered = within(screen.getByRole("group", { name: "Suggestions" })).getByRole("button");
    offered.focus();
    fireEvent.click(offered);
    expect(field).toHaveValue("");
    expect(field).toHaveFocus();
  });

  it("with a rule for what it takes: adds what the rule makes of the text, and says so when it takes nothing", () => {
    const onChange = vi.fn();
    const accept = (text: string) => (text.includes(".") ? text.toLowerCase() : null);
    render(
      <ListField
        label="Outlets"
        items={[]}
        onChange={onChange}
        placeholder="An outlet"
        accept={accept}
        refusal="Pick an outlet, or type a site's address."
      />,
    );
    const field = screen.getByRole("textbox", { name: "Outlets" });
    fireEvent.change(field, { target: { value: "guardian" } });
    fireEvent.submit(field.closest("form")!);
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent("Pick an outlet, or type a site's address.");
    // What was typed is still there to mend, and mending it takes the message away.
    expect(field).toHaveValue("guardian");
    fireEvent.change(field, { target: { value: "TheGuardian.com" } });
    expect(screen.queryByRole("alert")).toBeNull();
    fireEvent.submit(field.closest("form")!);
    expect(onChange).toHaveBeenCalledWith(["theguardian.com"]);
  });
});
