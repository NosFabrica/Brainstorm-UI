// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import { nip19 } from "nostr-tools";
import { __resetBlockedAccounts, showable, startBlockedAccounts } from "@/lib/blockedAccounts";
import { blockedServer } from "@/test/blockedServer";
import { renderWithProviders } from "@/test/utils";
vi.mock("@/components/RouteFallback", () => ({ RouteFallback: () => <p>loading</p> }));
import { ShownAccount } from "./ShownAccount";

const BLOCKED = "abc" + "0".repeat(61);
const NEIGHBOUR = "abc" + "1".repeat(61);
const page = vi.fn(() => <p>the profile</p>);

beforeEach(async () => {
  localStorage.clear();
  page.mockClear();
  __resetBlockedAccounts();
  blockedServer([BLOCKED]);
  startBlockedAccounts();
  await showable("def" + "0".repeat(61));
});
afterEach(() => {
  __resetBlockedAccounts();
  vi.unstubAllGlobals();
});

it("never renders a blocked account's page, and says nothing about why", async () => {
  renderWithProviders(<ShownAccount id={nip19.npubEncode(BLOCKED)} page={page} />);
  expect(await screen.findByTestId("account-unavailable")).toHaveTextContent("This account isn't available.");
  expect(document.body.textContent).not.toMatch(/block|ban|report|abuse/i);
  expect(page).not.toHaveBeenCalled();
});

it("shows an account that only starts the same, once the server has said", async () => {
  renderWithProviders(<ShownAccount id={NEIGHBOUR} page={page} />);
  expect(page).not.toHaveBeenCalled();
  expect(await screen.findByText("the profile")).toBeInTheDocument();
});

it("leaves an address that isn't a key to the page", () => {
  renderWithProviders(<ShownAccount id="someone@example.com" page={page} />);
  expect(screen.getByText("the profile")).toBeInTheDocument();
});
