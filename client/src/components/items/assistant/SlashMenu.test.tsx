/** The / menu of the chat's message box (useSlashMenu): what it finds, and what its keys do. */
import { describe, expect, it } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { renderWithProviders } from "@/test/utils";
import { SlashMenu, useSlashMenu } from "./SlashMenu";

// jsdom scrolls nothing.
Element.prototype.scrollIntoView ??= () => {};

const ITEMS = [
  { slash: "post", title: "Post", hint: "A short public note", starts: "Write a post about " },
  { slash: "reply", title: "Reply", hint: "Answer someone's post", starts: "Reply to " },
  { slash: "search", title: "Search", hint: "Find posts and people", starts: "Search Nostr for " },
];

function Box() {
  const [said, setSaid] = useState("");
  const slash = useSlashMenu(ITEMS, said, setSaid);
  return (
    <>
      <SlashMenu menu={slash} />
      <textarea
        aria-label="box"
        value={said}
        onChange={(e) => slash.type(e.target.value)}
        onKeyDown={(e) => void slash.key(e)}
        {...slash.box}
      />
    </>
  );
}
const show = () => {
  renderWithProviders(<Box />);
  return { user: userEvent.setup(), box: screen.getByLabelText("box") };
};
const titles = () => screen.queryAllByRole("option").map((o) => o.getAttribute("data-slash"));

describe("the / menu", () => {
  it("lists what can be done at a /, and narrows as a name is typed", async () => {
    const { user, box } = show();
    expect(screen.queryByRole("listbox")).toBeNull();
    await user.type(box, "/");
    expect(titles()).toEqual(["post", "reply", "search"]);
    await user.type(box, "re");
    expect(titles()).toEqual(["reply"]);
    await user.type(box, "zz");
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(screen.getByTestId("assistant-slash-none")).toBeInTheDocument();
  });

  it("puts the picked one's words in the box, by key or by press", async () => {
    const { user, box } = show();
    await user.type(box, "/{ArrowDown}");
    expect(box).toHaveAttribute("aria-activedescendant", screen.getAllByRole("option")[1].id);
    await user.keyboard("{Enter}");
    expect(box).toHaveValue("Reply to ");
    await user.clear(box);
    await user.type(box, "/");
    await user.click(screen.getByText("Search"));
    expect(box).toHaveValue("Search Nostr for ");
  });

  it("takes a whole name and a space as picking it", async () => {
    const { user, box } = show();
    await user.type(box, "/post trams");
    expect(box).toHaveValue("Write a post about trams");
  });

  it("goes at Escape, and is no part of a sentence with a / in it", async () => {
    const { user, box } = show();
    await user.type(box, "/po{Escape}");
    expect(box).toHaveValue("");
    await user.type(box, "and/or");
    expect(screen.queryByRole("listbox")).toBeNull();
  });
});
