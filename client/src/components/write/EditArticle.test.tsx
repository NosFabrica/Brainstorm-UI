// @vitest-environment jsdom
/** The way from an article to changing it: its writer's alone, and back to changes already begun. */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { articleDrafts, keepArticle } from "@/lib/articles/drafts";

const h = vi.hoisted(() => ({ me: "a".repeat(64) }));
vi.mock("@/hooks/useActiveAccountDisplay", () => ({ useActiveAccountDisplay: () => ({ pubkey: h.me }) }));
vi.mock("@/config/featureFlags", async (original) => {
  const real = await original<typeof import("@/config/featureFlags")>();
  return { ...real, FEATURES: { ...real.FEATURES, articles: true } };
});

import { EditArticle } from "./EditArticle";

const ana = "a".repeat(64);
const event = {
  id: "e".repeat(64),
  pubkey: ana,
  kind: 30023,
  created_at: 1_766_400_000,
  content: "Old words.",
  tags: [
    ["d", "trams"],
    ["title", "Trams"],
  ],
};
const show = (over = {}) => {
  const at = memoryLocation({ path: "/e/x", record: true });
  render(
    <Router hook={at.hook}>
      <EditArticle event={{ ...event, ...over }} plain={false} />
    </Router>,
  );
  return at;
};
beforeEach(() => {
  localStorage.clear();
  h.me = ana;
});
afterEach(cleanup);

it("opens the article to be changed, where it is written", () => {
  const at = show();
  fireEvent.click(screen.getByRole("button", { name: "Edit" }));
  const [draft] = articleDrafts(ana);
  expect(draft).toMatchObject({ title: "Trams", body: "Old words.", published: { d: "trams" } });
  expect(at.history!.pop()).toBe(`/create/${draft.id}`);
});

it("goes on with changes already begun, and never over them", () => {
  show();
  fireEvent.click(screen.getByRole("button", { name: "Edit" }));
  keepArticle(ana, { ...articleDrafts(ana)[0], body: "New words.", untouched: undefined });
  fireEvent.click(screen.getByRole("button", { name: "Edit" }));
  expect(articleDrafts(ana).map((d) => d.body)).toEqual(["New words."]);
});

it("leaves nothing begun where nothing was changed, and opens the article as it is by then", () => {
  show();
  fireEvent.click(screen.getByRole("button", { name: "Edit" }));
  expect(articleDrafts(ana)[0].untouched).toBe(true);
  cleanup();
  show({ content: "Changed elsewhere." });
  fireEvent.click(screen.getByRole("button", { name: "Edit" }));
  expect(articleDrafts(ana).map((d) => d.body)).toEqual(["Changed elsewhere."]);
});

it("is there for nobody else's, and for nothing but an article", () => {
  h.me = "b".repeat(64);
  show();
  expect(screen.queryByRole("button")).toBeNull();
  h.me = ana;
  show({ kind: 30818 });
  expect(screen.queryByRole("button")).toBeNull();
});
