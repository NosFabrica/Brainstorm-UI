// @vitest-environment jsdom
/** The bookmark on a post or a card: what it says, what a press does, and what a person is told when it can't. */
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ me: "b".repeat(64) as string | undefined, saved: false, before: false }));
const set = vi.hoisted(() => vi.fn());
const toast = vi.hoisted(() => vi.fn());
const navigate = vi.hoisted(() => vi.fn());
vi.mock("@/services/saves", () => ({
  setSaved: set,
  isSaved: () => h.saved,
  hasSavedHere: () => h.before,
  lookAtSaves: async () => {},
  watchSaves: () => () => {},
  savesVersion: () => 0,
}));
vi.mock("@/hooks/useActiveAccountDisplay", () => ({
  useActiveAccountDisplay: () => (h.me ? { pubkey: h.me } : null),
}));
vi.mock("@/hooks/use-toast", async (original) => ({ ...(await original<object>()), toast }));
vi.mock("wouter", async (original) => ({ ...(await original<object>()), useLocation: () => ["/e/1", navigate] }));

import { SaveButton } from "./SaveButton";

const post = { id: "1".repeat(64), pubkey: "a".repeat(64), kind: 1, content: "Hi", tags: [], created_at: 5, sig: "s" };
const press = async () => {
  await userEvent.click(screen.getByRole("button", { name: "Save Ana's post" }));
};

beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(h, { me: "b".repeat(64), saved: false, before: false });
  set.mockResolvedValue({ success: true });
});

describe("the bookmark", () => {
  it("saves with one press, and the first time says who can see it", async () => {
    render(<SaveButton event={post} of="Ana's post" />);
    await press();
    expect(set).toHaveBeenCalledWith(post, true);
    await waitFor(() => expect(toast.mock.calls[0][0].description).toMatch(/Only you/));
  });

  it("says nothing the next times, and takes back what is saved", async () => {
    Object.assign(h, { saved: true, before: true });
    render(<SaveButton event={post} of="Ana's post" />);
    expect(screen.getByRole("button", { pressed: true })).toBeInTheDocument();
    await press();
    expect(set).toHaveBeenCalledWith(post, false);
    expect(toast).not.toHaveBeenCalled();
  });

  it("says a list that couldn't be read was left as it was", async () => {
    set.mockResolvedValue({ success: false, why: "unread" });
    render(<SaveButton event={post} of="Ana's post" />);
    await press();
    await waitFor(() => expect(toast.mock.calls[0][0]).toMatchObject({ title: "Not saved" }));
    expect(toast.mock.calls[0][0].description).toMatch(/left it as it was/);
  });

  it("says nothing to someone who said no to their signer", async () => {
    set.mockResolvedValue({ success: false, why: "declined" });
    render(<SaveButton event={post} of="Ana's post" />);
    await press();
    await waitFor(() => expect(screen.getByRole("button")).toHaveAttribute("aria-busy", "false"));
    expect(toast).not.toHaveBeenCalled();
  });

  it("asks someone signed out to sign in, and is not there for what can't be saved", async () => {
    h.me = undefined;
    const { rerender } = render(<SaveButton event={post} of="Ana's post" />);
    await press();
    expect(set).not.toHaveBeenCalled();
    expect(navigate.mock.calls[0][0]).toMatch(/^\/login/);
    rerender(<SaveButton event={{ ...post, kind: 0 }} of="Ana's post" />);
    expect(screen.queryByRole("button")).toBeNull();
  });
});
