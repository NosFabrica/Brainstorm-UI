import { expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useListEdits } from "@/lib/listEdits";
import { FollowAccount } from "./AccountTile";

const ME = "e".repeat(64);
const THEM = "a".repeat(64);
vi.mock("@/accounts/signing", () => ({ activeAccount: () => ({ pubkey: ME }) }));
const followUser = vi.hoisted(() => vi.fn());
vi.mock("@/services/socialActions", () => ({ followUser, unfollowUser: vi.fn() }));
// As the real one: the relationship has the edits still on their way applied.
vi.mock("@/hooks/useRelationshipBadges", () => ({
  useRelationshipBadges: (pk: string) => ({ enabled: true, isFollowing: useListEdits(3, ME).add.has(pk) }),
}));

it("waits for a follow still being published, though the relationship already shows it", async () => {
  let land!: (res: { success: boolean }) => void;
  followUser.mockReturnValue(new Promise((done) => (land = done)));
  render(<FollowAccount pubkey={THEM} name="Ana" testId="follow" />);
  fireEvent.click(screen.getByTestId("follow"));
  await act(async () => {});
  expect(screen.getByTestId("follow")).toHaveTextContent("Following");
  expect(screen.getByTestId("follow")).toBeDisabled();
  land({ success: false });
  await waitFor(() => expect(screen.getByTestId("follow")).toHaveTextContent(/^Follow$/));
  expect(screen.getByTestId("follow")).toBeEnabled();
});
