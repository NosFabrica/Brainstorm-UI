// @vitest-environment jsdom
/** What a person saved, on one page: by kind of thing, with what another app left in the open said to be so. */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NostrEvent } from "nostr-tools";

const h = vi.hoisted(() => ({
  open: vi.fn(),
  held: vi.fn(),
  gone: new Set<string>(),
  things: new Map<string, unknown>(),
}));
vi.mock("@/services/saves", () => ({
  openSaves: h.open,
  heldSaves: h.held,
  isSavedAt: (_: string, target: string) => !h.gone.has(target),
  watchSaves: () => () => {},
  savesVersion: () => 0,
}));
vi.mock("@/hooks/useActiveAccountDisplay", () => ({ useActiveAccountDisplay: () => ({ pubkey: "b".repeat(64) }) }));
vi.mock("@/hooks/useTaggedItems", () => ({
  useTaggedItems: () => ({ eventOf: (t: string) => h.things.get(t), listOf: () => null, loading: false }),
}));
vi.mock("@/components/AppHeader", () => ({ AppHeader: () => null }));
vi.mock("@/components/Footer", () => ({ Footer: () => null }));
vi.mock("@/components/search/AllResults", () => ({
  AllResults: ({ hits }: { hits: { event: NostrEvent }[] }) => (
    <ul>
      {hits.map(({ event }) => (
        <li key={event.id}>{event.tags.find((t) => t[0] === "title")?.[1] ?? event.content}</li>
      ))}
    </ul>
  ),
}));

import SavedPage from "./SavedPage";

const thing = (n: string, kind: number, title: string) => {
  const target = kind === 1 ? n.repeat(64) : `${kind}:${"a".repeat(64)}:${n}`;
  const tags =
    kind === 1
      ? []
      : [
          ["d", n],
          ["title", title],
        ];
  h.things.set(target, {
    id: n.repeat(64),
    pubkey: "a".repeat(64),
    kind,
    content: title,
    tags,
    created_at: 1,
    sig: "s",
  });
  return target;
};
const rows = () => screen.queryAllByRole("listitem").map((r) => r.textContent);
const user = userEvent.setup();

beforeEach(() => {
  h.held.mockReset().mockReturnValue(null);
  h.gone.clear();
  h.things.clear();
  const saved = [
    { target: thing("1", 30023, "Night trams"), open: false },
    { target: thing("2", 1, "A post about honey"), open: false },
    { target: thing("3", 1, "Left in the open"), open: true },
  ];
  h.open.mockResolvedValue({ success: true, saved });
});

describe("the Saved page", () => {
  it("shows them in turn, those anyone can see apart, and says so", async () => {
    render(<SavedPage />);
    expect(await screen.findByText("Night trams")).toBeInTheDocument();
    expect(rows()).toEqual(["Night trams", "A post about honey", "Left in the open"]);
    expect(screen.getByRole("heading", { name: /anyone can see/i })).toBeInTheDocument();
  });

  it("shows one kind of thing at a time", async () => {
    render(<SavedPage />);
    await user.click(await screen.findByRole("button", { name: /Articles/ }));
    expect(rows()).toEqual(["Night trams"]);
    expect(screen.queryByRole("heading", { name: /anyone can see/i })).toBeNull();
    await user.click(screen.getByRole("button", { name: /All/ }));
    expect(rows()).toHaveLength(3);
  });

  it("drops what was taken off, and says how many couldn't be found", async () => {
    h.gone.add("2".repeat(64));
    h.things.delete("3".repeat(64));
    render(<SavedPage />);
    expect(await screen.findByText("Night trams")).toBeInTheDocument();
    expect(rows()).toEqual(["Night trams"]);
    expect(screen.getByText(/1 saved thing couldn't be found/)).toBeInTheDocument();
  });

  it("says how to save something where there is nothing", async () => {
    h.open.mockResolvedValue({ success: true, saved: [] });
    render(<SavedPage />);
    expect(await screen.findByText("Nothing saved yet")).toBeInTheDocument();
  });

  it("shows the list opened earlier at once, then what the relays have now", async () => {
    h.held.mockReturnValue([{ target: "1".repeat(64), open: false }]);
    thing("1", 1, "Saved before");
    let answer!: (r: unknown) => void;
    h.open.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    render(<SavedPage />);
    expect(rows()).toEqual(["Saved before"]);
    answer({ success: true, saved: [{ target: thing("4", 1, "Saved on the phone"), open: false }] });
    expect(await screen.findByText("Saved on the phone")).toBeInTheDocument();
    expect(rows()).toEqual(["Saved on the phone"]);
  });

  it("keeps the list opened earlier on screen when it can't be read again", async () => {
    h.held.mockReturnValue([{ target: thing("1", 1, "Saved before"), open: false }]);
    h.open.mockResolvedValue({ success: false, why: "unread" });
    render(<SavedPage />);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(rows()).toEqual(["Saved before"]);
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });

  it("never says there is nothing where the list couldn't be read, and tries again", async () => {
    h.open.mockResolvedValueOnce({ success: false, why: "unread" });
    render(<SavedPage />);
    const again = await screen.findByRole("button", { name: "Try again" });
    expect(screen.queryByText("Nothing saved yet")).toBeNull();
    await user.click(again);
    expect(await screen.findByText("Night trams")).toBeInTheDocument();
  });
});
