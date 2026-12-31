/** The / menu of the chat's message box (useSlashMenu): what it finds, and what its keys do. */
import { describe, expect, it } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { renderWithProviders } from "@/test/utils";
import { INSTRUCTIONS, slashMenu, type SlashItem } from "@/lib/assistant/instructions/registry";
import { SlashButton, SlashMenu, useSlashMenu } from "./SlashMenu";

// jsdom scrolls nothing.
Element.prototype.scrollIntoView ??= () => {};

const ITEMS = [
  { slash: "post", title: "Post", hint: "A short public note", prompt: "What is it about?" },
  { slash: "reply", title: "Reply", hint: "Answer someone's post", prompt: "Say what you want to answer" },
  { slash: "search", title: "Search", hint: "Find posts and people", prompt: "What are you looking for?" },
];

function Box({ items = ITEMS }: { items?: SlashItem[] }) {
  const [said, setSaid] = useState("");
  const [picked, setPicked] = useState("");
  const slash = useSlashMenu(items, said, setSaid, (item) => setPicked(item.slash));
  return (
    <>
      <output>{picked}</output>
      <SlashMenu menu={slash} />
      <SlashButton menu={slash} />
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
const show = (items?: SlashItem[]) => {
  renderWithProviders(<Box items={items} />);
  return { user: userEvent.setup(), box: screen.getByLabelText("box") };
};
const pickedIs = (slash: string) => expect(screen.getByRole("status")).toHaveTextContent(slash);
const titles = () => screen.queryAllByRole("option").map((o) => o.getAttribute("data-slash"));

/** What is drawn beside each, by its name in the menu. */
const pictures = () =>
  new Map(screen.getAllByRole("option").map((o) => [o.getAttribute("data-slash"), o.querySelector("svg")!.innerHTML]));

describe("the / menu", () => {
  it("has a picture of its own for every skill there is", async () => {
    // Every skill with a line in the menu, and one that has been given no picture.
    const every = slashMenu(new Set(INSTRUCTIONS.flatMap((i) => i.tools)));
    const { user, box } = show([...every, { slash: "new", title: "New", hint: "Added later", prompt: "What?" }]);
    await user.type(box, "/");
    const drawn = pictures();
    expect(drawn.size).toBe(every.length + 1);
    const alike = [...drawn].filter(([slash, picture]) =>
      [...drawn].some(([other, theirs]) => other !== slash && theirs === picture),
    );
    expect(alike.map(([slash]) => slash)).toEqual([]);
    // A sparkle says nothing of what a thing does, on the one with no picture of its own either.
    expect(document.querySelector(".lucide-sparkles")).toBeNull();
  });

  it("draws following as the Follow button does, and trending as a chart", async () => {
    const { user, box } = show(slashMenu(new Set(INSTRUCTIONS.flatMap((i) => i.tools))));
    await user.type(box, "/");
    const row = (slash: string) => screen.getAllByRole("option").find((o) => o.dataset.slash === slash)!;
    expect(row("follow").querySelector(".lucide-user-plus")).not.toBeNull();
    expect(row("trending").querySelector(".lucide-chart-column")).not.toBeNull();
  });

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

  it("picks by key or by press, and leaves nothing of the / in the box", async () => {
    const { user, box } = show();
    await user.type(box, "/{ArrowDown}");
    expect(box).toHaveAttribute("aria-activedescendant", screen.getAllByRole("option")[1].id);
    await user.keyboard("{Enter}");
    pickedIs("reply");
    expect(box).toHaveValue("");
    await user.type(box, "/");
    await user.click(screen.getByText("Search"));
    pickedIs("search");
    expect(box).toHaveValue("");
  });

  it("has one row picked out, the last the keys or the mouse went to", async () => {
    const { user, box } = show();
    const picked = () =>
      screen
        .getAllByRole("option")
        .filter((o) => o.getAttribute("aria-selected") === "true")
        .map((o) => o.getAttribute("data-slash"));
    await user.type(box, "/");
    await user.hover(screen.getByText("Search"));
    expect(picked()).toEqual(["search"]);
    // The colour is the picked row's alone: none of its own for the one under the mouse.
    for (const row of screen.getAllByRole("option")) expect(row.className).not.toMatch(/hover:/);
    await user.keyboard("{ArrowUp}");
    expect(picked()).toEqual(["reply"]);
    await user.keyboard("{Enter}");
    pickedIs("reply");
  });

  it("takes a whole name and a space as picking it", async () => {
    const { user, box } = show();
    await user.type(box, "/post trams");
    pickedIs("post");
    expect(box).toHaveValue("trams");
  });

  it("goes at Escape, and is no part of a sentence with a / in it", async () => {
    const { user, box } = show();
    await user.type(box, "/po{Escape}");
    expect(box).toHaveValue("");
    await user.type(box, "and/or");
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("opens at the + too, for whoever wouldn't think to type a /, and goes at a second press", async () => {
    const { user } = show();
    const plus = screen.getByRole("button", { name: "What I can do" });
    expect(plus).toHaveAttribute("aria-expanded", "false");
    await user.click(plus);
    expect(titles()).toEqual(["post", "reply", "search"]);
    expect(plus).toHaveAttribute("aria-expanded", "true");
    await user.click(plus);
    expect(titles()).toEqual([]);
    await user.click(plus);
    await user.click(screen.getByText("Reply"));
    pickedIs("reply");
    expect(titles()).toEqual([]);
  });

  it("keeps what was typed when the + is pressed: it goes with what is picked", async () => {
    const { user, box } = show();
    await user.type(box, "the night tram");
    await user.click(screen.getByRole("button", { name: "What I can do" }));
    expect(box).toHaveValue("the night tram");
    await user.click(screen.getByText("Post"));
    pickedIs("post");
    expect(box).toHaveValue("the night tram");
  });

  it("goes when the person types on, with nothing they typed lost", async () => {
    const { user, box } = show();
    await user.click(screen.getByRole("button", { name: "What I can do" }));
    await user.type(box, "hello");
    expect(titles()).toEqual([]);
    expect(box).toHaveValue("hello");
    await user.click(screen.getByRole("button", { name: "What I can do" }));
    await user.type(box, "{Escape}");
    expect(titles()).toEqual([]);
    expect(box).toHaveValue("hello");
  });
});
