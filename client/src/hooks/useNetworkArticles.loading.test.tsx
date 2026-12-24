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
const asked = vi.fn();
let follows = [FRIEND];
vi.mock("@/hooks/useStoreReplaceable", () => ({
  useStoreReplaceable: () => ({ event: list(ME, follows), loading: false }),
}));
vi.mock("@/hooks/useStoreEvents", () => ({
  useStoreEvents: (key: string | null) => {
    if (!key) return { events: [], loading: false, settled: false };
    asked(key);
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
  localStorage.clear();
  asked.mockClear();
  follows = [FRIEND];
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

/** Something to read: a headline and enough body to pass. */
const article = (author: string, d: string, daysAgo: number) => ({
  id: `${d}`.padEnd(64, "0"),
  kind: 30023,
  pubkey: author,
  created_at: Math.floor(Date.now() / 1000) - daysAgo * 86400,
  content: "word ".repeat(200),
  tags: [
    ["d", d],
    ["title", "A real headline here"],
  ],
  sig: "",
});

describe("useNetworkArticles on return", () => {
  const visit = () => {
    lists = { events: [list(FRIEND, [STRANGER])], loading: false, settled: true };
    articles = { events: [article(STRANGER, "a", 3)], loading: false, settled: true };
    const first = renderHook(() => useNetworkArticles(ME, { enabled: true }));
    expect(first.result.current.articles).toHaveLength(1);
    first.unmount();
    asked.mockClear();
  };

  it("shows what is held at once, and doesn't read the follow lists again the same day", () => {
    visit();
    lists = { events: [], loading: true, settled: false };
    const { result } = renderHook(() => useNetworkArticles(ME, { enabled: true }));
    expect(result.current.articles).toHaveLength(1);
    expect(result.current.isLoading).toBe(false);
    expect(asked.mock.calls.some(([k]) => k.startsWith("network-article-authors:"))).toBe(false);
  });

  it("shows what is held while the lists are read again a day later", () => {
    visit();
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 25 * 3600_000 });
    try {
      lists = { events: [], loading: true, settled: false };
      const { result } = renderHook(() => useNetworkArticles(ME, { enabled: true }));
      expect(result.current.articles).toHaveLength(1);
      expect(result.current.isLoading).toBe(false);
      expect(asked.mock.calls.some(([k]) => k.startsWith("network-article-authors:"))).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps the held list when a later read comes back with hardly anything", () => {
    visit();
    follows = [FRIEND, pk(9)]; // another sample, so the lists are read again
    lists = { events: [], loading: false, settled: true };
    const { result } = renderHook(() => useNetworkArticles(ME, { enabled: true }));
    expect(result.current.articles).toHaveLength(1);
    expect(localStorage.getItem(`brainstorm_article_authors:${ME}`)).toContain(STRANGER);
  });

  it("drops an author the moment the reader follows them", () => {
    visit();
    follows = [FRIEND, STRANGER];
    const { result } = renderHook(() => useNetworkArticles(ME, { enabled: true }));
    expect(result.current.articles).toEqual([]);
  });

  it("never shows one account what another's follows vouch for", () => {
    visit();
    lists = { events: [], loading: true, settled: false };
    const { result } = renderHook(() => useNetworkArticles(pk(7), { enabled: true }));
    expect(result.current.hasAuthors).toBe(false);
  });
});

describe("useNetworkArticles' two windows", () => {
  const authors = Array.from({ length: 9 }, (_, i) => pk(100 + i));
  const show = (fresh: number) => {
    lists = { events: [list(FRIEND, authors)], loading: false, settled: true };
    const events = authors.map((a, i) => article(a, `d${i}`, i < fresh ? 5 : 120));
    articles = { events, loading: false, settled: true };
    return renderHook(() => useNetworkArticles(ME, { enabled: true })).result.current.articles;
  };

  it("fills a thin fresh window with older pieces, below the fresh ones", () => {
    const shown = show(3);
    expect(shown).toHaveLength(9);
    const old = Math.floor(Date.now() / 1000) - 90 * 86400;
    expect(shown.slice(0, 3).every((a) => a.event.created_at > old)).toBe(true);
  });

  it("shows only the fresh ones when there are enough", () => {
    expect(show(8)).toHaveLength(8);
  });
});
