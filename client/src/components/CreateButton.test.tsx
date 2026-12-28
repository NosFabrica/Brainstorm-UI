// @vitest-environment jsdom
/** Create, in the bar of every page of someone signed in. */
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";

const flags = vi.hoisted(() => ({ articles: true }));
vi.mock("@/config/featureFlags", async (real) => ({ ...(await real<object>()), FEATURES: flags }));

import { CreateButton } from "./CreateButton";

const at = (path: string) =>
  render(
    <Router hook={memoryLocation({ path }).hook}>
      <CreateButton />
    </Router>,
  );
const button = () => screen.queryByRole("link", { name: "Create" });
afterEach(() => {
  cleanup();
  flags.articles = true;
});

it("opens the Create page", () => {
  at("/network");
  expect(button()?.getAttribute("href")).toBe("/create");
});

it("isn't on the Create page, which has its own", () => {
  at("/create/drafts");
  expect(button()).toBeNull();
});

it("isn't there while creating isn't open", () => {
  flags.articles = false;
  at("/network");
  expect(button()).toBeNull();
});
