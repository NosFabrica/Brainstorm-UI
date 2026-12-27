// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import { __resetBlockedAccounts, showable, startBlockedAccounts } from "@/lib/blockedAccounts";
import { blockedServer } from "@/test/blockedServer";
import { renderWithProviders } from "@/test/utils";
import { PersonListRow } from "./PersonListRow";

const BLOCKED = "abc" + "0".repeat(61);
const NEIGHBOUR = "abc" + "1".repeat(61);

beforeEach(() => {
  localStorage.clear();
  __resetBlockedAccounts();
});
afterEach(() => {
  __resetBlockedAccounts();
  vi.unstubAllGlobals();
});

it("leaves an account we don't show out of a list the server still counts it in", async () => {
  blockedServer([BLOCKED]);
  startBlockedAccounts();
  await showable("def" + "0".repeat(61));
  renderWithProviders(
    <>
      <PersonListRow pubkey={BLOCKED} pov="global" testId="blocked" />
      <PersonListRow pubkey={NEIGHBOUR} pov="global" testId="neighbour" />
    </>,
  );
  expect(await screen.findByTestId("neighbour")).toBeInTheDocument();
  expect(screen.queryByTestId("blocked")).toBeNull();
});
