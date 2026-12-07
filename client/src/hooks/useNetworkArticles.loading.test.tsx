// @vitest-environment jsdom
/**
 * `isLoading` is what a surface holds its place on (the dashboard's row of
 * articles, the reading page's first paint): it has to stay true from the
 * first ask until the articles are in or known to be none. The authors are
 * tallied only once the follows' contact lists have all answered, so lists
 * that are still arriving are still loading, even though some are in hand.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook } from "@testing-library/react";

const pk = (i: number) => i.toString(16).padStart(64, "0");
const ME = pk(1);
const FRIEND = pk(2);
const STRANGER = pk(3);
const list = (author: string, follows: string[]) => ({
  id: `l${author}`.slice(0, 64),
  kind: 3,
  pubkey: author,
  created_at: 1,
  content: "",
  tags: follows.map((p) => ["p", p]),
  sig: "",
});

let lists = { events: [] as unknown[], loading: true, settled: false };
let articles = { events: [] as unknown[], loading: true, settled: false };
vi.mock("@/hooks/useStoreReplaceable", () => ({
  useStoreReplaceable: () => ({ event: list(ME, [FRIEND]), loading: false }),
}));
vi.mock("@/hooks/useStoreEvents", () => ({
  useStoreEvents: (key: string | null) => {
    if (!key) return { events: [], loading: false, settled: false };
    return key.startsWith("network-article-authors:") ? lists : articles;
  },
}));
vi.mock("@/services/nostr", () => ({ fetchEventsByAuthors: vi.fn(async () => []) }));
vi.mock("@/services/socialActions", async (orig) => ({
  ...(await orig<typeof import("@/services/socialActions")>()),
  fetchContactList: vi.fn(async () => null),
}));

import { useNetworkArticles } from "./useNetworkArticles";

beforeEach(() => {
  lists = { events: [], loading: true, settled: false };
  articles = { events: [], loading: true, settled: false };
});

describe("useNetworkArticles while the articles are on their way", () => {
  it("is loading while the follows' contact lists are being asked for", () => {
    const { result } = renderHook(() => useNetworkArticles(ME, { enabled: true }));
    expect(result.current.isLoading).toBe(true);
  });

  it("is still loading while those lists are arriving: some in hand is not all of them", () => {
    lists = { events: [list(FRIEND, [STRANGER])], loading: false, settled: false };
    const { result } = renderHook(() => useNetworkArticles(ME, { enabled: true }));
    expect(result.current.articles).toEqual([]);
    expect(result.current.isLoading).toBe(true);
  });

  it("is loading while the authors' articles are being asked for", () => {
    lists = { events: [list(FRIEND, [STRANGER])], loading: false, settled: true };
    const { result } = renderHook(() => useNetworkArticles(ME, { enabled: true }));
    expect(result.current.hasAuthors).toBe(true);
    expect(result.current.isLoading).toBe(true);
  });

  it("is done once the articles have answered, with none", () => {
    lists = { events: [list(FRIEND, [STRANGER])], loading: false, settled: true };
    articles = { events: [], loading: false, settled: true };
    const { result } = renderHook(() => useNetworkArticles(ME, { enabled: true }));
    expect(result.current.isLoading).toBe(false);
    expect(result.current.articles).toEqual([]);
  });

  it("is done when the lists answered with nobody beyond the reader's own follows", () => {
    lists = { events: [list(FRIEND, [ME])], loading: false, settled: true };
    const { result } = renderHook(() => useNetworkArticles(ME, { enabled: true }));
    expect(result.current.hasAuthors).toBe(false);
    expect(result.current.isLoading).toBe(false);
  });

  it("is not loading when it was never asked to look", () => {
    const { result } = renderHook(() => useNetworkArticles(ME, { enabled: false }));
    expect(result.current.isLoading).toBe(false);
  });
});
