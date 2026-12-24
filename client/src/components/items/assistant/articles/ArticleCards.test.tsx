// @vitest-environment jsdom
/** An article in the chat: what it could be, to choose from, and the draft with the way to it. */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { newArticle } from "@/lib/articles/article";
import { keepArticle } from "@/lib/articles/drafts";
import { ArticleCard, PlanCard } from "./ArticleCards";

const me = "a".repeat(64);
const entry = { kind: "article", id: "one", title: "Night trams", did: "drafted" } as const;
const link = (name: RegExp) => screen.queryByRole("link", { name })?.getAttribute("href");

beforeEach(() => localStorage.clear());
afterEach(cleanup);

it("says the angle picked, and no longer once something was said after it", () => {
  const onSay = vi.fn();
  const plan = { angles: [{ name: "The walk home", about: "A city at 1 am" }] };
  const page = render(<PlanCard plan={plan} live onSay={onSay} onBegin={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: /walk home/ }));
  expect(onSay).toHaveBeenCalledWith("The walk home: A city at 1 am");
  page.rerender(<PlanCard plan={plan} live={false} onSay={onSay} onBegin={vi.fn()} />);
  expect(screen.getByRole<HTMLButtonElement>("button").disabled).toBe(true);
});

it("hands an outline over to be drafted, or to its writer", () => {
  const [onSay, onBegin] = [vi.fn(), vi.fn()];
  const plan = { title: "Night trams", outline: ["The tram I miss"] };
  render(<PlanCard plan={plan} live onSay={onSay} onBegin={onBegin} />);
  fireEvent.click(screen.getByRole("button", { name: "Draft it" }));
  fireEvent.click(screen.getByRole("button", { name: "I'll write it" }));
  expect(onSay).toHaveBeenCalledOnce();
  expect(onBegin).toHaveBeenCalledWith(plan);
});

it("opens the draft to write on or to publish, and says when it is gone", () => {
  const card = <ArticleCard me={me} entry={entry} onOpen={vi.fn()} />;
  const page = render(card);
  expect(screen.getByText(/No longer a draft/)).toBeTruthy();
  expect(link(/Open/)).toBeUndefined();
  page.unmount();
  keepArticle(me, { ...newArticle("one"), title: "Last tram", body: "One two." });
  render(card);
  expect(screen.getByText("Last tram")).toBeTruthy();
  expect(link(/Open and write/)).toBe("/create/one");
  expect(link(/Publish/)).toBe("/create/one?publish");
  expect(screen.queryByText(/how you write/)).toBeNull();
  cleanup();
  render(<ArticleCard me={me} entry={{ ...entry, voiced: true }} onOpen={vi.fn()} />);
  expect(screen.getByText("From what you said and how you write")).toBeTruthy();
});
