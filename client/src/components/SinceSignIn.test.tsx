/** What only a signed-in reader needs isn't there for a visitor, and is still there as they sign out. */
import { expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { SinceSignIn } from "./SinceSignIn";

const state = vi.hoisted(() => ({ account: undefined as { pubkey: string } | undefined }));
vi.mock("applesauce-react/hooks", () => ({ useActiveAccount: () => state.account }));

it("draws nothing for a visitor, its parts once someone signs in, and keeps them after", () => {
  const app = () => (
    <SinceSignIn>
      <span data-testid="host">{state.account?.pubkey ?? "nobody"}</span>
    </SinceSignIn>
  );
  const { rerender } = render(app());
  expect(screen.queryByTestId("host")).toBeNull();
  state.account = { pubkey: "a" };
  rerender(app());
  expect(screen.getByTestId("host")).toHaveTextContent("a");
  // PrintJobHost cancels the account's print on hearing there is none.
  state.account = undefined;
  rerender(app());
  expect(screen.getByTestId("host")).toHaveTextContent("nobody");
});
