import type { NostrEvent } from "nostr-tools";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { stubVisibleIntersectionObserver } from "@/test/visibleIntersectionObserver";

const ME = "c".repeat(64);
const list = vi.hoisted(() => ({
  all: [] as { query: string; tab: string; at: number; looked: number }[],
  locked: false,
  outcome: { success: true } as object,
  looked: [] as [string, number][],
  opened: 0,
  removed: [] as string[],
}));
const relay = vi.hoisted(() => ({ asked: [] as [string, object][], answer: async (): Promise<unknown> => null }));

vi.mock("@/hooks/useActiveAccountDisplay", () => ({ useActiveAccountDisplay: () => ({ pubkey: ME }) }));
vi.mock("@/hooks/useSearchPov", () => ({ useSearchPov: () => ({ effectivePov: "mywot" }) }));
vi.mock("@/hooks/useNetworkReach", () => ({
  useNetworkReach: (pk: string | null) => ({ direct: new Set(pk ? ["a".repeat(64)] : []), ready: true }),
}));
vi.mock("@/hooks/useLiveProfile", () => ({
  useLiveProfiles: (keys: string[]) => new Map(keys.map((k) => [k, { name: k.startsWith("a") ? "Ana" : "Bo" }])),
}));
vi.mock("@/services/assistant/search", () => ({
  streamToEnd: (query: string, how: object) => {
    relay.asked.push([query, how]);
    return relay.answer();
  },
}));
vi.mock("@/services/savedSearches", () => ({
  savedSearches: () => list.all,
  searchesLocked: () => list.locked,
  watchSearches: () => () => {},
  searchesVersion: () => 0,
  lookAtSearches: async () => {},
  isSearchSaved: () => true,
  markLooked: (_: string, s: { query: string }, at: number) => void list.looked.push([s.query, at]),
  openSearches: async () => (list.opened++, list.outcome),
  setSearchSaved: async (s: { query: string }) => (list.removed.push(s.query), list.outcome),
}));

import { __forgetNewest } from "@/hooks/useNewest";
import { SavedSearches } from "./SavedSearches";

const NOW = Math.floor(Date.now() / 1000);
const post = (n: number, ago: number, by = "b"): NostrEvent => ({
  id: String(n).padStart(64, "0"),
  pubkey: by.repeat(64),
  kind: 1,
  content: `Post number ${n}`,
  tags: [],
  created_at: NOW - ago,
  sig: "s",
});
const found = (...events: NostrEvent[]) => ({ hits: events.map((event) => ({ event, author: null, rank: null })) });
const saved = (query: string, tab = "all", looked = NOW - 100) => ({ query, tab, at: 1, looked });

beforeEach(() => {
  stubVisibleIntersectionObserver({ ratio: 1 });
  __forgetNewest();
  Object.assign(list, {
    all: [saved("honey")],
    locked: false,
    outcome: { success: true },
    looked: [],
    opened: 0,
    removed: [],
  });
  relay.asked = [];
  relay.answer = async () => found(...Array.from({ length: 7 }, (_, i) => post(i + 1, i * 40 + 10)));
});

describe("the saved searches on the dashboard", () => {
  it("draws nothing where there are none", () => {
    list.all = [];
    const { container } = render(<SavedSearches />);
    expect(container).toBeEmptyDOMElement();
  });

  it("shows the newest five of each through the reader's own trust, and how many are new since their last look", async () => {
    render(<SavedSearches />);
    const card = screen.getByTestId("saved-search");
    expect(await within(card).findAllByTestId("saved-search-row")).toHaveLength(5);
    expect(card).toHaveTextContent("honey");
    expect(within(card).getByTestId("saved-search-new")).toHaveTextContent("3 new");
    expect(within(card).getAllByTestId("saved-search-row")[0]).toHaveTextContent("Bo");
    expect(relay.asked[0]).toEqual([
      "honey sort:recent filter:rank:gte:10",
      expect.objectContaining({ tab: "all", pov: "mywot", userPubkey: ME }),
    ]);
    // Looked at now: the next visit counts from here, and this one keeps its count.
    await waitFor(() => expect(list.looked).toHaveLength(1));
    expect(within(card).getByTestId("saved-search-new")).toHaveTextContent("3 new");
  });

  it("opens each on its own page, and all of them as that search", async () => {
    list.all = [saved("honey", "shop")];
    render(<SavedSearches />);
    const [row] = await screen.findAllByTestId("saved-search-row");
    expect(row).toHaveAttribute("href", expect.stringMatching(/^\/e\/|^\/p\//));
    expect(screen.getByRole("link", { name: "See all of honey in Shop" })).toHaveAttribute(
      "href",
      "/?q=honey&t=shop&f=sort%3Arecent+filter%3Arank%3Agte%3A10",
    );
  });

  it("holds a search of people they follow to those", async () => {
    list.all = [saved("honey reach:follows")];
    relay.answer = async () => found(post(1, 10), post(2, 20, "a"));
    render(<SavedSearches />);
    const rows = await screen.findAllByTestId("saved-search-row");
    expect(rows.map((r) => r.textContent)).toEqual([expect.stringContaining("Post number 2")]);
  });

  it("says when there is nothing, and when the search didn't answer, with a way to ask again", async () => {
    relay.answer = async () => found();
    const { unmount } = render(<SavedSearches />);
    expect(await screen.findByText("Nothing yet. New ones show up here.")).toBeInTheDocument();
    unmount();
    __forgetNewest();
    relay.answer = async () => Promise.reject(new Error("down"));
    render(<SavedSearches />);
    const again = await screen.findByRole("button", { name: "Try again" });
    expect(list.looked).toHaveLength(1);
    relay.answer = async () => found(post(1, 10));
    fireEvent.click(again);
    expect(await screen.findByTestId("saved-search-row")).toBeInTheDocument();
  });

  it("takes one off", async () => {
    render(<SavedSearches />);
    fireEvent.click(await screen.findByRole("button", { name: "Remove honey from your dashboard" }));
    await waitFor(() => expect(list.removed).toEqual(["honey"]));
  });

  it("offers to open what another device saved, rather than have a signer ask by itself", async () => {
    Object.assign(list, { all: [], locked: true });
    render(<SavedSearches />);
    fireEvent.click(screen.getByRole("button", { name: "Show them" }));
    await waitFor(() => expect(list.opened).toBe(1));
  });
});
