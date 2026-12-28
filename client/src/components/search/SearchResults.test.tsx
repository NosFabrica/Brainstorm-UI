// @vitest-environment jsdom
/**
 * The results half of the Google-anatomy search page: owns the stream
 * lifecycle (a query/tab/POV change cancels and restarts), the vertical tabs,
 * and per-kind result rendering. The seam (services/search) is mocked — its
 * own suite covers the wire; these tests cover what a searcher sees.
 */
import { AssistantContext, type Assistant } from "@/hooks/useAssistant";
import { nip19 } from "nostr-tools";
import { setTechnicalView } from "@/lib/technicalView";
// The technical view is a signed-in reader's — the device row the accounts module keeps says so here.
beforeEach(() => localStorage.setItem("brainstorm_active_account", "acct-1"));
import { scopedSearchHref } from "@/lib/searchSyntax";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { NostrEvent } from "nostr-tools";
import type { RepoCounts, SearchHit, SearchSnapshot } from "@/services/search";
import type { ServerStatus } from "@/lib/serverStatus";
import type { RibbonList } from "@/hooks/useListRibbon";

const streamMock = vi.fn();
const moreMock = vi.fn();
const serverStatusMock = vi.fn<() => ServerStatus>(() => ({
  api: "ok",
  search: "ok",
  recovery: 0,
  checking: false,
  nextProbeAt: null,
}));
const retryNowMock = vi.fn();
// List items among results read the Dictionary through the account; they have their own tests.
vi.mock("@/components/search/ListItemResults", () => ({ ListItemResults: () => null }));
// All's lists read the Dictionary and the relay (hooks/useListRibbon, its own tests): none unless a test says so.
const ribbonMock = vi.fn((_query: string, _opts: { enabled: boolean }) => [] as RibbonList[]);
let ribbonSettled = true;
vi.mock("@/hooks/useListRibbon", () => ({
  useListRibbon: (query: string, opts: { enabled: boolean }) => ({
    lists: ribbonMock(query, opts),
    settled: ribbonSettled,
  }),
}));
vi.mock("@/lib/serverStatus", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/serverStatus")>();
  return {
    ...actual,
    useServerStatus: () => serverStatusMock(),
    retryNow: (scope: "api" | "search") => retryNowMock(scope),
  };
});
const cancelMock = Object.assign(vi.fn(), { more: moreMock });
const suggestMock = vi.fn<() => Promise<unknown[]>>(() => Promise.resolve([]));
// Every stream registered, with its callback. The KnowledgePanel's probes
// (the #query topic probe, the limit-6 apps probe and the limit-60 events
// probe) ride the same mock — tests target the MAIN stream.
const isPanelProbe = (q: string, p?: { tab?: string; limit?: number }) =>
  q.startsWith("#") || (p?.tab === "apps" && p?.limit === 6) || (p?.tab === "events" && p?.limit === 60);
let allStreams: { query: string; params: { tab?: string; limit?: number }; cb: (s: SearchSnapshot) => void }[] = [];
const mainStreamCalls = () =>
  streamMock.mock.calls.filter(([q, p]) => !isPanelProbe(String(q), p as { tab?: string; limit?: number }));

// A tab's search started ahead: handed over by the test when it has one.
const ahead = vi.hoisted(() => ({ take: null as null | ((cb: (s: never) => void) => void) }));
vi.mock("@/services/search/ahead", async (orig) => {
  const actual = await orig<typeof import("@/services/search/ahead")>();
  return {
    ...actual,
    takeAhead: (key: string, cb: (s: never) => void) => {
      if (!ahead.take) return actual.takeAhead(key, cb as never);
      ahead.take(cb);
      return Object.assign(() => {}, { more: () => {} });
    },
  };
});
vi.mock("@/services/search", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/services/search")>();
  return {
    ...actual,
    searchStream: (...args: unknown[]) => {
      allStreams.push({
        query: args[0] as string,
        params: args[1] as { tab?: string; limit?: number },
        cb: args[2] as (s: SearchSnapshot) => void,
      });
      streamMock(args[0], args[1]);
      return cancelMock;
    },
    suggestProfiles: (...args: unknown[]) => suggestMock(...(args as [])),
    fetchRepoCounts: (address: string) => repoCountsMock(address),
    // Handed the items themselves (whose status counts is their author's), recorded by id.
    fetchGitStatuses: (items: (string | { id: string })[]) => {
      gitItemsAsked.push(...items);
      return gitStatusesMock(items.map((i) => (typeof i === "string" ? i : i.id)));
    },
    fetchGitCommentCounts: (ids: string[]) => gitCommentsMock(ids),
    fetchEventRsvps: (addresses: string[]) => eventRsvpsMock(addresses),
    fetchGoalProgress: (ids: string[]) => goalProgressMock(ids),
    countTabs: (
      query: string,
      tabs: readonly string[],
      _lens: unknown,
      onCount: (tab: string, count: number | null) => void,
    ) => {
      tabCountAsks.push({ query, tabs, onCount });
      return () => {};
    },
    countCategories: (
      query: string,
      categories: readonly { key: string; kinds: number[]; tags?: Record<string, string[]> }[],
      _lens: unknown,
      onCounts: (counts: Map<string, number | null>) => void,
    ) => {
      categoryCountAsks.push({ query, categories, onCounts });
      return () => {};
    },
  };
});
// All's categories counted (services/search countCategories): nothing answers unless a test says so.
const categoryCountAsks: {
  query: string;
  categories: readonly { key: string; kinds: number[]; tags?: Record<string, string[]> }[];
  onCounts: (counts: Map<string, number | null>) => void;
}[] = [];
// The tab counts asked (services/search countTabs): nothing answers unless a test calls `onCount`.
const tabCountAsks: { query: string; tabs: readonly string[]; onCount: (tab: string, count: number | null) => void }[] =
  [];
// Whether the words name a tag, asked once People is known to hold no one: none unless a test says so.
const fetchSearchTagsMock = vi.fn((_q: string, _lens: unknown, _opts?: unknown) => Promise.resolve([] as unknown[]));
vi.mock("@/services/searchTags", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/services/searchTags")>()),
  fetchSearchTags: (q: string, lens: unknown, opts?: unknown) => fetchSearchTagsMock(q, lens, opts),
}));
const goalProgressMock = vi.fn<
  (ids: string[]) => Promise<{ byGoal: Map<string, { sats: number; zappers: string[] }>; complete: boolean }>
>(() => Promise.resolve({ byGoal: new Map(), complete: false }));
// Who is going, per event address — nobody unless a test says otherwise.
const eventRsvpsMock = vi.fn<(addresses: string[]) => Promise<Map<string, { going: number; faces: string[] }>>>(() =>
  Promise.resolve(new Map()),
);
const gitCommentsMock = vi.fn<(ids: string[]) => Promise<Map<string, number>>>(() => Promise.resolve(new Map()));
// Issue / patch states for the Repos tab — none unless a test says otherwise.
const gitItemsAsked: (string | { id: string })[] = [];
const gitStatusesMock = vi.fn<(ids: string[]) => Promise<Map<string, { kind: number; at: number }>>>(() =>
  Promise.resolve(new Map()),
);
const repoCountsMock = vi.fn<(address: string) => Promise<RepoCounts>>(() =>
  Promise.resolve({ issues: 0, patches: 0, contributors: [], lastAt: null }),
);

// Member piles hydrate through fetchProfileMap — stubbed so jsdom never
// touches relays; tests seed profiles into this map per case.
const profileMapMock = new Map<string, { name?: string; picture?: string }>();
// The panel's person can have media of their own — notes with files attached.
const recentByKindsMock = vi.fn<(pubkey: string, kinds: number[], limit: number) => Promise<NostrEvent[]>>(() =>
  Promise.resolve([]),
);
// Events the notes on the page quote — a test that wants a quote resolved seeds one.
const refEventsMock = vi.fn<(ids: string[]) => Promise<NostrEvent[]>>(() => Promise.resolve([]));
// The tag hub's answer for the Music tab's V4V lists (kind-9999 items by `#z`); nothing unless a test says so.
const dlistFetchMock = vi.fn((_filter: Record<string, unknown>, _relays?: string[]) =>
  Promise.resolve([] as NostrEvent[]),
);
vi.mock("@/services/musicTags", () => ({ fetchTaggedMusicians: async () => [] }));
vi.mock("@/services/nostr", async () => ({
  ...(await import("@/test/fakeNostr")).nostrReadDefaults,
  // The person panel asks for the person's tracks and streams; nobody here has any.
  fetchRecentByKinds: (pubkey: string, kinds: number[], limit: number) => recentByKindsMock(pubkey, kinds, limit),
  fetchLiveStreams: () => Promise.resolve([]),
  fetchProfileMap: vi.fn(() => Promise.resolve(profileMapMock)),
  fetchEventsByIds: (ids: string[]) => refEventsMock(ids),
  fetchAddressableEvents: () => Promise.resolve(new Map()),
  fetchEventsByFilter: (filter: Record<string, unknown>, relays?: string[]) => dlistFetchMock(filter, relays),
}));

// The relay expresses rank as ORDER only — per-author scores come from the
// shared house-influence cache. Faked here so cards can prove they use it.
const scoreOfMock = vi.fn<(pk: string) => number | null | undefined>(() => 0.85);
// Event cards carry the RSVP button, which reads the active account; these
// tests are signed out — the button is the sign-in door and never publishes.
// What a scoped person publishes — the empty tab under a scope offers it.
const contentMock = vi.fn((_pks: string[]) => new Map<string, unknown>());
vi.mock("@/hooks/usePersonContent", () => ({ usePersonContent: (pks: string[]) => contentMock(pks) }));
// Tags the words match, and the people on them — the People tab leads with those people.
const tagMatchesMock = vi.fn((_q: string): unknown[] => []);
const carriersMock = vi.fn((_tags: unknown[]) => ({
  byPubkey: new Map<string, unknown[]>(),
  people: [] as unknown[],
  settled: true,
}));
// The search relay's answer: the tags the words matched and who carries them.
const searchTagsAsked = vi.fn((_q: string, _opts: unknown) => {});
vi.mock("@/hooks/useSearchTags", () => ({
  useSearchTags: (q: string, opts: unknown) => {
    searchTagsAsked(q, opts);
    const tags = tagMatchesMock(q);
    const carriers = carriersMock(tags);
    return { tags, carriers, settled: carriers.settled };
  },
}));
vi.mock("@/hooks/useActiveAccountDisplay", () => ({ useActiveAccountDisplay: () => null }));
// Offline: a list item's definition is never looked up, so it reads as its tags say (AllResults).
vi.mock("@/hooks/useItemView", async (orig) => ({
  ...(await orig<typeof import("@/hooks/useItemView")>()),
  useItemView: () => ({ resolved: null, shown: null, pending: true }),
}));
// One Bitcoin price for the Shop page — fixed here so a sats price converts to round money.
const TEST_RATES = { USD: 100_000, EUR: 90_000, GBP: 80_000, CAD: 140_000, CHF: 85_000, AUD: 150_000, JPY: 15_000_000 };
const ratesMock = vi.fn<() => Record<string, number> | null>(() => TEST_RATES);
vi.mock("@/hooks/useBtcRates", () => ({ useBtcRates: (enabled: boolean) => (enabled === false ? null : ratesMock()) }));
vi.mock("@/hooks/useAuthorScores", () => ({
  useAuthorScores: () => (pk: string) => scoreOfMock(pk),
}));

// Endorsements (reviews / zaps / collections) ride their own memoized hook —
// faked so a card can prove what it does with the answer, not how it got it.
type Endorsements = import("@/services/endorsements").AppEndorsements;
const endorsementsMock = vi.fn<(address: string | null, opts: unknown) => Endorsements | null>(() => null);
vi.mock("@/hooks/useAppEndorsements", () => ({
  useAppEndorsements: (address: string | null, opts: unknown) => endorsementsMock(address, opts),
}));
let followsMock = new Set<string>();
// Wavlake as the second music source: nothing unless a test says otherwise.
type WavlakeSong = import("@/lib/wavlake").WavlakeSong;
type WavlakeHits = import("@/lib/wavlake").WavlakeCatalogueHits;
const wavlakeSearchMock = vi.fn<(term: string) => Promise<WavlakeSong[]>>(() => Promise.resolve([]));
const wavlakeCatalogueMock = vi.fn<(term: string) => Promise<WavlakeHits>>(() =>
  Promise.resolve({ artists: [], albums: [], songs: [] }),
);
const wavlakeTrendingMock = vi.fn<(opts?: { genre?: string }) => Promise<WavlakeSong[]>>(() => Promise.resolve([]));
// A person's Wavlake catalogue (a search scoped to them): nothing unless a test says so.
type Catalogue = import("@/hooks/useArtistCatalogue").ArtistCatalogue;
const catalogueMock = vi.fn<(pubkey: string | null | undefined) => Catalogue>(() => ({
  artist: null,
  songs: [],
  loading: false,
}));
vi.mock("@/hooks/useArtistCatalogue", () => ({
  useArtistCatalogue: (pk: string | null | undefined) => catalogueMock(pk),
}));
// Fountain's pages, asked for the item behind a link a note carries; nothing unless a test says so.
const fountainItemMock = vi.fn<(url: string) => Promise<import("@/lib/fountain").FountainItem | null>>(
  async () => null,
);
vi.mock("@/lib/fountain", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/fountain")>()),
  fetchFountainItem: (url: string) => fountainItemMock(url),
}));
vi.mock("@/lib/wavlake", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/wavlake")>()),
  searchWavlakeTracks: (term: string) => wavlakeSearchMock(term),
  searchWavlake: (term: string) => wavlakeCatalogueMock(term),
  fetchWavlakeTrending: (opts?: { genre?: string }) => wavlakeTrendingMock(opts),
  // A person's artist page on Wavlake (useArtistCatalogue): offline here.
  findWavlakeArtist: async () => null,
}));
const wavlakeSong = (id: string, title: string, artist: string, extra: Partial<WavlakeSong> = {}): WavlakeSong => ({
  id: `wavlake:${id}`,
  title,
  artist,
  cover: `https://img/${id}.jpg`,
  audio: `https://cdn/${id}.mp3`,
  durationSec: 200,
  url: `https://wavlake.com/track/${id}`,
  source: "wavlake",
  artistNpub: "",
  ...extra,
});

// A replay is advertised only after its recording answers; here "rec.ok" answers.
vi.mock("@/lib/liveStream", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/liveStream")>()),
  verifyRecording: (url: string) => Promise.resolve(url.includes("rec.ok")),
}));

vi.mock("@/hooks/useMyFollows", () => ({
  useMyFollows: () => ({ follows: followsMock, ready: true, signedIn: followsMock.size > 0 }),
}));
type PersonEndorsements = import("@/services/endorsements").PersonEndorsements;
const personEndorsementsMock = vi.fn<(pubkey: string | null, personal: boolean) => PersonEndorsements | null>(
  () => null,
);
vi.mock("@/hooks/usePersonEndorsements", () => ({
  usePersonEndorsements: (pubkey: string | null, personal: boolean) => personEndorsementsMock(pubkey, personal),
}));
const flagsMock = vi.fn<(pk: string) => boolean | undefined>(() => false);
vi.mock("@/hooks/useAuthorFlags", () => ({
  useAuthorFlags: () => (pk: string) => flagsMock(pk),
}));
// The viewer's network reach (the people they follow) — faked so
// the reach filter can prove what it keeps.
const reachMock = vi.fn<(pk?: string | null) => { direct: Set<string>; ready: boolean }>(() => ({
  direct: new Set(),
  ready: true,
}));
vi.mock("@/hooks/useNetworkReach", () => ({ useNetworkReach: (pk?: string | null) => reachMock(pk) }));

import { ListKindsContext, type ListKindSearch } from "@/hooks/useListKinds";
import { SearchResults } from "./SearchResults";
import { __resetSearchMemory } from "@/lib/searchMemory";
import { KIND_FIXTURES } from "@/test/kindFixtures";
import { FEATURES } from "@/config/featureFlags";
import { __forgetTabCounts } from "@/hooks/useTabCounts";
import { __forgetAllCategories } from "@/hooks/useAllCategories";
import { __forgetResultTags } from "@/hooks/useResultTags";
import { NowPlayingBar } from "./NowPlayingBar";
import { stubControllableIntersectionObserver } from "@/test/controllableIntersectionObserver";
import { __resetNearViewport } from "@/hooks/useNearViewport";

// Offline: a profile's NIP-05 domain is never asked; the handle shows unverified.
// Offline by default: no domain confirms a handle unless a test says it does.
const verifyNip05Mock = vi.hoisted(() =>
  vi.fn<(nip05: string, pubkey: string) => Promise<"verified" | "invalid" | "unknown">>(async () => "unknown"),
);
const handleOwnerMock = vi.hoisted(() =>
  vi.fn<(nip05: string, pubkey: string) => Promise<string | null>>(async () => null),
);
vi.mock("@/lib/nip05", async (orig) => ({
  ...(await orig<typeof import("@/lib/nip05")>()),
  verifyNip05: (nip05: string, pubkey: string) => verifyNip05Mock(nip05, pubkey),
  resolveNip05: async () => null,
  handleOwner: (nip05: string, pubkey: string) => handleOwnerMock(nip05, pubkey),
  peekHandleOwner: () => undefined,
}));
// The tags a page of results carry (hooks/useResultTags): none, unless a test says.
const resultTagsMock = vi.hoisted(() => ({
  events: vi.fn(async (_targets: string[]) => new Map<string, { tags: unknown[] }>()),
  people: vi.fn(async (_pubkeys: string[]) => new Map<string, { tags: unknown[] }>()),
}));
vi.mock("@/services/tags", async (orig) => ({
  ...(await orig<typeof import("@/services/tags")>()),
  fetchEventTagsBatch: (targets: string[]) => resultTagsMock.events(targets),
  fetchProfileTagsBatch: (pubkeys: string[]) => resultTagsMock.people(pubkeys),
}));
// Who and what a pressed tag's Trusted Lists say carry it (services/tagLists): no list, unless a test says.
const tagMembersMock = vi.hoisted(() =>
  vi.fn(
    async (_tag: { key: string; name: string }) =>
      null as null | { pubkeys: string[]; ids: string[]; addresses: string[] },
  ),
);
// The tags kept on a Dictionary list's items (services/tagLists): none, unless a test says.
const listTagsMock = vi.hoisted(() =>
  vi.fn(
    async (_list: { coordinate: string; name: string }) =>
      [] as { key: string; authorPubkey: string; slug: string; name: string; items: number }[],
  ),
);
vi.mock("@/services/tagLists", async (orig) => ({
  ...(await orig<typeof import("@/services/tagLists")>()),
  fetchTagMembers: (tag: { key: string; name: string }) => tagMembersMock(tag),
  fetchListTags: (list: { coordinate: string; name: string }) => listTagsMock(list),
}));
// The tags the words name, each a tab in All's row (services/namedTags): none, unless a test says.
const namedTagsMock = vi.hoisted(() => ({
  tags: vi.fn(async (_query: string) => [] as unknown[]),
  rows: vi.fn(async (_tag: unknown) => [] as unknown[]),
}));
vi.mock("@/services/namedTags", async (orig) => ({
  ...(await orig<typeof import("@/services/namedTags")>()),
  fetchNamedTags: (query: string) => namedTagsMock.tags(query),
  fetchNamedTagRows: (tag: unknown) => namedTagsMock.rows(tag),
}));
// The accounts a search's handles point at, as the face cache reads them.
const pillProfilesMock = vi.hoisted(() => vi.fn(async (_pks: string[]) => new Map()));
vi.mock("@/services/searchFaces", async (orig) => ({
  ...(await orig<typeof import("@/services/searchFaces")>()),
  fetchPillProfiles: (pks: string[]) => pillProfilesMock(pks),
}));

// One Retired account for the suite: RETIRED_PK's owner is at CURRENT_PK now (config/retired).
const RETIRED_PK = "7e".repeat(32);
const CURRENT_PK = "8e".repeat(32);
vi.mock("@/config/retired", () => ({
  KNOWN_RETIRED: [{ pubkey: "7e".repeat(32), currentPubkey: "8e".repeat(32) }],
}));

function ev(id: string, kind: number, pubkey = "a".repeat(64), content = "", tags: string[][] = []): NostrEvent {
  return { id, kind, pubkey, tags, content, created_at: 1_700_000_000, sig: "s" } as NostrEvent;
}

function person(id: string, pubkey: string, name: string): NostrEvent {
  return ev(id, 0, pubkey, JSON.stringify({ name }));
}

const author = (pubkey: string, name: string) => ({
  pubkey,
  npub: "npub1test",
  name,
  wotRank: null,
  wotFollowers: null,
});

function emit(partial: Partial<SearchSnapshot>) {
  // The tab's own stream (the panel's probes are not it, and neither is the
  // Media tab's companion notes stream): the newest whose tab is the URL's,
  // else simply the newest main stream.
  const urlTab = new URLSearchParams(window.location.search).get("t") ?? "top";
  const mains = [...allStreams].reverse().filter((c) => !isPanelProbe(c.query, c.params));
  const main = mains.find((c) => c.params.tab === urlTab) ?? mains[0];
  main.cb({ hits: [], eose: false, timeMs: null, error: null, ...partial });
}

beforeEach(() => {
  __resetSearchMemory();
  vi.clearAllMocks();
  recentByKindsMock.mockResolvedValue([]);
  profileMapMock.clear();
  repoCountsMock.mockResolvedValue({ issues: 0, patches: 0, contributors: [], lastAt: null });
  endorsementsMock.mockReturnValue(null);
  followsMock = new Set();
  personEndorsementsMock.mockReturnValue(null);
  flagsMock.mockImplementation(() => false);
  reachMock.mockReturnValue({ direct: new Set(), ready: true });
  scoreOfMock.mockImplementation(() => 0.85);
  tagMatchesMock.mockReset();
  tagMatchesMock.mockReturnValue([]);
  carriersMock.mockReset();
  carriersMock.mockReturnValue({ byPubkey: new Map(), people: [], settled: true });
  ratesMock.mockReset();
  ratesMock.mockReturnValue(TEST_RATES);
  wavlakeCatalogueMock.mockResolvedValue({ artists: [], albums: [], songs: [] });
  wavlakeTrendingMock.mockResolvedValue([]);
  allStreams = [];
  tabCountAsks.length = 0;
  __forgetTabCounts();
  fetchSearchTagsMock.mockImplementation(() => Promise.resolve([]));
  window.history.replaceState({}, "", "/?q=jack");
});

/** The Filters panel keeps its rarer controls behind Advanced; open it if it isn't. */
const openAdvanced = () => {
  const toggle = screen.getByTestId("filters-advanced-toggle");
  if (toggle.getAttribute("aria-expanded") !== "true") fireEvent.click(toggle);
};

const setUrlTab = (t: string | null) => window.history.replaceState({}, "", t ? `/?q=jack&t=${t}` : "/?q=jack");

describe("SearchResults", () => {
  // The team: Brainstorm is praised for being clean and the new search is
  it("tells the chat opened over it the search and its tab, and nothing where there is no search", () => {
    setUrlTab("people");
    const setOnScreen = vi.fn();
    const chat = { setOnScreen } as unknown as Assistant;
    const over = (query: string) => (
      <AssistantContext.Provider value={chat}>
        <SearchResults query={query} pov="nosfabrica" />
      </AssistantContext.Provider>
    );
    const { rerender } = render(over("night trams"));
    expect(setOnScreen).toHaveBeenLastCalledWith({ kind: "search", query: "night trams", tab: "people" });
    rerender(over(""));
    expect(setOnScreen).toHaveBeenLastCalledWith(null);
  });

  // "all very busy" — the blue ring around every profile "is just more
  // information that doesn't need to be there", and Verified badges say
  // nothing "if all of them are verified". So search wears no rings, and
  // trust speaks only as the exception: a person outside the network says so.
  it("search wears no trust rings and marks only the exception — a person outside the network", async () => {
    setUrlTab("people");
    render(<SearchResults query="jack" pov="nosfabrica" />);
    const inside = { ...author("1".repeat(64), "jack"), wotRank: 0.85 };
    // Below the network's line (0.02): no one has vouched for them.
    const outside = { ...author("2".repeat(64), "jack imposter"), wotRank: 0.01 };
    emit({
      hits: [
        { event: person("p1", inside.pubkey, "jack"), author: inside, rank: null },
        { event: person("p2", outside.pubkey, "jack imposter"), author: outside, rank: null },
      ],
      eose: true,
      timeMs: 100,
    });
    const first = await screen.findByTestId("result-profile-0");
    // (The coin keeps its own border for screen readers only; a visible ring is what must be gone.)
    const visibleRing = (root: HTMLElement) => root.querySelector('[class*="shadow-[0_0_0"]:not(.sr-only)');
    expect(visibleRing(first)).toBeNull();
    expect(first).not.toHaveTextContent(/Verified/);
    expect(within(first).queryByTestId("tier-word-chip")).toBeNull();
    const second = screen.getByTestId("result-profile-1");
    expect(visibleRing(second)).toBeNull();
    expect(within(second).getByTestId("tier-word-chip")).toHaveTextContent("Outside your network");
    // Nothing else in the results wears a ring either.
    expect(visibleRing(screen.getByTestId("search-results"))).toBeNull();
  });

  // A Retired account outranks nobody on purpose, but it can outrank its owner's Current account
  // for a name search: years of followers on one, the same name on both. The page puts the
  // Current account first, says why, and doesn't repeat it further down.
  it("puts a retired account's owner's current account above it, once", async () => {
    setUrlTab("people");
    render(<SearchResults query="pip" pov="nosfabrica" />);
    emit({
      hits: [
        { event: person("p1", RETIRED_PK, "pip (old)"), author: author(RETIRED_PK, "pip (old)"), rank: null },
        { event: person("p2", "1".repeat(64), "pippa"), author: author("1".repeat(64), "pippa"), rank: null },
        { event: person("p3", CURRENT_PK, "pip"), author: author(CURRENT_PK, "pip"), rank: null },
      ],
      eose: true,
      timeMs: 100,
    });
    const lead = await screen.findByTestId("current-account-result");
    expect(lead).toHaveTextContent("Their current account");
    expect(within(lead).getByTestId("result-profile-current-account")).toHaveTextContent("pip");
    // The retired account follows it, marked; then everyone else, the current account not repeated.
    const retired = screen.getByTestId("result-profile-0");
    expect(retired).toHaveTextContent("pip (old)");
    expect(within(retired).getByTestId("retired-mark")).toBeInTheDocument();
    expect(lead.compareDocumentPosition(retired) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByTestId("result-profile-1")).toHaveTextContent("pippa");
    expect(screen.queryByTestId("result-profile-2")).toBeNull();
  });

  it("streams people into profile cards, skeleton first, count line at EOSE", async () => {
    setUrlTab("people");
    render(<SearchResults query="jack" pov="nosfabrica" />);

    // The main stream starts for the tab with the submitted query (the
    // panel's #topic probe is separate).
    expect(mainStreamCalls()).toHaveLength(1);
    expect(mainStreamCalls()[0][0]).toBe("jack");
    expect(mainStreamCalls()[0][1]).toMatchObject({ tab: "people", pov: "nosfabrica" });

    // Before anything arrives: skeleton.
    expect(screen.getByTestId("container-search-loading")).toBeInTheDocument();

    const alice = person("p1", "b".repeat(64), "alice");
    emit({
      hits: [{ event: alice, author: author(alice.pubkey, "alice"), rank: null }],
      eose: true,
      timeMs: 420,
    });
    expect(await screen.findByText("alice")).toBeInTheDocument();
    expect(screen.queryByTestId("container-search-loading")).toBeNull();
    // No count line by default — Google dropped it from the default view too;
    // the number does work only when a filter narrows the page.
    expect(screen.queryByTestId("text-search-stats")).toBeNull();
  });

  it("switching tabs cancels the stream and starts a new one with that tab", async () => {
    setUrlTab("people");
    render(<SearchResults query="jack" pov="nosfabrica" />);
    expect(mainStreamCalls()).toHaveLength(1);

    fireEvent.click(screen.getByTestId("search-tab-notes"));
    expect(cancelMock).toHaveBeenCalled();
    expect(mainStreamCalls()).toHaveLength(2);
    expect(mainStreamCalls()[1][1]).toMatchObject({ tab: "notes" });
    // The tab lands in the URL so results deep-link.
    expect(new URLSearchParams(window.location.search).get("t")).toBe("notes");
  });

  // The SERP composition: Top is Google's front page — sections, not
  // a flat dump. A user-typed sort: means they chose an order, so the flat
  // honored list returns.
  it("Top renders the composed sections page", () => {
    render(<SearchResults query="liverpool" pov="nosfabrica" />);
    expect(screen.getByTestId("composed-results")).toBeInTheDocument();
    expect(screen.queryByTestId("container-search-loading")).toBeNull();
    // Five parallel section streams, not one flat stream.
    expect(streamMock.mock.calls.length).toBeGreaterThanOrEqual(5);
  });

  it("a typed sort: bypasses composition — flat list, order honored", () => {
    render(<SearchResults query="liverpool sort:recent" pov="nosfabrica" />);
    expect(screen.queryByTestId("composed-results")).toBeNull();
    expect(mainStreamCalls()).toHaveLength(1);
    expect(mainStreamCalls()[0][0]).toBe("liverpool sort:recent");
  });

  // All is the relay's own answer: no kinds, nothing composed, best match —
  // what search.brainstorm.world shows. Top's sections ask for chosen kinds, so a
  // kind none of them carry (a kind-39999 place) only shows here.
  describe("the All tab", () => {
    it("is one kind-less list in the relay's order, reached only by a click", () => {
      render(<SearchResults query="La Tarantella - Recoleta" pov="nosfabrica" />);
      expect(screen.getByTestId("composed-results")).toBeInTheDocument();
      expect(screen.getByTestId("search-tab-top")).toHaveAttribute("aria-selected", "true");
      expect(mainStreamCalls().some(([, p]) => (p as { tab?: string }).tab === "all")).toBe(false);

      fireEvent.click(screen.getByTestId("search-tab-all"));
      expect(screen.queryByTestId("composed-results")).toBeNull();
      const [q, params] = mainStreamCalls().at(-1)!;
      // Best match: no sort:recent added, as the content tabs get.
      expect(q).toBe("La Tarantella - Recoleta");
      expect(params).toMatchObject({ tab: "all" });
      expect(params).not.toHaveProperty("kinds");
      expect(new URLSearchParams(window.location.search).get("t")).toBe("all");
    });

    // Best match needs words to match: a person scope (or a wordless browse) on All is newest first.
    it("asks newest first when there are no words to match", () => {
      setUrlTab("all");
      const npub = nip19.npubEncode("4".repeat(64));
      render(<SearchResults query={`from:${npub}`} pov="nosfabrica" />);
      expect(mainStreamCalls()[0][0]).toBe(`from:${npub} sort:recent`);
    });

    // All is every kind the relay answered — nothing is junk there. Each is one row shape,
    // its kind said by a pill, the whole row a link to the kind's own page.
    it("keeps every kind, each as one row with its kind's pill and no button but its …", async () => {
      setUrlTab("all");
      render(<SearchResults query="cashmere" pov="nosfabrica" />);
      const seller = "9".repeat(64);
      const forSale = ev("l1", 30402, seller, "", [
        ["d", "l1"],
        ["title", "Cashmere scarf"],
        ["price", "100", "USD"],
      ]);
      const sold = ev("l2", 30402, seller, "", [
        ["d", "l2"],
        ["title", "Cashmere coat"],
        ["price", "300", "USD"],
        ["status", "sold"],
      ]);
      const gameState = ev("t2", 31337, "e".repeat(64), '{"players":[]}', [["d", "TOMB-7703"]]);
      const article = ev("a1", 30023, "f".repeat(64), "# Cashmere\n\nWhy **goats** matter.", [
        ["d", "cashmere"],
        ["title", "All about cashmere"],
        ["image", "https://img/cover.jpg"],
      ]);
      emit({
        hits: [forSale, sold, gameState, article].map((event) => ({ event, author: null, rank: null })),
        eose: true,
        timeMs: 100,
      });
      const results = await screen.findByTestId("container-search-results");
      expect(results.children).toHaveLength(4);
      expect(within(screen.getByTestId("all-row-l1")).getByTestId("all-row-kind")).toHaveTextContent("Listing");
      expect(screen.getByTestId("all-row-l1")).toHaveTextContent("Cashmere scarf");
      expect(screen.getByTestId("all-row-l2")).toHaveTextContent("Sold");
      expect(within(screen.getByTestId("all-row-t2")).getByTestId("all-row-kind")).toHaveTextContent("Track");
      const art = screen.getByTestId("all-row-a1");
      expect(within(art).getByTestId("all-row-kind")).toHaveTextContent("Article");
      expect(art).toHaveTextContent("Why goats matter.");
      // The row is the link — to the article's own page; nothing inside it is a button: its … is beside it.
      expect(art.tagName).toBe("A");
      expect(art.getAttribute("href")).toMatch(/^\/e\/naddr1/);
      expect(within(art).queryAllByRole("button")).toHaveLength(0);
      expect(within(results).getAllByRole("button", { name: "More actions" })).toHaveLength(4);
      expect(within(results).getAllByRole("button")).toHaveLength(4);
    });

    // All is the relay's answer, one list: no knowledge panel, so none of its probes
    // (probed 2026-10-07: 3 of a plain search's 12 REQs, 11 of a person search's 19).
    it("has no knowledge panel and asks none of its probes", async () => {
      setUrlTab("all");
      render(<SearchResults query="bitcoin" pov="nosfabrica" />);
      await act(async () => {});
      const probes = streamMock.mock.calls.filter(([q, p]) =>
        isPanelProbe(String(q), p as { tab?: string; limit?: number }),
      );
      expect(probes).toHaveLength(0);
      expect(suggestMock).not.toHaveBeenCalled();
    });

    // A vertical keeps the person card (Media and Music lead with that person) but not
    // the topic, apps and events rails: kinds the tab leaves out, each a search of its own.
    it("a vertical tab asks for the panel's person, not its rails", async () => {
      setUrlTab("notes");
      render(<SearchResults query="bitcoin" pov="nosfabrica" />);
      await act(async () => {});
      const probes = streamMock.mock.calls.filter(([q, p]) =>
        isPanelProbe(String(q), p as { tab?: string; limit?: number }),
      );
      expect(probes).toHaveLength(0);
      expect(suggestMock).toHaveBeenCalled();
    });

    it("Top keeps the rails", async () => {
      render(<SearchResults query="bitcoin" pov="nosfabrica" />);
      await act(async () => {});
      const probes = streamMock.mock.calls.filter(([q, p]) =>
        isPanelProbe(String(q), p as { tab?: string; limit?: number }),
      );
      expect(probes.length).toBeGreaterThan(0);
    });

    it("an old ?t=everything link opens Top, never All", () => {
      setUrlTab("everything");
      render(<SearchResults query="liverpool" pov="nosfabrica" />);
      expect(screen.getByTestId("composed-results")).toBeInTheDocument();
      expect(screen.getByTestId("search-tab-top")).toHaveAttribute("aria-selected", "true");
      expect(screen.getByTestId("search-tab-all")).toHaveAttribute("aria-selected", "false");
    });

    it("sends the Filters' tokens through as typed", () => {
      setUrlTab("all");
      render(<SearchResults query="pizza sort:rank since:2026-01-01 include:spam" pov="nosfabrica" />);
      expect(mainStreamCalls()[0][0]).toBe("pizza sort:rank since:2026-01-01 include:spam");
      expect(mainStreamCalls()[0][1]).toMatchObject({ tab: "all" });
    });

    // Top with a typed sort: is the same kind-less list, and draws it the same way.
    it.each([
      ["all", "La Tarantella"],
      [null, "La Tarantella sort:recent"],
    ])("draws a kind with no card of its own as a row that reads its name (tab %s)", async (tab, query) => {
      setUrlTab(tab);
      render(<SearchResults query={query} pov="nosfabrica" />);
      const place = ev("place1", 39999, "4".repeat(64), "", [
        ["d", "osm-way-995734197"],
        ["name", "La Tarantella - Recoleta"],
        ["category", "restaurant"],
      ]);
      emit({ hits: [{ event: place, author: null, rank: null }], eose: true, timeMs: 100 });
      const results = await screen.findByTestId("container-search-results");
      expect(results).toHaveTextContent("La Tarantella - Recoleta");
      expect(screen.queryByTestId("media-card-place1")).toBeNull();
    });
  });

  // NIP-84: the Notes tab drew a highlight as a note of its passage, with no source. It is the
  // highlight row the Top page and the All tab draw: the passage marked, and where it is from.
  it("draws a highlight on the Notes tab as its passage and its source, not as a note", async () => {
    setUrlTab("notes");
    render(<SearchResults query="essay" pov="nosfabrica" />);
    const highlight = ev("hl1", 9802, "4".repeat(64), "the words they marked", [
      ["r", "https://source.example/essay", "source"],
      ["r", "https://other.example", "mention"],
    ]);
    emit({ hits: [{ event: highlight, author: null, rank: null }], eose: true, timeMs: 100 });
    const passage = await screen.findByTestId("serp-highlight-passage");
    expect(passage).toHaveTextContent("the words they marked");
    expect(screen.getByTestId("serp-highlight-source")).toHaveTextContent("source.example");
    expect(screen.getByTestId("serp-highlight-source")).not.toHaveTextContent("other.example");
    expect(screen.queryByTestId("note-card")).toBeNull();
  });

  // Content tabs land on what's fresh by default; a typed sort: always wins,
  // and People stays trust-ranked.
  it("content tabs default to newest-first on the wire", () => {
    setUrlTab("notes");
    render(<SearchResults query="bitcoin" pov="nosfabrica" />);
    expect(mainStreamCalls()[0][0]).toBe("bitcoin sort:recent");
  });

  it("a typed sort keeps content tabs exactly as asked", () => {
    setUrlTab("notes");
    render(<SearchResults query="bitcoin sort:rank" pov="nosfabrica" />);
    expect(mainStreamCalls()[0][0]).toBe("bitcoin sort:rank");
  });

  // Browse mode: no keyword, just "show me this vertical" — newest first.
  it("browses a whole vertical when the query is empty", async () => {
    setUrlTab("live");
    render(<SearchResults query="" pov="nosfabrica" />);
    expect(mainStreamCalls()[0][0]).toBe("sort:recent");
    expect(mainStreamCalls()[0][1]).toMatchObject({ tab: "live" });

    // Published just now: a "live" nobody updated in a week is stale by design.
    const live = {
      ...ev("l1", 30311, "e".repeat(64), "", [
        ["d", "s"],
        ["title", "NoGood Radio"],
        ["status", "live"],
      ]),
      created_at: Math.floor(Date.now() / 1000),
    };
    emit({ hits: [{ event: live, author: author(live.pubkey, "radio"), rank: null }], eose: true, timeMs: 400 });
    expect(await screen.findByText("NoGood Radio")).toBeInTheDocument();
  });

  // Benjamin: the nine-tab strip was "distracting and takes up a lot of
  // space". Google's shape: five tabs in view, the rest behind More ▾, and
  // the chosen overflow tab takes the More slot so you can see where you are.
  // Benjamin (2026-09-24): ten flat rows mixing Recipes with PRs read like a
  // settings list. The menu is grouped by what a person is doing, consumer
  // things first and developer things last.
  it("groups More by what you're doing: Read & listen, Out & about, Build, Community, then Lists", () => {
    render(<SearchResults query="jack" pov="nosfabrica" />);
    fireEvent.click(screen.getByTestId("search-tab-more"));
    const menu = screen.getByRole("menu");
    const groups = [...menu.querySelectorAll('[data-testid^="search-tab-group-"]')].map((el) => el.textContent);
    expect(groups).toEqual(["Read & listen", "Out & about", "Build", "Community"]);
    // Doors only: a "Soon" row names where we're going and opens nothing.
    const items = [
      ...menu.querySelectorAll(
        '[data-testid^="search-tab-"]:not([data-testid^="search-tab-group-"]):not([data-testid$="-soon"])',
      ),
    ].map((el) => el.getAttribute("data-testid"));
    expect(items).toEqual([
      "search-tab-articles",
      "search-tab-music",
      "search-tab-recipes",
      "search-tab-events",
      "search-tab-live",
      "search-tab-apps",
      "search-tab-repos",
      "search-tab-issues",
      "search-tab-prs",
      "search-tab-nips",
      "search-tab-communities",
      "search-tab-fundraisers",
      "search-tab-reviews",
      "search-tab-lists",
    ]);
  });

  // Benjamin (2026-09-23): Shop earns the row — Media, then Shop — and
  // Articles is the first thing behind More.
  // Benjamin (2026-09-25): agent suites — verifying and hiring agents — are on the
  // roadmap. More says so under Build, quietly, without promising an empty page.
  it("More teases Agents as coming — named, muted, and not a door yet", () => {
    render(<SearchResults query="jack" pov="nosfabrica" />);
    fireEvent.click(screen.getByTestId("search-tab-more"));
    const menu = screen.getByRole("menu");
    const soon = within(menu).getByTestId("search-tab-agents-soon");
    expect(soon).toHaveTextContent("Agents");
    expect(soon).toHaveTextContent("Soon");
    expect(soon).toHaveAttribute("aria-disabled", "true");
    expect(soon.getAttribute("title")).toMatch(/hire agents/i);
    const before = mainStreamCalls().length;
    fireEvent.click(soon);
    expect(screen.getByRole("menu")).toBeInTheDocument();
    expect(mainStreamCalls().length).toBe(before);
    expect(screen.getByTestId("search-tab-top").getAttribute("aria-selected")).toBe("true");
  });

  it("shows Top, All and the verticals — Media then Shop — and folds Articles first behind More", () => {
    render(<SearchResults query="jack" pov="nosfabrica" />);
    const row = ["top", "all", "people", "notes", "media", "shop"].map((t) => screen.getByTestId(`search-tab-${t}`));
    expect(row.map((el) => el.textContent)).toEqual(["Top", "All", "People", "Notes", "Media", "Shop"]);
    for (const t of ["articles", "apps", "repos", "events", "live", "lists"])
      expect(screen.queryByTestId(`search-tab-${t}`)).toBeNull();
    expect(screen.queryByTestId("search-tab-code")).toBeNull();

    const more = screen.getByTestId("search-tab-more");
    expect(more).toHaveTextContent("More");
    expect(more.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(more);
    expect(more.getAttribute("aria-expanded")).toBe("true");
    const menu = screen.getByRole("menu");
    const items = [...menu.querySelectorAll('[role="menuitem"]')].map((el) => el.getAttribute("data-testid"));
    expect(items[0]).toBe("search-tab-articles");
    for (const t of ["apps", "repos", "issues", "prs", "events", "live", "lists"])
      expect(within(menu).getByTestId(`search-tab-${t}`)).toBeInTheDocument();

    fireEvent.click(within(menu).getByTestId("search-tab-apps"));
    expect(screen.queryByRole("menu")).toBeNull();
    expect(mainStreamCalls().at(-1)![1]).toMatchObject({ tab: "apps" });
    // The slot now names the active vertical and carries the selected state.
    expect(screen.getByTestId("search-tab-more")).toHaveTextContent("Apps");
    expect(screen.getByTestId("search-tab-more").getAttribute("aria-selected")).toBe("true");
    expect(new URLSearchParams(window.location.search).get("t")).toBe("apps");
  });

  /**
   * Benjamin, on seeing "Brisket Burnt Ends Hatch Chili" under Articles: recipes
   * deserve their own place. Under More ▾, by the five-tab rule — and choosing
   * it asks the relay for recipes, not articles that happen to mention food.
   */
  it("Recipes lives under More, and choosing it searches recipes", () => {
    render(<SearchResults query="chili" pov="nosfabrica" />);
    expect(screen.queryByTestId("search-tab-recipes")).toBeNull();

    fireEvent.click(screen.getByTestId("search-tab-more"));
    const menu = screen.getByRole("menu");
    fireEvent.click(within(menu).getByTestId("search-tab-recipes"));

    expect(mainStreamCalls().at(-1)![1]).toMatchObject({ tab: "recipes" });
    expect(screen.getByTestId("search-tab-more")).toHaveTextContent("Recipes");
    expect(new URLSearchParams(window.location.search).get("t")).toBe("recipes");
  });

  /**
   * The Recipes tab's topics are the recipes' own tags — chicken, soup — as the
   * same quiet chips the Shop tab has, with zap.cooking's housekeeping tags
   * (the recipe marker and its `zapcooking-<slug>` copies) kept out: they name
   * the app and the dish, not a topic. One tap narrows; only then a count.
   */
  it("the Recipes tab offers the recipes' own topics as chips, housekeeping tags left out", async () => {
    setUrlTab("recipes");
    render(<SearchResults query="" pov="nosfabrica" />);
    const cook = "9".repeat(64);
    const recipe = (id: string, title: string, topics: string[]) => ({
      event: ev(id, 30023, cook, `# ${title}`, [
        ["d", id],
        ["title", title],
        ["t", "zapcooking"],
        ["t", `zapcooking-${id}`],
        ...topics.map((t) => ["t", t]),
      ]),
      author: author(cook, "SkyLords"),
      rank: null,
    });
    // The relay can narrow by tag but not exclude by one: zap.cooking's own
    // newsletter wears the recipe tag, marked zapreads. The tab leaves it out.
    // zap.cooking writes each chosen category as `zapcooking-<word>` beside a
    // `zapcooking-<slug>` copy of the dish itself: the words are topics, the slug is not.
    emit({
      hits: [
        recipe("r1", "Chicken soup", ["chicken", "zapcooking-soup"]),
        recipe("r2", "Vanilla cake", ["zapcooking-dessert", "#fakeaway", "3"]),
        recipe("n1", "Zap Cooking Newsletter", ["zapreads", "newsletter"]),
      ],
      eose: true,
      timeMs: 120,
    });

    await screen.findByText("Chicken soup");
    expect(screen.queryByText("Zap Cooking Newsletter")).toBeNull();
    expect(within(screen.getByTestId("recipe-facets")).queryByTestId("recipe-facet-newsletter")).toBeNull();
    const facets = screen.getByTestId("recipe-facets");
    expect(within(facets).getByTestId("recipe-facet-chicken")).toHaveTextContent("chicken");
    expect(within(facets).getByTestId("recipe-facet-chicken")).not.toHaveTextContent(/\d/);
    expect(within(facets).queryByTestId("recipe-facet-zapcooking")).toBeNull();
    expect(within(facets).queryByTestId("recipe-facet-zapcooking-r1")).toBeNull();
    expect(within(facets).queryByTestId("recipe-facet-r1")).toBeNull(); // the dish's own slug is not a topic
    expect(within(facets).getByTestId("recipe-facet-soup")).toHaveTextContent("soup"); // zapcooking-soup, promoted
    expect(within(facets).queryByTestId("recipe-facet-zapcooking-soup")).toBeNull();
    expect(within(facets).getByTestId("recipe-facet-fakeaway")).toHaveTextContent("fakeaway"); // a typed # is not part of the word
    expect(within(facets).queryByTestId("recipe-facet-3")).toBeNull(); // a serving count is not a topic

    fireEvent.click(within(facets).getByTestId("recipe-facet-dessert"));
    expect(screen.getByText("Vanilla cake")).toBeInTheDocument();
    expect(screen.queryByText("Chicken soup")).toBeNull();
    expect(screen.getByTestId("text-search-stats")).toHaveTextContent("1 of 2 match");
  });

  it("NIPs lives under More, and choosing it searches specs alone", () => {
    render(<SearchResults query="nip-21" pov="nosfabrica" />);
    expect(screen.queryByTestId("search-tab-nips")).toBeNull();

    fireEvent.click(screen.getByTestId("search-tab-more"));
    fireEvent.click(within(screen.getByRole("menu")).getByTestId("search-tab-nips"));

    expect(mainStreamCalls().at(-1)![1]).toMatchObject({ tab: "nips" });
    expect(screen.getByTestId("search-tab-more")).toHaveTextContent("NIPs");
  });

  it("a deep link to a folded vertical opens with that vertical named in the More slot", () => {
    setUrlTab("lists");
    render(<SearchResults query="jack" pov="nosfabrica" />);
    expect(screen.getByTestId("search-tab-more")).toHaveTextContent("Lists");
    expect(screen.getByTestId("search-tab-top").getAttribute("aria-selected")).toBe("false");
  });

  it("the More menu closes on Escape and on a click elsewhere without changing tabs", () => {
    render(<SearchResults query="jack" pov="nosfabrica" />);
    fireEvent.click(screen.getByTestId("search-tab-more"));
    expect(screen.getByRole("menu")).toBeInTheDocument();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
    fireEvent.click(screen.getByTestId("search-tab-more"));
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole("menu")).toBeNull();
    expect(screen.getByTestId("search-tab-top").getAttribute("aria-selected")).toBe("true");
    expect(screen.getByTestId("search-tab-more")).toHaveTextContent("More");
  });

  // The Brainstorm / My perspective control moves INTO this row once results
  // show (two rows of chrome fewer under the box). The page owns that
  // control; the row just gives it a seat beside Filters.
  it("seats the caller's perspective control in the tab row, before Filters", () => {
    render(
      <SearchResults
        query="jack"
        pov="nosfabrica"
        onQueryRewrite={() => {}}
        perspective={<span data-testid="pov-slot">POV</span>}
      />,
    );
    const row = screen.getByTestId("search-toolbar");
    const slot = within(row).getByTestId("pov-slot");
    const filters = within(row).getByTestId("search-filters-toggle");
    expect(slot.compareDocumentPosition(filters) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // and it sits outside the scrolling tab strip, so it never scrolls away
    expect(screen.getByTestId("search-tabs").contains(slot)).toBe(false);
  });

  it("legacy ?t=code deep links land on the Repos tab", () => {
    setUrlTab("code");
    render(<SearchResults query="relay" pov="nosfabrica" />);
    expect(mainStreamCalls()[0][1]).toMatchObject({ tab: "repos" });
  });

  // Vitor's split, the Apps half: Zap Store listings render as real
  // app-store cards — the app's own icon, name, summary, platforms, and a
  // Get-it link out. Fixture is the live-probed PosterChan shape.
  it("renders a Zap Store listing as an app card", async () => {
    setUrlTab("apps");
    render(<SearchResults query="poster" pov="nosfabrica" />);
    const app = ev("app1", 32267, "9".repeat(64), "PosterChan is the Android half of a Nostr-powered personal cloud.", [
      ["d", "place.poster.app"],
      ["name", "PosterChan"],
      ["summary", "A Nostr-powered personal cloud and self-hosted AI"],
      ["icon", "https://cdn.zapstore.dev/icon.png"],
      ["url", "https://poster.place"],
      ["repository", "https://github.com/example/posterchan"],
      ["f", "android-arm64-v8a"],
      ["f", "android-x86"],
      ["license", "GPL-3.0-or-later"],
    ]);
    emit({ hits: [{ event: app, author: author(app.pubkey, "zapstore bot"), rank: null }], eose: true, timeMs: 200 });

    expect(await screen.findByText("PosterChan")).toBeInTheDocument();
    expect(screen.getByText(/personal cloud and self-hosted AI/)).toBeInTheDocument();
    const icon = screen.getByTestId("app-icon-app1") as HTMLImageElement;
    expect(icon.src).toContain("cdn.zapstore.dev/icon.png");
    // Platforms dedupe to one human word.
    // Twice now: the card chip AND the platform facet above the results.
    expect(screen.getAllByText("Android")).toHaveLength(2);
    // "Get it" goes where you actually get it — the app's Zap Store page,
    // wearing Zap Store's favicon — not the marketing site.
    const getIt = screen.getByTestId("app-get-app1");
    expect(getIt.getAttribute("href")).toMatch(/^https:\/\/zapstore\.dev\/apps\/naddr1/);
    expect(getIt.querySelector("img")?.getAttribute("src")).toContain("zapstore.dev");
    // A new tab (the reader keeps their place) with noopener — but WITH a
    // referrer, so the destination sees Brainstorm as the traffic source.
    expect(getIt.getAttribute("target")).toBe("_blank");
    expect(getIt.getAttribute("rel")).toBe("noopener");
  });

  // Benjamin, over the Apps grid: "the containers are all different sizes —
  // keep them all the same size and make it look nice; maybe the logo icon
  // should be in the right corner". App-store anatomy: every card the same
  // height (grid items stretch, the summary always reserves two lines), the
  // icon in the top-right corner, and Get it in the footer beside the
  // publisher — where the eye lands last, like the store's GET button.
  it("app cards share one shape: icon in the corner, Get it in the footer, equal heights", async () => {
    setUrlTab("apps");
    render(<SearchResults query="poster" pov="nosfabrica" />);
    const long = ev("app1", 32267, "9".repeat(64), "", [
      ["d", "a"],
      ["name", "PosterChan"],
      ["summary", "A Nostr-powered personal cloud and self-hosted AI — notes, calendar, contacts, files, passwords"],
      ["icon", "https://cdn.zapstore.dev/icon.png"],
      ["f", "android-arm64-v8a"],
      ["license", "GPL-3.0-or-later"],
    ]);
    // No d tag → no Zap Store page, no site, no repo: nowhere to "get it".
    const short = ev("app2", 32267, "8".repeat(64), "", [
      ["name", "Ditto"],
      ["summary", "Your content."],
    ]);
    emit({
      hits: [long, short].map((e) => ({ event: e, author: author(e.pubkey, "pub"), rank: null })),
      eose: true,
      timeMs: 200,
    });
    const card = await screen.findByTestId("app-card-app1");

    // Reading order = tab order: name, summary, chips, publisher, then Get it.
    const getIt = within(card).getByTestId("app-get-app1");
    const publisher = within(card).getByText("Published by");
    expect(publisher.compareDocumentPosition(getIt) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(card).getByTestId("app-get-slot-app1")).toContainElement(getIt);
    // The icon sits in its own corner slot, not inline before the name.
    const icon = within(card).getByTestId("app-icon-app1");
    const name = within(card).getByText("PosterChan");
    expect(name.compareDocumentPosition(icon) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // Both cards fill their grid cell; the summary block reserves two lines
    // even for a one-line summary, so a row of cards lines up.
    for (const id of ["app1", "app2"]) {
      expect(screen.getByTestId(`app-card-${id}`).className).toMatch(/\bh-full\b/);
      expect(screen.getByTestId(`app-summary-${id}`).className).toMatch(/line-clamp-2/);
      expect(screen.getByTestId(`app-summary-${id}`).className).toMatch(/min-h-/);
      // Licences left the strip because they are not how people browse; the
      // card follows — the app page keeps the licence.
      expect(screen.getByTestId(`app-card-${id}`)).not.toHaveTextContent("GPL-3.0-or-later");
    }
    // No Get it at all → the slot is simply absent, the footer stays put.
    expect(within(screen.getByTestId("app-card-app2")).queryByTestId("app-get-slot-app2")).toBeNull();
  });

  // Benjamin: "we should be able to filter by events also — via search
  // browse filters… view past and future events… in a pretty designed way".
  // NIP-52 calendar events get their own vertical. The relay only knows
  // created_at (probed: 44k events, no start-tag filter), so the tab asks
  // for a deep recent page and does the calendar work here: a When facet
  // row, Upcoming by default and soonest-first, Past newest-first.
  describe("Events tab", () => {
    const DAY = 86_400;
    const nowSec = Math.floor(Date.now() / 1000);
    const cal = (id: string, title: string, start: number, extra: string[][] = [], pubkey = "c".repeat(64)) =>
      ev(id, 31923, pubkey, "", [
        ["d", id],
        ["title", title],
        ["start", String(start)],
        ["location", "Liverpool, UK"],
        ...extra,
      ]);
    // (The conference has a different organiser — same-author near-identical
    // titles collapse behind a +N chip, which is its own test below.)
    const emitEvents = () =>
      emit({
        hits: [
          {
            event: cal("e-next-month", "Bitcoin Liverpool Conference", nowSec + 20 * DAY, [], "d".repeat(64)),
            author: author("d".repeat(64), "conf"),
            rank: null,
          },
          {
            event: cal("e-tonight", "Bitcoin Liverpool Meetup", nowSec + 5 * 3600),
            author: author("c".repeat(64), "club"),
            rank: null,
          },
          {
            event: cal("e-last-week", "Bitcoin Liverpool Meetup (Aug)", nowSec - 7 * DAY),
            author: author("c".repeat(64), "club"),
            rank: null,
          },
        ],
        eose: true,
        timeMs: 300,
      });

    it("is a vertical of its own behind More and asks the relay for a deep recent page", () => {
      render(<SearchResults query="liverpool" pov="nosfabrica" />);
      fireEvent.click(screen.getByTestId("search-tab-more"));
      fireEvent.click(screen.getByTestId("search-tab-events"));
      const [q, params] = mainStreamCalls().at(-1)!;
      expect(q).toBe("liverpool sort:recent");
      expect(params).toMatchObject({ tab: "events", limit: 300 });
    });

    it("shows upcoming events soonest-first by default, with a When facet row that counts", async () => {
      setUrlTab("events");
      render(<SearchResults query="liverpool" pov="nosfabrica" />);
      emitEvents();
      const cards = await screen.findAllByTestId(/^event-card-/);
      expect(cards.map((c) => c.getAttribute("data-testid"))).toEqual([
        "event-card-e-tonight",
        "event-card-e-next-month",
      ]);
      expect(screen.queryByTestId("event-card-e-last-week")).toBeNull();
      const facets = screen.getByTestId("event-facets");
      expect(within(facets).getByTestId("event-facet-upcoming")).toHaveTextContent("Upcoming 2");
      expect(within(facets).getByTestId("event-facet-upcoming").getAttribute("aria-pressed")).toBe("true");
      expect(within(facets).getByTestId("event-facet-past")).toHaveTextContent("Past 1");
      // The card reads as an event: the start time, the title, who hosts, where.
      const tonight = screen.getByTestId("event-card-e-tonight");
      expect(within(tonight).queryByTestId("kind-pill")).toBeNull(); // the Events tab says it
      expect(within(tonight).getByTestId("event-time-e-tonight")).toHaveTextContent(/\d{1,2}:\d{2}/);
      expect(tonight).toHaveTextContent("Bitcoin Liverpool Meetup");
      expect(tonight).toHaveTextContent("Liverpool, UK");
      expect(tonight).toHaveTextContent(/By\s*club/);
    });

    // The results arrive in bursts; asking RSVPs on each one sent a request per
    // burst for the same page. One ask, for the list it settles on.
    it("asks for RSVPs once the result list settles, not per burst", async () => {
      setUrlTab("events");
      render(<SearchResults query="liverpool" pov="nosfabrica" />);
      const tonight = {
        event: cal("e-tonight", "Bitcoin Liverpool Meetup", nowSec + 5 * 3600),
        author: author("c".repeat(64), "club"),
        rank: null,
      };
      const nextMonth = {
        event: cal("e-next-month", "Bitcoin Liverpool Conference", nowSec + 20 * DAY, [], "d".repeat(64)),
        author: author("d".repeat(64), "conf"),
        rank: null,
      };
      emit({ hits: [tonight] });
      await screen.findByTestId("event-card-e-tonight");
      emit({ hits: [tonight, nextMonth], eose: true, timeMs: 300 });
      await screen.findByTestId("event-card-e-next-month");
      await vi.waitFor(
        () =>
          expect(eventRsvpsMock).toHaveBeenCalledWith(expect.arrayContaining([expect.anything(), expect.anything()])),
        { timeout: 2000 },
      );
      expect(eventRsvpsMock).toHaveBeenCalledTimes(1);
    });

    // Luma's list is a timeline: a header per day, cards under it that lead
    // with the start time — the date is said once — and the guests who said
    // they are going, as faces with a count.
    it("is a timeline: a header per day with the date said once, cards led by their time, and who is going", async () => {
      setUrlTab("events");
      const addr = "31923:" + "c".repeat(64) + ":e-tonight";
      eventRsvpsMock.mockResolvedValue(
        new Map([[addr, { going: 3, faces: ["1".repeat(64), "2".repeat(64), "3".repeat(64)] }]]),
      );
      render(<SearchResults query="liverpool" pov="nosfabrica" />);
      emitEvents();
      await screen.findByTestId("event-card-e-tonight");
      const days = screen.getAllByTestId(/^event-day-/);
      expect(days).toHaveLength(2);
      expect(days[0]).toHaveTextContent(/Today|Tomorrow/);
      expect(days[1]).toHaveTextContent(
        new Date((nowSec + 20 * DAY) * 1000).toLocaleDateString(undefined, { month: "short" }),
      );
      // The date is in the header, not repeated on every card.
      expect(within(screen.getByTestId("event-card-e-tonight")).queryByTestId("event-date-tile")).toBeNull();
      await vi.waitFor(() => expect(eventRsvpsMock).toHaveBeenCalledWith(expect.arrayContaining([addr])));
      const going = await within(screen.getByTestId("event-card-e-tonight")).findByTestId("event-going-e-tonight");
      expect(going).toHaveTextContent("3 going");
      expect(going.querySelectorAll('[data-testid^="event-going-face-"]')).toHaveLength(3);
      expect(
        within(screen.getByTestId("event-card-e-next-month")).queryByTestId("event-going-e-next-month"),
      ).toBeNull();
    });

    // Benjamin, over the phone view: a header "Wed, Sep 2" led the Upcoming
    // shelf — a bird-walk series that started days ago and runs on for weeks.
    // Ongoing is not a date; the shelf says so. And the RSVP pill in the
    // card's corner was squeezing titles to "Kansas City Sovereign…" on a
    // phone, where the event page has the real button: it hides below sm and
    // the title takes the width.
    // A date-only event (31922) today starts at local midnight, before now: it is today's, not ongoing.
    it("a date-only event today is filed under Today, not Ongoing", async () => {
      setUrlTab("events");
      render(<SearchResults query="raystown" pov="nosfabrica" />);
      const pk = "c".repeat(64);
      const now = new Date();
      const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
      const fair = ev("e-fair", 31922, pk, "", [
        ["d", "fair"],
        ["title", "County Fair"],
        ["start", today],
      ]);
      emit({ hits: [{ event: fair, author: author(pk, "Raystown Events"), rank: null }], eose: true, timeMs: 120 });
      await screen.findByTestId("event-card-e-fair");
      const [day] = screen.getAllByTestId(/^event-day-/);
      expect(day.getAttribute("data-testid")).toBe(`event-day-${today}`);
      expect(day).toHaveTextContent("Today");
    });

    it('an event already running leads Upcoming under "Ongoing", and phones give the title its width', async () => {
      setUrlTab("events");
      render(<SearchResults query="raystown" pov="nosfabrica" />);
      const pk = "c".repeat(64);
      const running = ev("e-running", 31922, pk, "", [
        ["d", "walks"],
        ["title", "Migration Morning Bird Walks"],
        ["start", new Date((nowSec - 3 * DAY) * 1000).toISOString().slice(0, 10)],
        ["end", new Date((nowSec + 10 * DAY) * 1000).toISOString().slice(0, 10)],
      ]);
      const later = ev("e-later", 31923, pk, "", [
        ["d", "later"],
        ["title", "Juniata College Women's Soccer"],
        ["start", String(nowSec + 6 * DAY)],
        ["end", String(nowSec + 6 * DAY + 7200)],
      ]);
      emit({
        hits: [running, later].map((event) => ({ event, author: author(pk, "Raystown Events"), rank: null })),
        eose: true,
        timeMs: 120,
      });
      await screen.findByTestId("event-card-e-running");
      const days = screen.getAllByTestId(/^event-day-/);
      expect(days[0].getAttribute("data-testid")).toBe("event-day-ongoing");
      expect(days[0]).toHaveTextContent("Ongoing");
      expect(days[0].querySelector('[data-testid="day-header-tile"]')).toBeNull();
      expect(days[1]).not.toHaveTextContent("Ongoing");
      const card = screen.getByTestId("event-card-e-running");
      const corner = within(card).getByTestId("card-corner");
      expect((corner.firstElementChild as HTMLElement).className).toMatch(/hidden sm:inline-flex/);
      const title = within(card).getByText("Migration Morning Bird Walks");
      expect(title.className).toMatch(/sm:pr-24/);
      expect(title.className).not.toMatch(/(^|\s)pr-24/);
    });

    it("Past flips to what already happened, newest first", async () => {
      setUrlTab("events");
      render(<SearchResults query="liverpool" pov="nosfabrica" />);
      emitEvents();
      await screen.findByTestId("event-card-e-tonight");
      fireEvent.click(screen.getByTestId("event-facet-past"));
      const cards = screen.getAllByTestId(/^event-card-/);
      expect(cards.map((c) => c.getAttribute("data-testid"))).toEqual(["event-card-e-last-week"]);
    });

    it("with nothing upcoming, shows past events and says so instead of an empty page", async () => {
      setUrlTab("events");
      render(<SearchResults query="liverpool" pov="nosfabrica" />);
      emit({
        hits: [
          {
            event: cal("e-old", "Bitcoin Liverpool Meetup (Aug)", nowSec - 7 * DAY),
            author: author("c".repeat(64), "club"),
            rank: null,
          },
        ],
        eose: true,
        timeMs: 300,
      });
      await screen.findByTestId("event-card-e-old");
      expect(screen.getByTestId("event-facets-note")).toHaveTextContent(/No upcoming events.*showing past/i);
    });

    // An upcoming event's one action is "I'm going" — a NIP-52 RSVP on
    // Nostr, no calendar vendor (Benjamin: "I don't want this to go to
    // Google"). Past events with a recording offer the replay instead.
    it("upcoming cards offer I'm going; past cards with a recording offer the replay", async () => {
      setUrlTab("events");
      render(<SearchResults query="liverpool" pov="nosfabrica" />);
      emit({
        hits: [
          { event: cal("e-up", "Meetup", nowSec + DAY), author: null, rank: null },
          {
            event: cal("e-rec", "Talk", nowSec - DAY, [["recording", "https://youtu.be/abc12345"]]),
            author: null,
            rank: null,
          },
        ],
        eose: true,
        timeMs: 300,
      });
      const up = await screen.findByTestId("event-card-e-up");
      expect(within(up).getByTestId("event-rsvp")).toHaveTextContent(/I'm going/);
      expect(within(up).queryByTestId("event-open-e-up")).toBeNull();
      expect(up.querySelector('a[href*="google"]')).toBeNull();
      fireEvent.click(screen.getByTestId("event-facet-past"));
      expect(screen.getByTestId("event-open-e-rec").getAttribute("href")).toBe("https://youtu.be/abc12345");
      expect(screen.getByTestId("event-open-e-rec")).toHaveTextContent(/replay/i);
    });

    // Event Index files feed events as items on its Events list (kind 39999),
    // not as NIP-52 events. The tab shows them as events: who hosts is the
    // feed's organizer, and there is no RSVP to send (the item has none).
    const item = (id: string, title: string, start: number, extra: string[][] = []) =>
      ev(id, 39999, "b".repeat(64), "", [
        ["d", id],
        ["z", "39998:b83a28b7e4e5d20bd960c5faeb6625f95529166b8bdb045d42634a2f35919450:events"],
        ["title", title],
        ["start", String(start)],
        ["location", "Austin, TX"],
        ["organizer", "PubKey"],
        ...extra,
      ]);

    it("shows Event Index's list items as events, hosted by the feed's organizer", async () => {
      setUrlTab("events");
      render(<SearchResults query="pubkey" pov="nosfabrica" />);
      emit({
        hits: [
          {
            event: item("i-trivia", "Trivia Night", nowSec + DAY),
            author: author("b".repeat(64), "index"),
            rank: null,
          },
        ],
        eose: true,
        timeMs: 300,
      });
      const card = await screen.findByTestId("event-card-i-trivia");
      expect(card).toHaveTextContent("Trivia Night");
      expect(card).toHaveTextContent("Austin, TX");
      expect(within(card).getByTestId("event-host-i-trivia")).toHaveTextContent("By PubKey");
      expect(card).not.toHaveTextContent(/By\s*index/);
      expect(within(card).queryByTestId("event-rsvp")).toBeNull();
    });

    it("shows an event once when an item names a NIP-52 copy of it", async () => {
      setUrlTab("events");
      render(<SearchResults query="pubkey" pov="nosfabrica" />);
      const start = nowSec + DAY;
      emit({
        hits: [
          { event: cal("e-copy", "Trivia at PubKey", start + 3600), author: null, rank: null },
          {
            event: item("i-trivia", "Trivia Night", start, [["a", `31923:${"c".repeat(64)}:e-copy`, "", "copy"]]),
            author: null,
            rank: null,
          },
        ],
        eose: true,
        timeMs: 300,
      });
      await screen.findByTestId("event-card-i-trivia");
      expect(screen.queryByTestId("event-card-e-copy")).toBeNull();
    });
  });

  // Benjamin: reviews, reviewer faces and quotes stay OFF the search cards —
  // they live on the app page. A card is icon, name, summary, chips, publisher.
  it("app cards carry no reviews, faces or quotes, whatever the network said", async () => {
    setUrlTab("apps");
    endorsementsMock.mockReturnValue({
      address: "32267:" + "9".repeat(64) + ":com.vitorpamplona.amethyst",
      reviews: [{ id: "r1", pubkey: "1".repeat(64), text: "love it", at: 1, version: null, k: "32267", kind: 1111 }],
      reviewCount: 14,
      zaps: [],
      zapCount: 101,
      collectionCount: 46,
    });
    render(<SearchResults query="amethyst" pov="nosfabrica" />);
    const app = ev("app1", 32267, "9".repeat(64), "", [
      ["d", "com.vitorpamplona.amethyst"],
      ["name", "Amethyst"],
      ["summary", "The all-in-one Nostr client"],
    ]);
    emit({ hits: [{ event: app, author: author(app.pubkey, "Amethyst"), rank: null }], eose: true, timeMs: 200 });
    await screen.findByTestId("app-card-app1");
    expect(screen.queryByTestId("app-endorsements-app1")).toBeNull();
    expect(screen.queryByTestId("app-endorsement-quote-app1")).toBeNull();
    expect(screen.getByTestId("app-card-app1")).not.toHaveTextContent(/Reviewed by|collection/);
    expect(endorsementsMock).not.toHaveBeenCalled();
  });

  // Benjamin's review catch: People cards rendered bare — no ring, no coin,
  // no tier word — because relay hits carry wotRank null (rank is order-only
  // on the wire). The verification chrome must feed from the same per-author
  // score source the note cards already use, so the user's display settings
  // apply on EVERY tab.
  it("people cards get verification chrome from the author-score source", async () => {
    setUrlTab("people");
    render(<SearchResults query="jack" pov="nosfabrica" />);
    const p = person("p1", "b".repeat(64), "jack");
    emit({
      hits: [{ event: p, author: { ...author(p.pubkey, "jack"), wotRank: null }, rank: null }],
      eose: true,
      timeMs: 100,
    });
    await screen.findByText("jack");
    // The coin (whatever display mode renders it as) carries the accessible
    // verification label — present only when a score reached the card.
    expect(screen.getByLabelText(/Verification/)).toBeInTheDocument();
  });

  it("renders note hits as note cards with the hydrated author shown", async () => {
    setUrlTab("notes");
    render(<SearchResults query="bitcoin" pov="nosfabrica" />);
    const note = ev("n1", 1, "c".repeat(64), "gm, bitcoin is doing fine");
    emit({
      hits: [{ event: note, author: author(note.pubkey, "carol"), rank: null }],
      eose: true,
      timeMs: 300,
    });
    // The note body renders, and the multi-author feed shows who wrote it.
    expect(await screen.findByText(/bitcoin is doing fine/)).toBeInTheDocument();
    expect(screen.getByText("carol")).toBeInTheDocument();
  });

  it("renders article hits as article cards by title", async () => {
    setUrlTab("articles");
    render(<SearchResults query="mining" pov="nosfabrica" />);
    const article = ev("a1", 30023, "d".repeat(64), "long form body", [
      ["d", "my-article"],
      ["title", "The State of Mining"],
    ]);
    emit({ hits: [{ event: article, author: author(article.pubkey, "dave"), rank: null }], eose: true, timeMs: 300 });
    expect(await screen.findByText("The State of Mining")).toBeInTheDocument();
  });

  /**
   * The team, on NIPs in search: show a way to narrow to specs only when a
   * search actually matched some ("not for honey"), and no new kind filter in
   * the tab row. So: the Shop tab's chips, inside Articles, only when the
   * results mix more than one kind of article.
   */
  it("Articles offers type chips only when the results mix types, and Specs narrows to the specs", async () => {
    setUrlTab("articles");
    render(<SearchResults query="dvm" pov="nosfabrica" />);
    const pk = "d".repeat(64);
    const hit = (id: string, kind: number, title: string) => ({
      event: ev(id, kind, pk, "body", [
        ["d", id],
        ["title", title],
      ]),
      author: author(pk, "russell"),
      rank: null,
    });
    emit({
      hits: [hit("a1", 30023, "Building a DVM"), hit("s1", 30817, "Scheduler DVM"), hit("a2", 30023, "DVMs explained")],
      eose: true,
      timeMs: 200,
    });
    await screen.findByText("Scheduler DVM");

    const facets = screen.getByTestId("article-facets");
    expect(within(facets).getByTestId("article-facet-spec")).toHaveTextContent("Specs");
    expect(within(facets).getByTestId("article-facet-article")).toHaveTextContent("Articles");
    expect(within(facets).queryByTestId("article-facet-wiki")).toBeNull(); // no wiki page in these results
    expect(within(facets).getByTestId("article-facet-spec")).not.toHaveTextContent(/\d/);

    fireEvent.click(within(facets).getByTestId("article-facet-spec"));
    expect(screen.getByText("Scheduler DVM")).toBeInTheDocument();
    expect(screen.queryByText("Building a DVM")).toBeNull();
    expect(screen.getByTestId("text-search-stats")).toHaveTextContent("1 of 3 match");
  });

  it("a query that finds only articles shows no type chips", async () => {
    setUrlTab("articles");
    render(<SearchResults query="honey" pov="nosfabrica" />);
    const pk = "d".repeat(64);
    emit({
      hits: [
        {
          event: ev("h1", 30023, pk, "body", [
            ["d", "h1"],
            ["title", "Raw honey"],
          ]),
          author: author(pk, "bee"),
          rank: null,
        },
      ],
      eose: true,
      timeMs: 200,
    });
    await screen.findByText("Raw honey");
    expect(screen.queryByTestId("article-facets")).toBeNull();
  });

  it("renders a live event with its status pill and title", async () => {
    setUrlTab("live");
    render(<SearchResults query="conf" pov="nosfabrica" />);
    const live = {
      ...ev("l1", 30311, "e".repeat(64), "", [
        ["d", "stream-1"],
        ["title", "Nostr Dev Call"],
        ["status", "live"],
      ]),
      created_at: Math.floor(Date.now() / 1000),
    };
    emit({ hits: [{ event: live, author: author(live.pubkey, "erin"), rank: null }], eose: true, timeMs: 200 });
    expect(await screen.findByText("Nostr Dev Call")).toBeInTheDocument();
    expect(screen.getByTestId("live-status-l1")).toHaveTextContent(/live/i);
  });

  // Benjamin: "when users are searching live it needs to be laid out like
  // YouTube or Twitch… simple, less is more". The thumbnail is the card: a
  // grid of 16:9 posters wearing a LIVE pill with the viewer count and how
  // long it has been on; the title and the channel below — the streamer the
  // `p host` tag names, never the platform that published. Three shelves,
  // Live · Upcoming · Replays, live sorted by viewers; an ended stream is a
  // replay only after its recording answers; closed rooms never show.
  it("the Live tab is a YouTube-style grid with LIVE pills, viewers, time on air, the host as channel, and Live · Upcoming · Replays shelves", async () => {
    const now = Math.floor(Date.now() / 1000);
    const platform = "e".repeat(64);
    const host = "f".repeat(64);
    profileMapMock.set(host, { name: "erin", picture: "https://img/erin.jpg" });
    setUrlTab("live");
    render(<SearchResults query="" pov="nosfabrica" />);
    // Every fixture is freshly published: a "live" nobody updated in a week is stale by design.
    const mk = (id: string, kind: number, tags: string[][]) => ({
      ...ev(id, kind, platform, "", [["d", id], ...tags]),
      created_at: now,
    });
    const hits = [
      mk("l2", 30311, [
        ["title", "Chill Radio"],
        ["status", "live"],
        ["current_participants", "5"],
        ["starts", String(now - 3 * 86_400)],
        ["t", "radio"],
      ]),
      mk("l1", 30311, [
        ["title", "Nostr Dev Call"],
        ["status", "live"],
        ["image", "https://img/dev.jpg"],
        ["current_participants", "23"],
        ["starts", String(now - (2 * 3600 + 15 * 60))],
        ["t", "streaming"],
        ["t", "tech"],
        ["p", host, "wss://r", "host"],
      ]),
      mk("r1", 30311, [
        ["title", "Yesterday's show"],
        ["status", "ended"],
        ["recording", "https://rec.ok/r1.m3u8"],
      ]),
      mk("r2", 30311, [
        ["title", "Lost show"],
        ["status", "ended"],
        ["recording", "https://rec.dead/r2.m3u8"],
      ]),
      mk("e1", 30311, [
        ["title", "Gone"],
        ["status", "ended"],
      ]),
      mk("m1", 30313, [
        ["title", "Grounded Value"],
        ["status", "planned"],
        ["starts", String(now + 3 * 3600)],
      ]),
      mk("c1", 30312, [
        ["status", "closed"],
        ["room", "x"],
      ]),
    ].map((event) => ({ event, author: author(platform, "zap.stream"), rank: null }));
    emit({ hits, eose: true, timeMs: 300 });

    const grid = await screen.findByTestId("container-search-results");
    expect(grid.className).toMatch(/grid/);
    const tiles = () =>
      [...grid.querySelectorAll('[data-testid^="live-tile-"]')].map((n) => n.getAttribute("data-testid"));
    // Live first, most watched first.
    expect(tiles()).toEqual(["live-tile-l1", "live-tile-l2"]);
    const l1 = screen.getByTestId("live-tile-l1");
    expect(within(l1).queryByTestId("kind-pill")).toBeNull(); // the Live tab says it
    expect(within(l1).getByTestId("live-status-l1")).toHaveTextContent(/LIVE/);
    expect(within(l1).getByTestId("live-status-l1")).toHaveTextContent("23");
    expect(within(l1).getByTestId("live-onair-l1")).toHaveTextContent("2h 15m");
    expect(screen.queryByTestId("live-onair-l2")).toBeNull();
    expect((l1.querySelector("img") as HTMLImageElement).src).toBe("https://img/dev.jpg");
    await vi.waitFor(() => expect(l1).toHaveTextContent("erin"));
    expect(l1).not.toHaveTextContent("zap.stream");
    // One quiet category, the generic platform words dropped.
    expect(l1).toHaveTextContent("tech");
    expect(l1).not.toHaveTextContent("streaming");
    expect(l1.querySelector("a")?.getAttribute("href")).toMatch(/^\/e\//);

    // Shelves with counts; Replays counts only the recording that answered.
    const facets = screen.getByTestId("live-facets");
    expect(within(facets).getByTestId("live-facet-live")).toHaveAttribute("aria-pressed", "true");
    expect(within(facets).getByTestId("live-facet-live")).toHaveTextContent("Live 2");
    expect(within(facets).getByTestId("live-facet-upcoming")).toHaveTextContent("Upcoming 1");
    await vi.waitFor(() => expect(within(facets).getByTestId("live-facet-replays")).toHaveTextContent("Replays 1"));

    fireEvent.click(within(facets).getByTestId("live-facet-upcoming"));
    expect(tiles()).toEqual(["live-tile-m1"]);
    expect(within(screen.getByTestId("live-tile-m1")).getByTestId("live-status-m1")).toHaveTextContent(/Upcoming/);
    fireEvent.click(within(facets).getByTestId("live-facet-replays"));
    expect(tiles()).toEqual(["live-tile-r1"]);
    expect(within(screen.getByTestId("live-tile-r1")).getByTestId("live-status-r1")).toHaveTextContent(/Replay/);
    for (const gone of ["r2", "e1", "c1"]) expect(screen.queryByTestId(`live-tile-${gone}`)).toBeNull();
  });

  it("a stream nothing can play never reaches the grid, viewer counts read compact, and the category yields the row to the host on phones", async () => {
    const now = Math.floor(Date.now() / 1000);
    const platform = "e".repeat(64);
    setUrlTab("live");
    render(<SearchResults query="" pov="nosfabrica" />);
    const mk = (id: string, tags: string[][]) => ({
      ...ev(id, 30311, platform, "", [["d", id], ...tags]),
      created_at: now,
    });
    const hits = [
      // Probed 2026-09-05: a QA event with a fake count and an ftp:// stream topped the grid.
      mk("q1", [
        ["title", "QA: non-web streaming scheme"],
        ["status", "live"],
        ["current_participants", "99999"],
        ["streaming", "ftp://example.com/not-a-web-url"],
      ]),
      mk("l3", [
        ["title", "Big Show"],
        ["status", "live"],
        ["current_participants", "12345"],
        ["streaming", "https://cdn/x.m3u8"],
        ["t", "music"],
      ]),
      mk("l4", [
        ["title", "Small Show"],
        ["status", "live"],
        ["current_participants", "7"],
        ["streaming", "https://cdn/y.m3u8"],
      ]),
    ].map((event) => ({ event, author: author(platform, "zap.stream"), rank: null }));
    emit({ hits, eose: true, timeMs: 300 });

    const grid = await screen.findByTestId("container-search-results");
    const tiles = [...grid.querySelectorAll('[data-testid^="live-tile-"]')].map((n) => n.getAttribute("data-testid"));
    expect(tiles).toEqual(["live-tile-l3", "live-tile-l4"]);
    expect(within(screen.getByTestId("live-facets")).getByTestId("live-facet-live")).toHaveTextContent("Live 2");
    const l3 = screen.getByTestId("live-tile-l3");
    expect(within(l3).getByTestId("live-status-l3")).toHaveTextContent("12.3k");
    expect(within(l3).getByTestId("live-status-l3")).not.toHaveTextContent("12345");
    // 46 of 66 host names were cut to make room for "· video-games" on a
    // 166px tile: on phones the category hides and the name has the row.
    const category = within(l3).getByText(/· music/);
    expect(category).toHaveClass("hidden");
    expect(category).toHaveClass("sm:inline");
  });

  // Benjamin, over two "live" tiles with no picture and no stream: "events
  // showing up as live with no thumbnails, no video replay either — we should
  // fix this so users don't get confused". A live nobody updated in a week is
  // gone; one a day old shows only once its stream answers; a poster that is
  // not a picture gives way to the channel's own art.
  it("stale live events never show, an old one must prove its stream, and a broken poster falls back to the channel", async () => {
    const now = Math.floor(Date.now() / 1000);
    setUrlTab("live");
    render(<SearchResults query="joe martin" pov="nosfabrica" />);
    const mk = (id: string, ageSec: number, tags: string[][]) => ({
      ...ev(id, 30311, "e".repeat(64), "", [["d", id], ["title", `Show ${id}`], ["status", "live"], ...tags]),
      created_at: now - ageSec,
    });
    const hits = [
      mk("fresh", 600, [
        ["streaming", "https://rec.dead/fresh.m3u8"],
        ["image", "https://www.venue.example/joe-martin"],
      ]),
      mk("stale", 78 * 86_400, [["streaming", "https://rec.ok/stale.m3u8"]]),
      mk("oldok", 2 * 86_400, [["streaming", "https://rec.ok/old.m3u8"]]),
      mk("olddead", 2 * 86_400, [["streaming", "https://rec.dead/old.m3u8"]]),
    ].map((event) => ({
      event,
      author: { ...author("e".repeat(64), "tunestr"), picture: "https://img/tunestr.jpg" },
      rank: null,
    }));
    emit({ hits, eose: true, timeMs: 300 });

    const fresh = await screen.findByTestId("live-tile-fresh");
    // Fresh is trusted without a check, dead manifest or not.
    expect(fresh).toBeInTheDocument();
    await vi.waitFor(() => expect(screen.getByTestId("live-tile-oldok")).toBeInTheDocument());
    expect(screen.queryByTestId("live-tile-stale")).toBeNull();
    expect(screen.queryByTestId("live-tile-olddead")).toBeNull();
    expect(screen.getByTestId("live-facet-live")).toHaveTextContent("Live 2");

    // The venue's web page is not a picture: when it fails, the channel's art stands in.
    const poster = fresh.querySelector("img") as HTMLImageElement;
    expect(poster.src).toBe("https://www.venue.example/joe-martin");
    fireEvent.error(poster);
    const art = within(fresh).getByTestId("live-art-fresh");
    expect(art.querySelector("img")?.getAttribute("src")).toBe("https://img/tunestr.jpg");
  });

  // When every stream the words matched is stale or unrecorded, the tab must
  // say so — never a blank page under a count of eleven.
  it("the Live tab says when nothing matched is live, upcoming or replayable", async () => {
    const now = Math.floor(Date.now() / 1000);
    setUrlTab("live");
    render(<SearchResults query="joe martin" pov="nosfabrica" />);
    const stale = {
      ...ev("stale", 30311, "e".repeat(64), "", [
        ["d", "stale"],
        ["title", "Joe Martin - Live from Barnoldswick"],
        ["status", "live"],
        ["streaming", "https://rec.dead/x.m3u8"],
      ]),
      created_at: now - 900 * 86_400,
    };
    const gone = {
      ...ev("gone", 30311, "e".repeat(64), "", [
        ["d", "gone"],
        ["title", "Nostrville"],
        ["status", "ended"],
      ]),
      created_at: now - 300 * 86_400,
    };
    emit({
      hits: [stale, gone].map((event) => ({ event, author: author(event.pubkey, "tunestr"), rank: null })),
      eose: true,
      timeMs: 300,
    });
    const empty = await screen.findByTestId("live-empty");
    expect(empty).toHaveTextContent(/nothing live/i);
    expect(empty).toHaveTextContent(/2 past streams/i);
    expect(screen.queryByTestId("live-facets")).toBeNull();
    expect(screen.queryByTestId("container-no-results")).toBeNull();
  });

  // Benjamin: musicians like Ainsley Costello should have their songs show up
  // as playable through search. Kind 31337 is the native track (Wavlake,
  // Stemstr, Tunestr — 8.6k on the relay), but the kind is also abused for
  // game state and ad-skip data, so a track is only a track when it has a
  // title and something to play.
  it("the Music tab plays native tracks in place and drops the kind's junk", async () => {
    setUrlTab("music");
    render(<SearchResults query="jazz" pov="nosfabrica" />);
    const main = [...allStreams].reverse()[0];
    expect(main.params.tab).toBe("music");

    const nova = "d".repeat(64);
    const track = ev("t1", 31337, nova, "", [
      ["d", "old-carbon"],
      ["title", "Old Carbon"],
      ["artist", "NOVA"],
      ["media", "https://renaissancemachine.ai/music/2026-08-05-old-carbon.mp3"],
      ["image", "https://renaissancemachine.ai/music/old-carbon.jpg"],
      ["duration", "214"],
      ["t", "jazz"],
    ]);
    const junk = ev("t2", 31337, "e".repeat(64), '{"players":[{"id":"p1","name":"Dylan"}]}', [["d", "TOMB-7703"]]);
    emit({
      hits: [
        { event: track, author: author(nova, "NOVA"), rank: null },
        { event: junk, author: null, rank: null },
      ],
      eose: true,
      timeMs: 150,
    });

    const card = await screen.findByTestId("track-card-t1");
    expect(within(card).queryByTestId("kind-pill")).toBeNull(); // the Music tab says it
    expect(card).toHaveTextContent("Old Carbon");
    expect(card).toHaveTextContent("NOVA");
    // The cover is the play button — the same inline player the profile page uses.
    expect(within(card).getByTestId("track-play")).toHaveAttribute("aria-label", "Play");
    // Rows, not boxes: a list of songs reads like Spotify's, hairlines between rows.
    expect(card.className).not.toMatch(/border|rounded-2xl|px-2/);
    expect(within(card).getByTestId("embedded-track").className).not.toMatch(/\bborder\b/);
    expect(card.parentElement?.className).toMatch(/divide-y/);
    expect(screen.queryByTestId("track-card-t2")).toBeNull();
    expect(screen.queryByText(/TOMB-7703/)).toBeNull();
  });

  // The public profile's "View all" on Audio hands the search from:npub…:
  // that person's card on top and their whole catalogue — the one relay
  // track beside the six on Wavlake (Joe Martin, 2026-09-05) — with no text
  // search for the words "from:npub…" at Wavlake.
  it("a Music search scoped to a person shows their artist card and their whole catalogue", async () => {
    const joe = "e".repeat(64);
    const npub = nip19.npubEncode(joe);
    catalogueMock.mockImplementation((pk) =>
      pk === joe
        ? {
            artist: { id: "art-1", name: "Joe Martin", url: "https://wavlake.com/joe-martin", artistNpub: npub },
            songs: [
              wavlakeSong("w1", "Hand Me Down Heart", "Joe Martin"),
              wavlakeSong("w2", "Checkmate", "Joe Martin"),
            ],
            loading: false,
          }
        : { artist: null, songs: [], loading: false },
    );
    setUrlTab("music");
    render(<SearchResults query={`from:${npub}`} pov="nosfabrica" />);
    const track = ev("j1", 31337, joe, "", [
      ["d", "j1"],
      ["title", "High Gravity"],
      ["artist", "Joe Martin"],
      ["media", "https://cdn/hg.mp3"],
    ]);
    emit({ hits: [{ event: track, author: author(joe, "Joe Martin"), rank: null }], eose: true, timeMs: 150 });

    const top = await screen.findByTestId("music-top-result");
    expect(top).toHaveAttribute("data-kind", "artist");
    expect(top).toHaveTextContent("Joe Martin");
    expect(top).toHaveTextContent("3 songs");
    const songs = screen.getByTestId("music-songs");
    within(songs).getByTestId("track-card-j1");
    within(songs).getByTestId("wavlake-song-wavlake:w1");
    within(songs).getByTestId("wavlake-song-wavlake:w2");
    expect(wavlakeCatalogueMock).not.toHaveBeenCalledWith(expect.stringContaining("from:"));
    catalogueMock.mockImplementation(() => ({ artist: null, songs: [], loading: false }));
  });

  // Words typed beside the person chip search within their music: the
  // catalogue narrows by title, the artist stays on top, and Wavlake is never
  // asked for the raw key.
  it("words beside a person scope narrow that person's catalogue by title", async () => {
    const joe = "e".repeat(64);
    const npub = nip19.npubEncode(joe);
    catalogueMock.mockImplementation((pk) =>
      pk === joe
        ? {
            artist: { id: "art-1", name: "Joe Martin", url: "https://wavlake.com/joe-martin", artistNpub: npub },
            songs: [
              wavlakeSong("w1", "Hand Me Down Heart", "Joe Martin"),
              wavlakeSong("w2", "Checkmate", "Joe Martin"),
            ],
            loading: false,
          }
        : { artist: null, songs: [], loading: false },
    );
    setUrlTab("music");
    render(<SearchResults query={`from:${npub} check`} pov="nosfabrica" />);
    emit({ hits: [], eose: true, timeMs: 150 });

    const top = await screen.findByTestId("music-top-result");
    expect(top).toHaveTextContent("Joe Martin");
    const songs = screen.getByTestId("music-songs");
    within(songs).getByTestId("wavlake-song-wavlake:w2");
    expect(within(songs).queryByTestId("wavlake-song-wavlake:w1")).toBeNull();
    expect(wavlakeCatalogueMock).not.toHaveBeenCalledWith(expect.stringContaining("from:"));
    catalogueMock.mockImplementation(() => ({ artist: null, songs: [], loading: false }));
  });

  // Probed 2026-09-05, "Ainsley Costello" under the house lens: 38 of the 40
  // newest notes came from two aéPiot spam accounts scoring 0 and 0.0198 — the
  // relay's lens let them through. Search holds the verified line itself, says
  // how many it held back, and "Show everyone" (Include spam) lifts it.
  describe("the search floor", () => {
    const SPAM = "3".repeat(64);
    const REAL = "5".repeat(64);
    const spamNote = () => ev("s1", 1, SPAM, "#STRANGE #OCCASION https://aepiot.com/?q=strange", []);
    const realNote = () => ev("r1", 1, REAL, "Share Your Bitcoin Journey Ep 15 is live.", []);
    const both = () => [
      { event: spamNote(), author: author(SPAM, "aéPiot"), rank: null },
      { event: realNote(), author: author(REAL, "David"), rank: null },
    ];

    it("an account below the verified line stays off the page; the page says so; Show everyone lifts the floor", async () => {
      scoreOfMock.mockImplementation((pk) => (pk === SPAM ? 0.0198 : 0.85));
      const rewrite = vi.fn();
      setUrlTab("notes");
      render(<SearchResults query="ainsley" pov="nosfabrica" onQueryRewrite={rewrite} />);
      emit({ hits: both(), eose: true, timeMs: 150 });
      await screen.findByText(/Share Your Bitcoin Journey/);
      expect(screen.queryByText(/aepiot/)).toBeNull();
      const notice = screen.getByTestId("search-floor-notice");
      expect(notice).toHaveTextContent(/1 result hidden/);
      fireEvent.click(within(notice).getByTestId("search-floor-show-all"));
      expect(rewrite).toHaveBeenCalledWith("ainsley include:spam");
    });

    it("Include spam shows everyone, and the page has nothing to confess", async () => {
      scoreOfMock.mockImplementation((pk) => (pk === SPAM ? 0.0198 : 0.85));
      setUrlTab("notes");
      render(<SearchResults query="ainsley include:spam" pov="nosfabrica" onQueryRewrite={vi.fn()} />);
      emit({ hits: both(), eose: true, timeMs: 150 });
      await screen.findByText(/aepiot/);
      expect(screen.queryByTestId("search-floor-notice")).toBeNull();
    });

    it("under a person's own perspective the floor is off — their lens, their view", async () => {
      scoreOfMock.mockImplementation((pk) => (pk === SPAM ? 0.0198 : 0.85));
      setUrlTab("notes");
      render(<SearchResults query="ainsley" pov="mywot" userPubkey={"9".repeat(64)} onQueryRewrite={vi.fn()} />);
      emit({ hits: both(), eose: true, timeMs: 150 });
      await screen.findByText(/aepiot/);
      expect(screen.queryByTestId("search-floor-notice")).toBeNull();
    });

    it("when the floor hides everything, the empty page still says so and offers everyone", async () => {
      scoreOfMock.mockImplementation((pk) => (pk === SPAM ? 0.0198 : 0.85));
      const rewrite = vi.fn();
      setUrlTab("people");
      render(<SearchResults query="web 4.0 semantic layer" pov="nosfabrica" onQueryRewrite={rewrite} />);
      emit({
        hits: [
          {
            event: ev("k0", 0, SPAM, JSON.stringify({ name: "Web 4.0 Semantic Layer" }), []),
            author: author(SPAM, "Web 4.0 Semantic Layer"),
            rank: null,
          },
        ],
        eose: true,
        timeMs: 150,
      });
      const notice = await screen.findByTestId("search-floor-notice");
      expect(notice).toHaveTextContent(/1 result hidden/);
      expect(screen.getByTestId("container-no-results")).toBeInTheDocument();
      fireEvent.click(within(notice).getByTestId("search-floor-show-all"));
      expect(rewrite).toHaveBeenCalledWith("web 4.0 semantic layer include:spam");
    });

    it("a score still loading is no verdict — the hit stays until the house has spoken", async () => {
      scoreOfMock.mockImplementation((pk) => (pk === SPAM ? undefined : 0.85));
      setUrlTab("notes");
      render(<SearchResults query="ainsley" pov="nosfabrica" onQueryRewrite={vi.fn()} />);
      emit({ hits: both(), eose: true, timeMs: 150 });
      await screen.findByText(/aepiot/);
      expect(screen.queryByTestId("search-floor-notice")).toBeNull();
    });
  });

  // Browse led with "QA storage fixture qa41" and "Test Blossom" — Fanfares'
  // QA bot and blob tests publish the kind. Not songs anyone searched for.
  it("the Music tab drops QA and test publications", async () => {
    setUrlTab("music");
    render(<SearchResults query="" pov="nosfabrica" />);
    const qa = ev("qa1", 31337, "5".repeat(64), "", [
      ["d", "qa41"],
      ["title", "QA storage fixture qa41 #2"],
      ["artist", "ff-qa-creator"],
      ["t", "fanfares-qa"],
      ["media", "https://blossom.test/qa41.mp3"],
    ]);
    const song = ev("s1", 31337, "6".repeat(64), "", [
      ["d", "ten"],
      ["title", "Ten Bottles"],
      ["artist", "NOVA"],
      ["t", "ambient-folk"],
      ["media", "https://renaissancemachine.ai/music/ten.mp3"],
    ]);
    emit({
      hits: [qa, song].map((event) => ({ event, author: author(event.pubkey, "x"), rank: null })),
      eose: true,
      timeMs: 90,
    });
    await screen.findByTestId("track-card-s1");
    expect(screen.queryByTestId("track-card-qa1")).toBeNull();
  });

  // Benjamin: "should it feel like a Spotify?" Before any words, Spotify shows
  // a home, not a list. Ours leads with what people are paying for — Wavlake's
  // top tracks by sats this week, as cover tiles — with genre chips that re-ask
  // the chart, and the newest native tracks below as the queue.
  it("the Music tab, before any words, is a discovery front: Trending tiles, genre chips, New on Nostr rows", async () => {
    wavlakeTrendingMock.mockResolvedValue([
      wavlakeSong("c1", "Carnival (Live recording)", "Sara Jade", { sats: 7777 }),
      wavlakeSong("i1", "Ikigai", "Aaron Koenig", { sats: 15000 }),
    ]);
    setUrlTab("music");
    render(<SearchResults query="" pov="nosfabrica" />);
    const song = ev("s1", 31337, "6".repeat(64), "", [
      ["d", "ten"],
      ["title", "Ten Bottles"],
      ["artist", "NOVA"],
      ["t", "ambient-folk"],
      ["media", "https://renaissancemachine.ai/music/ten.mp3"],
    ]);
    emit({ hits: [{ event: song, author: author(song.pubkey, "NOVA"), rank: null }], eose: true, timeMs: 90 });

    const trending = await screen.findByTestId("music-trending");
    expect(trending).toHaveTextContent("Trending on Wavlake");
    const tile = within(trending).getByTestId("music-tile-wavlake:c1");
    expect(tile).toHaveTextContent("Carnival (Live recording)");
    expect(tile).toHaveTextContent("Sara Jade");
    expect(tile).toHaveTextContent("7.8k sats");
    expect(within(tile).getByRole("button", { name: "Play" })).toBeInTheDocument();
    expect((tile.querySelector("img") as HTMLImageElement).src).toBe("https://img/c1.jpg");
    expect(wavlakeTrendingMock.mock.calls[0]?.[0]?.genre).toBeUndefined();

    const fresh = screen.getByTestId("music-new");
    expect(fresh).toHaveTextContent("New on Nostr");
    expect(within(fresh).getByTestId("track-card-s1")).toHaveTextContent("Ten Bottles");

    // A genre chip re-asks the chart for that genre.
    const rock = screen.getByTestId("music-genre-rock");
    fireEvent.click(rock);
    await vi.waitFor(() => expect(wavlakeTrendingMock).toHaveBeenLastCalledWith({ genre: "rock" }));
    expect(rock).toHaveAttribute("aria-pressed", "true");
  });

  // With words, Spotify's anatomy: the artist as the Top result when a name
  // matches, Songs as rows from both sources, Artists as faces with their
  // trust rings, Albums as Wavlake tiles — and the results' own genres as chips.
  it("with words, Music groups results: Top result, Songs, Artists with rings, Albums, genre chips", async () => {
    wavlakeCatalogueMock.mockResolvedValue({
      // Live decoy: Wavlake led "nova" with Freddy Donovan — the letters inside a word.
      artists: [
        { id: "fr3d", name: "Freddy Donovan", url: "https://wavlake.com/freddy-donovan", artistNpub: "" },
        {
          id: "a1",
          name: "NOVA Sound System",
          url: "https://wavlake.com/nova-sound-system",
          artworkUrl: "https://img/nova.jpg",
          artistNpub: "",
        },
      ],
      albums: [
        {
          id: "al1",
          title: "Deep Space",
          artist: "NOVA Sound System",
          artworkUrl: "https://img/deep.jpg",
          url: "https://wavlake.com/album/al1",
        },
      ],
      songs: [wavlakeSong("w1", "Orbit", "NOVA Sound System")],
    });
    setUrlTab("music");
    render(<SearchResults query="nova" pov="nosfabrica" />);
    const nova = "d".repeat(64);
    const mk = (id: string, title: string, genre: string) =>
      ev(id, 31337, nova, "", [
        ["d", id],
        ["title", title],
        ["artist", "NOVA"],
        ["t", genre],
        ["media", `https://renaissancemachine.ai/music/${id}.mp3`],
        ["image", `https://renaissancemachine.ai/music/${id}.jpg`],
      ]);
    const hits = [mk("g1", "Old Carbon", "jazz"), mk("g2", "Duende", "jazz"), mk("g3", "Fulgurite", "post-rock")].map(
      (event) => ({ event, author: author(nova, "NOVA"), rank: null }),
    );
    emit({ hits, eose: true, timeMs: 150 });

    const top = await screen.findByTestId("music-top-result");
    expect(top).toHaveAttribute("data-kind", "artist");
    // The person on Nostr wins at equal strength: "NOVA" IS the words; the catalogue's NOVA Sound System only starts with them.
    expect(top).toHaveTextContent("NOVA");
    expect(top).toHaveTextContent("3 songs");
    expect(top).not.toHaveTextContent("Freddy Donovan");
    expect(top).not.toHaveTextContent("NOVA Sound System");
    expect(within(top).getByTestId("music-top-play")).toHaveAttribute("aria-label", "Play");

    const songs = screen.getByTestId("music-songs");
    expect(songs).toHaveTextContent("Songs");
    expect(songs).toHaveTextContent("4");
    within(songs).getByTestId("track-card-g1");
    within(songs).getByTestId("wavlake-song-wavlake:w1");
    within(songs).getByTestId("music-play-all");

    const artists = screen.getByTestId("music-artists");
    const face = within(artists).getByTestId(`music-artist-${nova.slice(0, 8)}`);
    expect(face).toHaveTextContent("NOVA");
    expect(face).toHaveTextContent("3 songs");
    // Search wears no trust rings (the team: "the blue circle thing… doesn't need to be there").
    expect(face.querySelector('[class*="shadow-[0_0_0"]')).toBeNull();
    const remote = within(artists).getByTestId("music-artist-wavlake-a1");
    // A Wavlake artist opens their music HERE, not the Wavlake site.
    expect(remote).toHaveAttribute("href", "/?q=NOVA%20Sound%20System&t=music");
    expect(remote).toHaveTextContent("Wavlake");

    const albums = screen.getByTestId("music-albums");
    expect(within(albums).getByTestId("music-album-al1")).toHaveTextContent("Deep Space");

    // Genre chips: only genres two or more tracks share; a chip narrows the songs.
    expect(screen.getByTestId("music-genre-jazz")).toHaveTextContent("Jazz");
    expect(screen.queryByTestId("music-genre-post-rock")).toBeNull();
    fireEvent.click(screen.getByTestId("music-genre-jazz"));
    expect(screen.queryByTestId("track-card-g3")).toBeNull();
    expect(screen.getByTestId("track-card-g1")).toBeInTheDocument();
  });

  // One Play starts the list from the top and a slim bar says what is playing
  // wherever the page has scrolled to; Next moves down the list.
  it("Play starts the queue and the now-playing bar follows it", async () => {
    setUrlTab("music");
    // The bar is mounted once at the app shell; here it sits beside the results.
    render(
      <>
        <SearchResults query="nova" pov="nosfabrica" />
        <NowPlayingBar />
      </>,
    );
    const nova = "d".repeat(64);
    const mk = (id: string, title: string) =>
      ev(id, 31337, nova, "", [
        ["d", id],
        ["title", title],
        ["artist", "NOVA"],
        ["media", `https://renaissancemachine.ai/music/${id}.mp3`],
        ["image", `https://renaissancemachine.ai/music/${id}.jpg`],
      ]);
    emit({
      hits: [mk("q1", "Old Carbon"), mk("q2", "Duende")].map((event) => ({
        event,
        author: author(nova, "NOVA"),
        rank: null,
      })),
      eose: true,
      timeMs: 150,
    });
    await screen.findByTestId("track-card-q1");
    expect(screen.queryByTestId("now-playing-bar")).toBeNull();

    fireEvent.click(screen.getByTestId("music-play-all"));
    const bar = await screen.findByTestId("now-playing-bar");
    expect(within(bar).getByTestId("now-playing-title")).toHaveTextContent("Old Carbon");
    // The bar wears the artwork — a soft wash of the cover behind the words — and names what is next.
    expect((within(bar).getByTestId("now-playing-backdrop") as HTMLImageElement).src).toBe(
      "https://renaissancemachine.ai/music/q1.jpg",
    );
    expect(within(bar).getByTestId("now-playing-up-next")).toHaveTextContent("Duende");
    fireEvent.click(within(bar).getByTestId("now-playing-next"));
    await vi.waitFor(() => expect(within(bar).getByTestId("now-playing-title")).toHaveTextContent("Duende"));
    // Last in the queue: nothing is next.
    expect(within(bar).queryByTestId("now-playing-up-next")).toBeNull();
  });

  // Ainsley Costello publishes no native tracks; her music is on Wavlake. The
  // Music tab asks Wavlake with the same words and plays what it finds,
  // labelled as Wavlake's — so the tab is never "Nothing found" for an artist
  // whose songs are one API away.
  it("the Music tab plays Wavlake's songs for the words, labelled, when Nostr has none", async () => {
    wavlakeCatalogueMock.mockResolvedValue({
      artists: [],
      albums: [],
      songs: [
        {
          id: "wavlake:04cead49",
          title: "Two Ships",
          artist: "Ainsley Costello",
          cover: "https://img/two-ships.jpg",
          audio: "https://cdn/two-ships.mp3",
          durationSec: 217,
          url: "https://wavlake.com/track/04cead49",
          source: "wavlake",
          artistNpub: "",
        },
      ],
    });
    setUrlTab("music");
    render(<SearchResults query="Ainsley Costello" pov="nosfabrica" />);
    emit({ hits: [], eose: true, timeMs: 90 });

    const card = await screen.findByTestId("wavlake-song-wavlake:04cead49");
    expect(wavlakeCatalogueMock).toHaveBeenCalledWith("Ainsley Costello");
    expect(card).toHaveTextContent("Two Ships");
    expect(card).toHaveTextContent("Ainsley Costello");
    expect(card).toHaveTextContent("Wavlake");
    expect(within(card).getByTestId("track-play")).toHaveAttribute("aria-label", "Play");
    expect(card.className).not.toMatch(/border|rounded-2xl|px-2/);
    expect(screen.queryByTestId("container-no-results")).toBeNull();
    // The count counts what is shown, whichever source it came from.
    expect(screen.queryByTestId("text-search-stats")).toBeNull();
  });

  // Benjamin's Shop: NIP-99 listings as photo-led cards, priced as published,
  // ranked by trust in the seller; sold and priceless never render; the
  // listings' own categories are the facets.
  // Issue #158: "Circular Economy Hoodie" in the Shop showed eleven cards from
  // one seller — ten sizes and their parent — that read as duplicates. The
  // seller's app says they are one product (Open Markets `type` / parent `a`).
  it("the Shop tab shows a product and its ten sizes as one card that says so", async () => {
    setUrlTab("shop");
    render(<SearchResults query="Circular Economy Hoodie" pov="nosfabrica" />);
    const seller = "2e9130621de48a1b544a2c2b2b4a2e5b9f08afe473f773a1594ead071df2bffa";
    const NAME = "Circular Economy Hoodie – Permissionless / Rules Without Rulers";
    const P = `30402:${seller}:hoodie`;
    const listing = (id: string, title: string, tags: string[][]) => ({
      event: ev(id, 30402, seller, "", [
        ["d", id],
        ["title", title],
        ["price", "46.2", "USD"],
        ["image", "https://img/hoodie.jpg"],
        ...tags,
      ]),
      author: author(seller, "Satoshoes"),
      rank: null,
    });
    const sizes = ["6XL", "5XL", "4XL", "3XL", "2XL", "XL", "L", "M", "S", "XS"];
    emit({
      hits: [
        ...sizes.map((s) =>
          listing(`hoodie-${s}`, `${NAME} - ${s}`, [
            ["type", "variation", "physical"],
            ["a", P],
            ["spec", "Size", s],
          ]),
        ),
        listing("hoodie", NAME, [["type", "variable", "physical"]]),
        listing("mug", "Mug", []),
      ],
      eose: true,
      timeMs: 90,
    });

    const card = await screen.findByTestId("listing-card-hoodie");
    expect(card).toHaveTextContent(NAME);
    expect(within(card).getByTestId("listing-options-hoodie")).toHaveTextContent("10 options");
    expect(screen.getAllByTestId(/^listing-card-/).map((c) => c.getAttribute("data-testid"))).toEqual([
      "listing-card-hoodie",
      "listing-card-mug",
    ]);
  });

  it("says a product has options, without counting them, when only some of its sizes were found", async () => {
    setUrlTab("shop");
    render(<SearchResults query="hoodie 6xl" pov="nosfabrica" />);
    const seller = "2e9130621de48a1b544a2c2b2b4a2e5b9f08afe473f773a1594ead071df2bffa";
    const P = `30402:${seller}:hoodie`;
    const size = (s: string) => ({
      event: ev(`hoodie-${s}`, 30402, seller, "", [
        ["d", `hoodie-${s}`],
        ["title", `Rulers Hoodie - ${s}`],
        ["price", "46.2", "USD"],
        ["image", "https://img/hoodie.jpg"],
        ["type", "variation", "physical"],
        ["a", P],
        ["spec", "Size", s],
      ]),
      author: author(seller, "Satoshoes"),
      rank: null,
    });
    emit({ hits: [size("6XL"), size("5XL")], eose: true, timeMs: 90 });

    const card = await screen.findByTestId("listing-card-hoodie-6XL");
    expect(card).toHaveTextContent("Rulers Hoodie");
    expect(card).not.toHaveTextContent("Rulers Hoodie - 6XL");
    expect(within(card).getByTestId("listing-options-hoodie-6XL")).toHaveTextContent("Options available");
    expect(screen.getAllByTestId(/^listing-card-/)).toHaveLength(1);
  });

  it("the Shop tab shows sellable listings as priced cards and lets a category chip narrow them", async () => {
    setUrlTab("shop");
    render(<SearchResults query="maglia" pov="nosfabrica" />);
    expect([...allStreams].reverse()[0].params.tab).toBe("shop");

    const seller = "9".repeat(64);
    const listing = (id: string, title: string, tags: string[][]) => ({
      event: ev(id, 30402, seller, `${title} — come nuova`, [["d", id], ["title", title], ...tags]),
      author: author(seller, "Barattolo"),
      rank: null,
    });
    emit({
      hits: [
        listing("l1", "Maglia in kashmir donna", [
          ["price", "23550", "sats"],
          ["image", "https://img/1.jpg"],
          ["location", "Gubbio (PG)"],
          ["shipping_option", "Italia", "500", "sats"],
          ["t", "abbigliamento"],
          ["t", "kashmir"],
          ["r", "https://barattolo.app/l/l1"],
        ]),
        listing("l2", "Maglia mezza stagione", [
          ["price", "14100", "sats"],
          ["image", "https://img/2.jpg"],
          ["t", "abbigliamento"],
        ]),
        listing("sold", "Maglia venduta", [
          ["price", "9000", "sats"],
          ["status", "sold"],
          ["t", "abbigliamento"],
        ]),
        listing("nop", "Regalo senza prezzo", [["image", "https://img/3.jpg"]]),
      ],
      eose: true,
      timeMs: 130,
    });

    const card = await screen.findByTestId("listing-card-l1");
    expect(within(card).queryByTestId("kind-pill")).toBeNull(); // the Shop tab says it
    // One quiet line under the title: where it is, what shipping costs.
    expect(within(card).getByTestId("listing-meta-l1")).toHaveTextContent("Gubbio (PG) · 500 sats shipping");
    expect(card).toHaveTextContent("Maglia in kashmir donna");
    expect(card).toHaveTextContent("23,550 sats");
    expect(card).toHaveTextContent("Gubbio (PG)");
    expect(card).toHaveTextContent("Barattolo");
    expect(card.querySelector("img")?.getAttribute("src")).toBe("https://img/1.jpg");
    // The seller's own page is the way out, in the corner.
    const open = within(card).getByTestId("listing-open-l1");
    expect(open.getAttribute("href")).toBe("https://barattolo.app/l/l1");
    // Over a photo the corner is the shop's favicon alone in a small pill;
    // the words wait on hover. Text over busy photography was unreadable.
    expect(open.textContent?.trim()).toBe("");
    // The verb says where you land: a seller's site by its host, a marketplace by "Buy on".
    expect(open.getAttribute("title")).toBe("Visit barattolo.app");
    expect(open.getAttribute("aria-label")).toBe("Visit barattolo.app");
    expect(within(open).getByTestId("favicon")).toBeInTheDocument();
    expect(screen.getByTestId("listing-card-l2")).toBeInTheDocument();
    expect(screen.queryByTestId("listing-card-sold")).toBeNull();
    expect(screen.queryByTestId("listing-card-nop")).toBeNull();
    expect(screen.queryByTestId("text-search-stats")).toBeNull();

    // Categories from the listings' own tags, as plain words (the team: less
    // busy — Google's chips carry no numbers); one tap narrows, and only then
    // does a count appear: what matched, of how many.
    const facets = screen.getByTestId("shop-facets");
    expect(within(facets).getByTestId("shop-facet-abbigliamento")).toHaveTextContent("abbigliamento");
    expect(within(facets).getByTestId("shop-facet-abbigliamento")).not.toHaveTextContent(/\d/);
    fireEvent.click(within(facets).getByTestId("shop-facet-kashmir"));
    expect(screen.getByTestId("listing-card-l1")).toBeInTheDocument();
    expect(screen.queryByTestId("listing-card-l2")).toBeNull();
    expect(screen.getByTestId("text-search-stats")).toHaveTextContent("1 of 2 match");
  });

  /**
   * Conduit's sellers publish no shop link at all — the Merchant Portal stamps
   * a client tag and nothing else — so their cards had no corner at all. When
   * the app is known by name, the corner opens the product there, referral
   * included; still the icon alone over the photo, the words on hover.
   */
  it("a Conduit listing's corner opens it on Conduit, by name", async () => {
    setUrlTab("shop");
    render(<SearchResults query="beanie" pov="nosfabrica" />);
    const seller = "6".repeat(64);
    emit({
      hits: [
        {
          event: ev("c1", 30402, seller, "Spartan Beanie", [
            ["d", "c1"],
            ["title", "Spartan Beanie"],
            ["price", "21000", "sats"],
            ["image", "https://img/4.jpg"],
            ["t", "hat"],
            ["client", "Conduit Merchant Portal", "31990:f8ae:conduit-merchant", "wss://relay.conduit.market"],
          ]),
          author: author(seller, "Black Sheep"),
          rank: null,
        },
      ],
      eose: true,
      timeMs: 130,
    });

    const open = within(await screen.findByTestId("listing-card-c1")).getByTestId("listing-open-c1");
    expect(open.getAttribute("href")).toMatch(
      /^https:\/\/shop\.conduit\.market\/products\/naddr1[a-z0-9]+\?ref=brainstorm$/,
    );
    expect(open.getAttribute("title")).toBe("Buy on Conduit");
    expect(open.getAttribute("aria-label")).toBe("Buy on Conduit");
    expect(open.textContent?.trim()).toBe("");
    expect(within(open).getByTestId("favicon")).toHaveAttribute("src", "https://shop.conduit.market/favicon.svg");
  });

  // Benjamin (2026-09-24): Staci's Conduit-published listings had the link and
  // her other app's duplicates did not, on the same Shop page — and the same
  // soap sat there twice. One product is one card: the copy with the product
  // page stays, the duplicate goes, and nothing on the card mentions it.
  it("a seller's same-title duplicate collapses into the copy that opens on Conduit", async () => {
    setUrlTab("shop");
    render(<SearchResults query="soap" pov="nosfabrica" />);
    const seller = "6".repeat(64);
    const conduit = ev("c1", 30402, seller, "Sweet Almond Tallow Soap Bar", [
      ["d", "sweet-almond-conduit"],
      ["title", "Sweet Almond Tallow Soap Bar"],
      ["price", "12000", "sats"],
      ["image", "https://img/1.jpg"],
      ["client", "Conduit Merchant Portal", "31990:f8ae:conduit-merchant", "wss://relay.conduit.market"],
    ]);
    const elsewhere = ev("e1", 30402, seller, "Sweet Almond Tallow Soap Bar", [
      ["d", "product_1788284895802_51fra"],
      ["title", "Sweet Almond Tallow Soap Bar"],
      ["price", "12000", "sats"],
      ["image", "https://img/1.jpg"],
      ["t", "Health & Beauty"],
    ]);
    emit({
      hits: [
        { event: elsewhere, author: author(seller, "Born To Be Free"), rank: null },
        { event: conduit, author: author(seller, "Born To Be Free"), rank: null },
      ],
      eose: true,
      timeMs: 130,
    });
    const card = await screen.findByTestId("listing-card-c1");
    expect(screen.queryByTestId("listing-card-e1")).toBeNull();
    expect(card).not.toHaveTextContent(/2 listings|also on/i);
    const open = within(card).getByTestId("listing-open-c1");
    expect(open.getAttribute("href")).toMatch(
      /^https:\/\/shop\.conduit\.market\/products\/naddr1[a-z0-9]+\?ref=brainstorm$/,
    );
  });

  // A Conduit seller's listing with no twin still opens on Conduit, at their store.
  it("a Conduit seller's other listing, published elsewhere with no twin, opens at its own Conduit product page", async () => {
    setUrlTab("shop");
    render(<SearchResults query="soap" pov="nosfabrica" />);
    const seller = "6".repeat(64);
    const conduit = ev("c1", 30402, seller, "Sweet Almond Tallow Soap Bar", [
      ["d", "sweet-almond-conduit"],
      ["title", "Sweet Almond Tallow Soap Bar"],
      ["price", "12000", "sats"],
      ["image", "https://img/1.jpg"],
      ["client", "Conduit Merchant Portal", "31990:f8ae:conduit-merchant", "wss://relay.conduit.market"],
    ]);
    const elsewhere = ev("e1", 30402, seller, "Lavender Tallow Soap Bar", [
      ["d", "product_1788284895802_51frb"],
      ["title", "Lavender Tallow Soap Bar"],
      ["price", "12000", "sats"],
      ["image", "https://img/2.jpg"],
      ["t", "Health & Beauty"],
    ]);
    emit({
      hits: [
        { event: conduit, author: author(seller, "Born To Be Free"), rank: null },
        { event: elsewhere, author: author(seller, "Born To Be Free"), rank: null },
      ],
      eose: true,
      timeMs: 130,
    });
    const open = within(await screen.findByTestId("listing-card-e1")).getByTestId("listing-open-e1");
    expect(open.getAttribute("href")).toMatch(
      /^https:\/\/shop\.conduit\.market\/products\/naddr1[a-z0-9]+\?ref=brainstorm$/,
    );
  });

  // Benjamin (2026-09-24), "as easy as finding what you want on Google": a
  // page priced in sats, dollars and euros has to be comparable. One rate,
  // the seller's price first, the buyer's own money underneath.
  it("every listing says what it costs in the viewer's money under the price the seller wrote", async () => {
    setUrlTab("shop");
    render(<SearchResults query="soap" pov="nosfabrica" />);
    const seller = "6".repeat(64);
    emit({
      hits: [
        {
          event: ev("s1", 30402, seller, "Soap", [
            ["d", "s1"],
            ["title", "Soap"],
            ["price", "23550", "sats"],
          ]),
          author: author(seller, "Staci"),
          rank: null,
        },
        {
          event: ev("s2", 30402, seller, "Balm", [
            ["d", "s2"],
            ["title", "Balm"],
            ["price", "12", "USD"],
          ]),
          author: author(seller, "Staci"),
          rank: null,
        },
        {
          event: ev("s3", 30402, seller, "Tallow", [
            ["d", "s3"],
            ["title", "Tallow"],
            ["price", "9", "EUR"],
          ]),
          author: author(seller, "Staci"),
          rank: null,
        },
        {
          event: ev("s4", 30402, seller, "Real", [
            ["d", "s4"],
            ["title", "Real"],
            ["price", "50", "BRL"],
          ]),
          author: author(seller, "Staci"),
          rank: null,
        },
      ],
      eose: true,
      timeMs: 130,
    });
    expect(await screen.findByTestId("listing-price-s1")).toHaveTextContent("23,550 sats");
    expect(screen.getByTestId("listing-price-converted-s1")).toHaveTextContent("≈ $23.55");
    expect(screen.getByTestId("listing-price-s2")).toHaveTextContent("$12");
    expect(screen.getByTestId("listing-price-converted-s2")).toHaveTextContent("≈ 12,000 sats");
    expect(screen.getByTestId("listing-price-converted-s3")).toHaveTextContent("≈ $10");
    // Money we have no rate for stays as priced, with nothing underneath.
    expect(screen.queryByTestId("listing-price-converted-s4")).toBeNull();
  });

  it("price chips narrow the Shop page in the viewer's money, and vanish when there is no rate", async () => {
    setUrlTab("shop");
    const seller = "6".repeat(64);
    const hits = [
      {
        event: ev("p1", 30402, seller, "Soap", [
          ["d", "p1"],
          ["title", "Soap"],
          ["price", "12000", "sats"],
        ]),
        author: author(seller, "Staci"),
        rank: null,
      },
      {
        event: ev("p2", 30402, seller, "Kit", [
          ["d", "p2"],
          ["title", "Kit"],
          ["price", "40", "USD"],
        ]),
        author: author(seller, "Staci"),
        rank: null,
      },
      {
        event: ev("p3", 30402, seller, "Box", [
          ["d", "p3"],
          ["title", "Box"],
          ["price", "0.002", "BTC"],
        ]),
        author: author(seller, "Staci"),
        rank: null,
      },
    ];
    const { unmount } = render(<SearchResults query="soap" pov="nosfabrica" />);
    emit({ hits, eose: true, timeMs: 130 });
    await screen.findByTestId("listing-card-p1");
    const chips = screen.getByTestId("shop-price-facets");
    expect(within(chips).getByTestId("shop-price-under")).toHaveTextContent("Under $25");
    expect(within(chips).getByTestId("shop-price-mid")).toHaveTextContent("$25 – $100");
    expect(within(chips).getByTestId("shop-price-up")).toHaveTextContent("$100 and up");
    fireEvent.click(within(chips).getByTestId("shop-price-under"));
    expect(screen.getByTestId("listing-card-p1")).toBeInTheDocument();
    expect(screen.queryByTestId("listing-card-p2")).toBeNull();
    expect(screen.queryByTestId("listing-card-p3")).toBeNull();
    fireEvent.click(within(chips).getByTestId("shop-price-up"));
    expect(screen.queryByTestId("listing-card-p1")).toBeNull();
    expect(screen.getByTestId("listing-card-p3")).toBeInTheDocument();
    // The same chip again lifts the narrowing.
    fireEvent.click(within(chips).getByTestId("shop-price-up"));
    expect(screen.getByTestId("listing-card-p1")).toBeInTheDocument();
    expect(screen.getByTestId("listing-card-p2")).toBeInTheDocument();
    unmount();

    ratesMock.mockReturnValue(null);
    allStreams = [];
    render(<SearchResults query="soap" pov="nosfabrica" />);
    emit({ hits, eose: true, timeMs: 130 });
    await screen.findByTestId("listing-card-p1");
    expect(screen.queryByTestId("shop-price-facets")).toBeNull();
    expect(screen.queryByTestId("listing-price-converted-p1")).toBeNull();
  });

  it("the Shop page sorts by price on the client — the relay never hears sort:price", async () => {
    setUrlTab("shop");
    const rewrite = vi.fn();
    const seller = "6".repeat(64);
    const hits = [
      {
        event: ev("q1", 30402, seller, "Kit", [
          ["d", "q1"],
          ["title", "Kit"],
          ["price", "40", "USD"],
        ]),
        author: author(seller, "Staci"),
        rank: null,
      },
      {
        event: ev("q2", 30402, seller, "Soap", [
          ["d", "q2"],
          ["title", "Soap"],
          ["price", "12000", "sats"],
        ]),
        author: author(seller, "Staci"),
        rank: null,
      },
      {
        event: ev("q3", 30402, seller, "Real", [
          ["d", "q3"],
          ["title", "Real"],
          ["price", "50", "BRL"],
        ]),
        author: author(seller, "Staci"),
        rank: null,
      },
      {
        event: ev("q4", 30402, seller, "Box", [
          ["d", "q4"],
          ["title", "Box"],
          ["price", "0.002", "BTC"],
        ]),
        author: author(seller, "Staci"),
        rank: null,
      },
    ];
    const { unmount } = render(<SearchResults query="soap" pov="nosfabrica" onQueryRewrite={rewrite} />);
    emit({ hits, eose: true, timeMs: 130 });
    await screen.findByTestId("listing-card-q1");
    fireEvent.click(screen.getByTestId("search-filters-toggle"));
    const sort = screen.getByTestId("filter-sort") as HTMLSelectElement;
    const values = [...sort.querySelectorAll("option")].map((o) => o.value);
    expect(values).toContain("price");
    expect(values).toContain("price:desc");
    fireEvent.change(sort, { target: { value: "price" } });
    expect(rewrite).toHaveBeenCalledWith("soap sort:price");
    unmount();

    allStreams = [];
    render(<SearchResults query="soap sort:price" pov="nosfabrica" onQueryRewrite={rewrite} />);
    await vi.waitFor(() => expect(mainStreamCalls().length).toBeGreaterThan(0));
    const [q] = mainStreamCalls().at(-1)!;
    expect(String(q)).not.toMatch(/sort:price/);
    emit({ hits, eose: true, timeMs: 130 });
    await screen.findByTestId("listing-card-q1");
    // Cheapest first; a price we cannot convert goes last.
    const order = () => screen.getAllByTestId(/^listing-card-/).map((el) => el.getAttribute("data-testid"));
    expect(order()).toEqual(["listing-card-q2", "listing-card-q1", "listing-card-q4", "listing-card-q3"]);
    fireEvent.click(screen.getByTestId("search-filters-toggle"));
    expect(screen.getByTestId("filter-sort")).toHaveValue("price");
  });

  it("the price sorts are the Shop page's alone", () => {
    setUrlTab("notes");
    render(<SearchResults query="soap" pov="nosfabrica" onQueryRewrite={vi.fn()} />);
    fireEvent.click(screen.getByTestId("search-filters-toggle"));
    const values = [...screen.getByTestId("filter-sort").querySelectorAll("option")].map((o) => o.value);
    expect(values).not.toContain("price");
  });

  it("collapses recurring events on the Events tab behind a +N chip", async () => {
    setUrlTab("events");
    render(<SearchResults query="liverpool" pov="nosfabrica" />);
    const orange = "b".repeat(64);
    const nowSec = Math.floor(Date.now() / 1000);
    const mk = (id: string, title: string, days: number) => ({
      event: ev(id, 31923, orange, "", [
        ["d", id],
        ["title", title],
        ["start", String(nowSec + days * 86_400)],
      ]),
      author: author(orange, "club"),
      rank: null,
    });
    emit({
      hits: [
        mk("m1", "Bitcoin Liverpool Meet", 7),
        mk("m2", "Bitcoin Liverpool Meetup", 37),
        mk("m3", "Bitcoin Liverpool Meetup", 67),
      ],
      eose: true,
      timeMs: 200,
    });
    await screen.findByTestId("cluster-expand-m1");
    expect(screen.getAllByTestId(/^event-card-/)).toHaveLength(1);
    expect(screen.getByTestId("cluster-expand-m1")).toHaveTextContent("+2 more like this");
  });

  // Benjamin (2026-09-24): the kind pill on every card is for the team and
  // technical readers, not the default. The label earns its place only where
  // kinds mix; Settings › Advanced turns it on everywhere, on this device.
  it("with kind labels everywhere on, a single-kind tab's cards say what they are", async () => {
    setTechnicalView(true);
    setUrlTab("shop");
    render(<SearchResults query="mug" pov="nosfabrica" />);
    const listing = ev("kl1", 30402, "5".repeat(64), "A mug", [
      ["d", "kl1"],
      ["title", "Handmade mug"],
      ["price", "20", "USD"],
      ["status", "active"],
    ]);
    emit({ hits: [{ event: listing, author: author(listing.pubkey, "potter"), rank: null }], eose: true, timeMs: 100 });
    const card = await screen.findByTestId("listing-card-kl1");
    expect(within(card).getByTestId("kind-pill")).toHaveTextContent(/^Listing · 30402$/);
    setTechnicalView(false);
  });

  // The technical view shows the query as it went to the relay — kinds,
  // tags, whose perspective, how long — so the syntax teaches itself and an
  // agent's author can see what the box does. Off, nothing.
  it("with the technical view on, the query as sent reads under the tab strip", async () => {
    setTechnicalView(true);
    setUrlTab("nips");
    render(<SearchResults query="kind:5905" pov="nosfabrica" />);
    emit({ hits: [], eose: true, timeMs: 412 });
    const line = await screen.findByTestId("query-as-sent");
    expect(line).toHaveTextContent("kinds 30817");
    expect(line).toHaveTextContent("#k 5905");
    expect(line).toHaveTextContent("observer house");
    expect(line).toHaveTextContent("412 ms");
    setTechnicalView(false);
  });

  it("the query as sent says what Classic Vines asks: their kind, by the archive's label", async () => {
    setTechnicalView(true);
    setUrlTab("media");
    render(<SearchResults query="cats #vine-archive #funny" pov="nosfabrica" />);
    emit({ hits: [], eose: true, timeMs: 90 });
    const line = await screen.findByTestId("query-as-sent");
    expect(line).toHaveTextContent("kinds 34236 ·");
    expect(line).toHaveTextContent("#l vine-archive");
    expect(line).toHaveTextContent("#t funny");
    expect(line).not.toHaveTextContent("#t vine-archive");
    setTechnicalView(false);
  });

  it("off, the query as sent is not shown", async () => {
    setUrlTab("nips");
    render(<SearchResults query="kind:5905" pov="nosfabrica" />);
    emit({ hits: [], eose: true, timeMs: 412 });
    await screen.findByText(/Nothing found|No specs|nothing/i).catch(() => undefined);
    expect(screen.queryByTestId("query-as-sent")).toBeNull();
  });

  // The kinds the kind-surfaces work covers (test/kindFixtures), on the grid: each its own card,
  // never the generic row or a blank media tile. The other surfaces: share/kindSurfaces.test.tsx.
  it.each(KIND_FIXTURES)("draws $name on the grid as its own card", async (fx) => {
    setUrlTab("code");
    render(<SearchResults query="relay" pov="nosfabrica" />);
    emit({
      hits: [{ event: fx.event, author: author(fx.event.pubkey, "maker"), rank: null }],
      eose: true,
      timeMs: 200,
    });
    const card = await screen.findByTestId(fx.grid === "embedded-note" ? fx.grid : `${fx.grid}${fx.event.id}`);
    expect((card.textContent ?? "").replace(/\s+/g, " ")).toMatch(fx.cardText);
  });

  it("renders a git repo with name and description", async () => {
    setUrlTab("code");
    render(<SearchResults query="relay" pov="nosfabrica" />);
    const repo = ev("r1", 30617, "f".repeat(64), "", [
      ["d", "vespa-relay"],
      ["name", "vespa-relay"],
      ["description", "Search relay over Vespa"],
    ]);
    emit({ hits: [{ event: repo, author: author(repo.pubkey, "frank"), rank: null }], eose: true, timeMs: 200 });
    expect(await screen.findByText("vespa-relay")).toBeInTheDocument();
    expect(screen.getByText("Search relay over Vespa")).toBeInTheDocument();
    const card = screen.getByTestId("repo-card-r1");
    // On the Repos tab a repo is the default thing — no "Repo" pill on 45 of
    // 100 cards (probed 2026-09-05); issues and pull requests announce themselves.
    expect(within(card).queryByTestId("kind-pill")).toBeNull();
    expect(card).toHaveTextContent("Maintained by");
  });

  it("the card's top-right corner holds exactly one affordance", async () => {
    setUrlTab("repos");
    render(<SearchResults query="ngit" pov="nosfabrica" />);
    // A repo announcement has an external "Open repo" link — the glyph steps
    // aside so the two never overlap. A patch has no external link — the
    // glyph keeps the corner.
    const repo = ev("ov1", 30617, "f".repeat(64), "", [
      ["d", "ngit"],
      ["name", "ngit"],
      ["web", "https://gitworkshop.dev/ngit"],
    ]);
    const patch = ev("ov2", 1617, "a".repeat(64), "", [
      ["subject", "fix: thing"],
      ["a", "30617:" + "f".repeat(64) + ":ngit"],
    ]);
    emit({
      hits: [repo, patch].map((event) => ({ event, author: author(event.pubkey, "dan"), rank: null })),
      eose: true,
      timeMs: 200,
    });
    // Every card now connects to its git host — a patch through its parent
    // repo's a-tag — so the branded link owns the corner on both and the
    // decorative glyph never doubles up with it.
    const repoCard = await screen.findByTestId("repo-card-ov1");
    expect(within(repoCard).getByTestId("repo-open-ov1")).toBeInTheDocument();
    expect(within(repoCard).queryByTestId("repo-glyph-ov1")).toBeNull();
    const patchCard = screen.getByTestId("repo-card-ov2");
    const patchLink = within(patchCard).getByTestId("repo-open-ov2");
    expect(patchLink.getAttribute("href")).toMatch(/^https:\/\/gitworkshop\.dev\/naddr1/);
    expect(within(patchCard).queryByTestId("repo-glyph-ov2")).toBeNull();
  });

  it("the git link wears the destination's brand — GitHub for a GitHub repo", async () => {
    setUrlTab("repos");
    render(<SearchResults query="amethyst" pov="nosfabrica" />);
    const gh = ev("br1", 30617, "f".repeat(64), "", [
      ["d", "amethyst"],
      ["name", "amethyst"],
      ["web", "https://github.com/vitorpamplona/amethyst"],
    ]);
    // Only a clone URL, but on a browsable forge — link there, not gitworkshop.
    const cb = ev("br2", 30617, "e".repeat(64), "", [
      ["d", "forgejo-thing"],
      ["name", "forgejo-thing"],
      ["clone", "https://codeberg.org/someone/forgejo-thing.git"],
    ]);
    // A relay-only clone isn't a web page — gitworkshop renders the repo.
    const ngit = ev("br3", 30617, "d".repeat(64), "", [
      ["d", "ngit"],
      ["name", "ngit"],
      ["clone", "https://relay.ngit.dev/npub1abc/ngit"],
    ]);
    emit({
      hits: [gh, cb, ngit].map((event) => ({ event, author: author(event.pubkey, "x"), rank: null })),
      eose: true,
      timeMs: 200,
    });
    const ghLink = await screen.findByTestId("repo-open-br1");
    expect(ghLink).toHaveTextContent("GitHub");
    expect(ghLink.getAttribute("href")).toBe("https://github.com/vitorpamplona/amethyst");
    const cbLink = screen.getByTestId("repo-open-br2");
    expect(cbLink).toHaveTextContent("Codeberg");
    expect(cbLink.getAttribute("href")).toBe("https://codeberg.org/someone/forgejo-thing");
    const ngitLink = screen.getByTestId("repo-open-br3");
    expect(ngitLink).toHaveTextContent("gitworkshop");
    expect(ngitLink.getAttribute("href")).toMatch(/^https:\/\/gitworkshop\.dev\/naddr1/);
  });

  it("an npub-subdomain host collapses to the site people would recognize", async () => {
    setUrlTab("repos");
    render(<SearchResults query="site" pov="nosfabrica" />);
    const npub = "npub1wav4fae3gyfy3xj298kxj2mj8phavz7vavps34przq02j7w902qq902923";
    const site = ev("ns1", 30617, "f".repeat(64), "", [
      ["d", "my-site"],
      ["name", "my-site"],
      ["web", `https://${npub}.nsite.lol/`],
    ]);
    emit({ hits: [{ event: site, author: author(site.pubkey, "x"), rank: null }], eose: true, timeMs: 200 });
    const link = await screen.findByTestId("repo-open-ns1");
    expect(link).toHaveTextContent("nsite.lol");
    expect(link.textContent).not.toContain("npub1");
  });

  // What became of it: the newest status event per issue or patch, as a chip,
  // and a State strip to narrow the tab to open issues or merged patches.
  it("patches and PRs wear their state, and the State strip narrows to one", async () => {
    setUrlTab("prs");
    const closed = ev("i1", 1618, "1".repeat(64), "rewrite everything", [
      ["a", "30617:" + "9".repeat(64) + ":armada"],
      ["subject", "rewrite everything"],
    ]);
    const merged = ev("p1", 1617, "2".repeat(64), "fix: startup crash", [
      ["a", "30617:" + "9".repeat(64) + ":armada"],
      ["subject", "fix: startup crash"],
    ]);
    const fresh = ev("p2", 1617, "3".repeat(64), "feat: dark mode", [
      ["a", "30617:" + "9".repeat(64) + ":armada"],
      ["subject", "feat: dark mode"],
    ]);
    gitStatusesMock.mockResolvedValue(
      new Map([
        [closed.id, { kind: 1632, at: 200 }],
        [merged.id, { kind: 1631, at: 150 }],
      ]),
    );
    render(<SearchResults query="armada" pov="nosfabrica" />);
    expect(mainStreamCalls()[0][1]).toMatchObject({ tab: "prs" });
    emit({
      hits: [closed, merged, fresh].map((e) => ({ event: e, author: author(e.pubkey, "dev"), rank: null })),
      eose: true,
      timeMs: 200,
    });

    expect(await screen.findByTestId("git-state-i1")).toHaveTextContent("Closed");
    expect(screen.getByTestId("git-state-p1")).toHaveTextContent("Merged");
    expect(screen.getByTestId("git-state-p2")).toHaveTextContent("Open"); // no status event yet
    expect(gitStatusesMock).toHaveBeenCalledWith(expect.arrayContaining([closed.id, merged.id, fresh.id]));

    const strip = screen.getByTestId("repo-state-facets");
    expect(within(strip).getByTestId("repo-state-merged")).toHaveTextContent("Merged");
    expect(within(strip).getByTestId("repo-state-merged")).not.toHaveTextContent(/\d/);
    expect(within(strip).getByTestId("repo-state-closed")).toHaveTextContent("Closed");
    fireEvent.click(within(strip).getByTestId("repo-state-merged"));
    expect(screen.getByTestId("repo-card-p1")).toBeInTheDocument();
    expect(screen.queryByTestId("repo-card-i1")).toBeNull();
    expect(screen.queryByTestId("repo-card-p2")).toBeNull();
    fireEvent.click(within(strip).getByTestId("repo-state-all"));
    expect(screen.getByTestId("repo-card-p2")).toBeInTheDocument();
  });

  it("the Repos tab is repo announcements alone — no state strip, no status fetch", async () => {
    setUrlTab("repos");
    const repo = ev("r1", 30617, "9".repeat(64), "", [
      ["d", "armada"],
      ["name", "armada"],
    ]);
    render(<SearchResults query="armada" pov="nosfabrica" />);
    expect(mainStreamCalls()[0][1]).toMatchObject({ tab: "repos" });
    emit({ hits: [{ event: repo, author: author(repo.pubkey, "dev"), rank: null }], eose: true, timeMs: 200 });
    await screen.findByTestId("repo-card-r1");
    expect(screen.queryByTestId("git-state-r1")).toBeNull();
    expect(screen.queryByTestId("repo-state-facets")).toBeNull();
    expect(gitStatusesMock).not.toHaveBeenCalled();
  });

  it("issues wear their labels; the strip offers only labels more than one maintainer uses, and narrows by them", async () => {
    setUrlTab("issues");
    // Probed 2026-09-05: "qa", "conflict-pair", "nonlinear"… were one test
    // harness's private vocabulary — 15 items, one author — and led the strip.
    // A label is a shared convention when two authors reach for it.
    const bug = ev("i1", 1621, "1".repeat(64), "crashes on start", [
      ["a", "30617:" + "9".repeat(64) + ":armada"],
      ["subject", "crashes on start"],
      ["t", "bug"],
      ["t", "android"],
    ]);
    const wish = ev("i2", 1621, "2".repeat(64), "dark mode please", [
      ["a", "30617:" + "9".repeat(64) + ":armada"],
      ["subject", "dark mode please"],
      ["t", "enhancement"],
      ["t", "bug"],
    ]);
    const plain = ev("i3", 1621, "3".repeat(64), "question", [
      ["a", "30617:" + "9".repeat(64) + ":armada"],
      ["subject", "question"],
    ]);
    const harness = ev("i4", 1621, "4".repeat(64), "case 7", [
      ["a", "30617:" + "9".repeat(64) + ":armada"],
      ["subject", "case 7"],
      ["t", "qa"],
      ["t", "conflict-pair"],
    ]);
    render(<SearchResults query="armada" pov="nosfabrica" />);
    emit({
      hits: [bug, wish, plain, harness].map((e) => ({ event: e, author: author(e.pubkey, "dev"), rank: null })),
      eose: true,
      timeMs: 200,
    });

    const card = await screen.findByTestId("repo-card-i1");
    const labels = within(card).getByTestId("git-labels-i1");
    expect(labels).toHaveTextContent("bug");
    expect(labels).toHaveTextContent("android"); // the card still shows what its maintainer set
    expect(within(screen.getByTestId("repo-card-i3")).queryByTestId("git-labels-i3")).toBeNull();

    const strip = screen.getByTestId("repo-state-facets");
    expect(within(strip).getByTestId("repo-label-bug")).toHaveTextContent("bug");
    expect(within(strip).getByTestId("repo-label-bug")).not.toHaveTextContent(/\d/);
    expect(within(strip).queryByTestId("repo-label-qa")).toBeNull();
    expect(within(strip).queryByTestId("repo-label-conflict-pair")).toBeNull();
    expect(within(strip).queryByTestId("repo-label-enhancement")).toBeNull();
    fireEvent.click(within(strip).getByTestId("repo-label-bug"));
    expect(screen.getByTestId("repo-card-i1")).toBeInTheDocument();
    expect(screen.getByTestId("repo-card-i2")).toBeInTheDocument();
    expect(screen.queryByTestId("repo-card-i3")).toBeNull();
    expect(screen.queryByTestId("repo-card-i4")).toBeNull();
  });

  it("when every item on the page is one maintainer's, their labels are the strip", async () => {
    setUrlTab("issues");
    const a = ev("i1", 1621, "1".repeat(64), "groups: kick", [
      ["a", "30617:" + "9".repeat(64) + ":relay29"],
      ["subject", "groups: kick"],
      ["t", "nip29"],
    ]);
    const b = ev("i2", 1621, "1".repeat(64), "groups: join", [
      ["a", "30617:" + "9".repeat(64) + ":relay29"],
      ["subject", "groups: join"],
      ["t", "nip29"],
      ["t", "groups"],
    ]);
    render(<SearchResults query="nip29" pov="nosfabrica" />);
    emit({
      hits: [a, b].map((e) => ({ event: e, author: author(e.pubkey, "fiatjaf"), rank: null })),
      eose: true,
      timeMs: 200,
    });
    await screen.findByTestId("repo-card-i1");
    const strip = screen.getByTestId("repo-state-facets");
    expect(within(strip).getByTestId("repo-label-nip29")).toBeInTheDocument();
    expect(within(strip).getByTestId("repo-label-groups")).toBeInTheDocument();
  });

  it("issues show how much conversation they have, and people's issues come before agents' — marked", async () => {
    setUrlTab("issues");
    const byAgent = ev("i1", 1621, "1".repeat(64), "add ngit pr edit API", [
      ["a", "30617:" + "9".repeat(64) + ":ngit"],
      ["subject", "add ngit pr edit API"],
      ["buzz-origin-agent", "PM"],
    ]);
    const byPerson = ev("i2", 1621, "2".repeat(64), "crash on start", [
      ["a", "30617:" + "9".repeat(64) + ":ngit"],
      ["subject", "crash on start"],
    ]);
    const byBot = ev("i3", 1621, "3".repeat(64), "add tests", [
      ["a", "30617:" + "9".repeat(64) + ":ngit"],
      ["subject", "add tests"],
    ]);
    gitCommentsMock.mockResolvedValue(new Map([[byPerson.id, 3]]));
    render(<SearchResults query="ngit" pov="nosfabrica" />);
    emit({
      hits: [
        { event: byBot, author: { ...author(byBot.pubkey, "Yuki (Personal Agent)"), bot: true }, rank: null },
        { event: byAgent, author: author(byAgent.pubkey, "dev"), rank: null },
        { event: byPerson, author: author(byPerson.pubkey, "dev"), rank: null },
      ],
      eose: true,
      timeMs: 200,
    });

    const person = await screen.findByTestId("repo-card-i2");
    expect(within(person).getByTestId("git-comments-i2")).toHaveTextContent("3 comments");
    expect(within(screen.getByTestId("repo-card-i1")).queryByTestId("git-comments-i1")).toBeNull();
    const order = [...document.querySelectorAll('[data-testid^="repo-card-"]')].map((c) =>
      c.getAttribute("data-testid"),
    );
    expect(order).toEqual(["repo-card-i2", "repo-card-i3", "repo-card-i1"]);
    expect(within(screen.getByTestId("repo-card-i3")).getByTestId("git-agent-i3").getAttribute("title")).toMatch(
      /Yuki/,
    );
    const mark = within(screen.getByTestId("repo-card-i1")).getByTestId("git-agent-i1");
    expect(mark).toHaveTextContent("agent");
    expect(mark.getAttribute("title")).toMatch(/PM/);
    expect(within(person).queryByTestId("git-agent-i2")).toBeNull();
  });

  // NIP-34's newer kind 1618 is a pull request — most agent-filed work rides
  // it. It is a git item like a patch: typed, stated, counted.
  it("a pull request (kind 1618) is typed PR and carries its state", async () => {
    setUrlTab("prs");
    const pr = ev("pr1", 1618, "1".repeat(64), "Prove warm coverage", [
      ["a", "30617:" + "9".repeat(64) + ":gitworkshop"],
      ["subject", "Prove warm coverage"],
    ]);
    gitStatusesMock.mockResolvedValue(new Map([[pr.id, { kind: 1631, at: 9 }]]));
    render(<SearchResults query="gitworkshop" pov="nosfabrica" />);
    emit({ hits: [{ event: pr, author: author(pr.pubkey, "dev"), rank: null }], eose: true, timeMs: 200 });
    const card = await screen.findByTestId("repo-card-pr1");
    expect(card).toHaveTextContent("Pull request");
    expect(within(card).getByTestId("git-state-pr1")).toHaveTextContent("Merged");
    expect(gitStatusesMock).toHaveBeenCalledWith([pr.id]);
    expect(gitItemsAsked.at(-1)).toMatchObject({ id: pr.id, pubkey: pr.pubkey });
  });

  // NIP-34 marks a codebase by its earliest unique commit; two announcements
  // that share it are the same project — an original and a fork. The most
  // trusted maintainer's card leads; the forks fold behind "N forks".
  it("repos sharing an earliest commit fold under the most-trusted maintainer's card, forks one tap away and named", async () => {
    setUrlTab("repos");
    const euc = "e".repeat(40);
    const orig = ev("r1", 30617, "1".repeat(64), "", [
      ["d", "pyramid"],
      ["name", "pyramid"],
      ["r", euc, "euc"],
    ]);
    const fork = ev("r2", 30617, "2".repeat(64), "", [
      ["d", "pyramid"],
      ["name", "gittr-pyramid"],
      ["r", euc, "euc"],
    ]);
    const other = ev("r3", 30617, "3".repeat(64), "", [
      ["d", "ngit"],
      ["name", "ngit"],
      ["r", "f".repeat(40), "euc"],
    ]);
    scoreOfMock.mockImplementation((pk) => (pk.startsWith("1") ? 0.9 : 0.3));
    try {
      render(<SearchResults query="pyramid" pov="nosfabrica" />);
      // The fork arrives first from the relay; trust, not arrival, picks the lead.
      emit({
        hits: [fork, orig, other].map((e) => ({ event: e, author: author(e.pubkey, "dev"), rank: null })),
        eose: true,
        timeMs: 200,
      });
      await screen.findByTestId("repo-card-r1");
      expect(screen.queryByTestId("repo-card-r2")).toBeNull();
      expect(screen.getByTestId("repo-card-r3")).toBeInTheDocument();
      const chip = screen.getByTestId("cluster-expand-r1");
      expect(chip).toHaveTextContent("1 fork");
      fireEvent.click(chip);
      const forkCard = await screen.findByTestId("repo-card-r2");
      expect(within(forkCard).getByTestId("repo-fork-of-r2")).toHaveTextContent("fork of pyramid");
      expect(screen.queryByTestId("cluster-expand-r1")).toBeNull();
    } finally {
      scoreOfMock.mockImplementation(() => 0.85);
    }
  });

  it("a patch without a subject tag is titled from its own text, never 'Untitled' or its d-tag", async () => {
    setUrlTab("repos");
    const body = [
      "commit 000c2b0b9fdbc529e89ffbedb24ecaee04bcc0db",
      "Author: randymcmillan <r@x>",
      "Date:   Fri Sep 4 11:35:43 2026 -0400",
      "",
      "    chore: bump swiss for Go 1.27 support",
      "",
      "diff --git a/go.mod b/go.mod",
      "+x",
    ].join("\n");
    const patch = ev("pt1", 1617, "1".repeat(64), body, [
      ["d", "."],
      ["a", "30617:" + "9".repeat(64) + ":kubo"],
      ["commit", "000c2b0b9fdbc529e89ffbedb24ecaee04bcc0db"],
    ]);
    render(<SearchResults query="kubo" pov="nosfabrica" />);
    emit({ hits: [{ event: patch, author: author(patch.pubkey, "randy"), rank: null }], eose: true, timeMs: 200 });
    const card = await screen.findByTestId("repo-card-pt1");
    expect(card).toHaveTextContent("chore: bump swiss for Go 1.27 support");
    expect(card).not.toHaveTextContent("Untitled");
    // The summary is the commit message, not the title again and not git's headers.
    expect((card.textContent?.match(/chore: bump swiss/g) ?? []).length).toBe(1);
    expect(card).not.toHaveTextContent("Author: randymcmillan");
  });

  it("a maintainer gets three cards on the Repos tab; the rest fold behind '+N more from them' and open on a tap", async () => {
    setUrlTab("repos");
    const sirius = "5".repeat(64);
    const repo = (id: string, pk: string, name: string) =>
      ev(id, 30617, pk, "", [
        ["d", name],
        ["name", name],
      ]);
    const hits = [
      repo("s1", sirius, "iris-stack"),
      repo("o1", "6".repeat(64), "ngit"),
      repo("s2", sirius, "hashtree"),
      repo("s3", sirius, "fips-ts"),
      repo("s4", sirius, "iris-drive"),
      repo("s5", sirius, "iris-native"),
    ];
    render(<SearchResults query="" pov="nosfabrica" />);
    emit({
      hits: hits.map((e) => ({
        event: e,
        author: author(e.pubkey, e.pubkey === sirius ? "Sirius Business Ltd" : "Dan"),
        rank: null,
      })),
      eose: true,
      timeMs: 200,
    });
    await screen.findByTestId("repo-card-s1");
    expect(screen.getByTestId("repo-card-o1")).toBeInTheDocument();
    expect(screen.getByTestId("repo-card-s3")).toBeInTheDocument();
    expect(screen.queryByTestId("repo-card-s4")).toBeNull();
    expect(screen.queryByTestId("repo-card-s5")).toBeNull();
    const chip = screen.getByTestId("cluster-expand-s3");
    expect(chip).toHaveTextContent("+2 more from Sirius Business Ltd");
    expect(screen.queryByTestId("cluster-expand-s1")).toBeNull();
    fireEvent.click(chip);
    expect(screen.getByTestId("repo-card-s4")).toBeInTheDocument();
    expect(screen.getByTestId("repo-card-s5")).toBeInTheDocument();
    expect(screen.queryByTestId("cluster-expand-s3")).toBeNull();
  });

  it("one maintainer gets three cards on the Issues tab too; the rest fold behind '+N more from them'", async () => {
    setUrlTab("issues");
    const harness = "5".repeat(64);
    const issue = (id: string, pk: string) =>
      ev(id, 1621, pk, id, [
        ["a", "30617:" + "9".repeat(64) + ":ngit"],
        ["subject", id],
      ]);
    const hits = [
      issue("h1", harness),
      issue("o1", "6".repeat(64)),
      issue("h2", harness),
      issue("h3", harness),
      issue("h4", harness),
    ];
    render(<SearchResults query="ngit" pov="nosfabrica" />);
    emit({
      hits: hits.map((e) => ({
        event: e,
        author: author(e.pubkey, e.pubkey === harness ? "Harness" : "Dan"),
        rank: null,
      })),
      eose: true,
      timeMs: 200,
    });
    await screen.findByTestId("repo-card-h1");
    expect(screen.getByTestId("repo-card-o1")).toBeInTheDocument();
    expect(screen.queryByTestId("repo-card-h4")).toBeNull();
    expect(screen.getByTestId("cluster-expand-h3")).toHaveTextContent("+1 more from Harness");
  });

  it("each streamed page asks for the statuses and comments of its new items only, and keeps the earlier answers", async () => {
    setUrlTab("prs");
    const pr = (id: string) =>
      ev(id, 1618, "1".repeat(64), id, [
        ["a", "30617:" + "9".repeat(64) + ":ngit"],
        ["subject", id],
      ]);
    const [a, b] = [pr("pa"), pr("pb")];
    gitStatusesMock.mockImplementation((ids) => Promise.resolve(new Map(ids.map((id) => [id, { kind: 1631, at: 9 }]))));
    render(<SearchResults query="ngit" pov="nosfabrica" />);
    emit({ hits: [{ event: a, author: author(a.pubkey, "dev"), rank: null }], eose: false, timeMs: 100 });
    expect(await screen.findByTestId("git-state-pa")).toHaveTextContent("Merged");
    emit({
      hits: [a, b].map((e) => ({ event: e, author: author(e.pubkey, "dev"), rank: null })),
      eose: true,
      timeMs: 200,
    });
    expect(await screen.findByTestId("git-state-pb")).toHaveTextContent("Merged");
    expect(screen.getByTestId("git-state-pa")).toHaveTextContent("Merged");
    expect(gitStatusesMock.mock.calls.map((c) => c[0])).toEqual([[a.id], [b.id]]);
    expect(gitCommentsMock.mock.calls.map((c) => c[0])).toEqual([[a.id], [b.id]]);
  });

  it("a page that is all one maintainer's does not fold — there is no one else to make room for", async () => {
    setUrlTab("repos");
    const sirius = "5".repeat(64);
    const hits = ["a", "b", "c", "d"].map((n) =>
      ev(`s-${n}`, 30617, sirius, "", [
        ["d", `iris-${n}`],
        ["name", `iris-${n}`],
      ]),
    );
    render(<SearchResults query="iris" pov="nosfabrica" />);
    emit({
      hits: hits.map((e) => ({ event: e, author: author(e.pubkey, "Sirius Business Ltd"), rank: null })),
      eose: true,
      timeMs: 200,
    });
    await screen.findByTestId("repo-card-s-a");
    expect(screen.getByTestId("repo-card-s-d")).toBeInTheDocument();
    expect(screen.queryByTestId("cluster-expand-s-c")).toBeNull();
  });

  it("a repo announcement shows its issue and patch counts, who contributed, and when it was last touched", async () => {
    setUrlTab("repos");
    const now = Math.floor(Date.now() / 1000);
    repoCountsMock.mockResolvedValue({
      issues: 12,
      patches: 3,
      contributors: ["1".repeat(64), "2".repeat(64), "3".repeat(64), "4".repeat(64)],
      lastAt: now - 3 * 3600,
    });
    __resetNearViewport();
    const io = stubControllableIntersectionObserver();
    try {
      render(<SearchResults query="relay" pov="nosfabrica" />);
      const repo = ev("rc1", 30617, "f".repeat(64), "", [
        ["d", "ngit"],
        ["name", "ngit"],
      ]);
      emit({ hits: [{ event: repo, author: author(repo.pubkey, "dan"), rank: null }], eose: true, timeMs: 200 });
      await screen.findByTestId("repo-card-rc1");
      // Asked once the card comes near the screen, not for every card on mount.
      expect(repoCountsMock).not.toHaveBeenCalled();
      io.bringAllIntoView();
    } finally {
      vi.unstubAllGlobals();
      __resetNearViewport();
    }
    const card = screen.getByTestId("repo-card-rc1");
    expect(repoCountsMock).toHaveBeenCalledWith("30617:" + "f".repeat(64) + ":ngit");
    expect(await within(card).findByText(/12 issues/)).toBeInTheDocument();
    expect(within(card).getByText(/3 patches/)).toBeInTheDocument();
    // Who stands behind it: a count and up to three ringed faces.
    const who = within(card).getByTestId("repo-contributors-rc1");
    expect(who).toHaveTextContent("4 contributors");
    expect(who.querySelectorAll('[data-testid^="repo-contributor-face-"]')).toHaveLength(3);
    // And whether it is alive.
    expect(within(card).getByTestId("repo-active-rc1")).toHaveTextContent(/active 3h ago/);
  });

  it("labels patches and issues and shows the repo they belong to", async () => {
    setUrlTab("repos");
    render(<SearchResults query="amethyst" pov="nosfabrica" />);
    const patch = ev("pt1", 1617, "a".repeat(64), "narrows the FileProvider root", [
      ["subject", "fix: narrow FileProvider external root"],
      ["a", "30617:" + "f".repeat(64) + ":amethyst"],
    ]);
    const issue = ev("is1", 1621, "b".repeat(64), "crash on launch", [
      ["subject", "Critical: DMs fail in private groups"],
      ["a", "30617:" + "f".repeat(64) + ":amethyst"],
    ]);
    emit({
      hits: [patch, issue].map((event) => ({ event, author: author(event.pubkey, "dev"), rank: null })),
      eose: true,
      timeMs: 200,
    });
    const patchCard = await screen.findByTestId("repo-card-pt1");
    expect(patchCard).toHaveTextContent("Patch");
    expect(patchCard).toHaveTextContent("amethyst"); // the repo it targets
    expect(patchCard).toHaveTextContent("By"); // contributor kicker, not "Maintained by"
    expect(screen.getByTestId("repo-card-is1")).toHaveTextContent("Issue");
  });

  it("renders a list with its title and item count", async () => {
    setUrlTab("lists");
    render(<SearchResults query="follows" pov="nosfabrica" />);
    const list = ev("li1", 30003, "9".repeat(64), "", [
      ["d", "reading"],
      ["title", "Reading List"],
      ["e", "1".repeat(64)],
      ["e", "2".repeat(64)],
      ["a", `30023:${"a".repeat(64)}:x`],
    ]);
    emit({ hits: [{ event: list, author: author(list.pubkey, "gail"), rank: null }], eose: true, timeMs: 200 });
    expect(await screen.findByText("Reading List")).toBeInTheDocument();
    expect(screen.getByTestId("list-count-li1")).toHaveTextContent("3 items");
  });

  it("the Apps tab facets by platform with one tap", async () => {
    setUrlTab("apps");
    render(<SearchResults query="" pov="nosfabrica" />);
    const app = (id: string, name: string, fs: string[]) =>
      ev(id, 32267, id.repeat(32).slice(0, 64), "", [["d", id], ["name", name], ...fs.map((f) => ["f", f])]);
    emit({
      hits: [
        app("a1", "Amethyst", ["android-arm64-v8a"]),
        app("a2", "Damus", ["ios-arm64"]),
        app("a3", "Flotilla", ["web"]),
      ].map((event) => ({ event, author: author(event.pubkey, "x"), rank: null })),
      eose: true,
      timeMs: 90,
    });
    await screen.findByText("Amethyst");
    // Only platforms actually present, with counts.
    const androidChip = screen.getByTestId("app-facet-android");
    expect(androidChip).toHaveTextContent("Android");
    expect(screen.queryByTestId("app-facet-macos")).toBeNull();

    fireEvent.click(androidChip);
    expect(screen.getByText("Amethyst")).toBeInTheDocument();
    expect(screen.queryByText("Damus")).toBeNull();
    expect(screen.queryByText("Flotilla")).toBeNull();

    // All brings everything back.
    fireEvent.click(screen.getByTestId("app-facet-all"));
    expect(screen.getByText("Damus")).toBeInTheDocument();
  });

  it("category chips join the platform facets and stack with them", async () => {
    setUrlTab("apps");
    render(<SearchResults query="" pov="nosfabrica" />);
    const app = (id: string, name: string, fs: string[], ts: string[]) =>
      ev(id, 32267, id.repeat(32).slice(0, 64), "", [
        ["d", id],
        ["name", name],
        ...fs.map((f) => ["f", f]),
        ...ts.map((t) => ["t", t]),
      ]);
    emit({
      hits: [
        app("c1", "Amethyst", ["android-arm64"], ["nostr-client", "social", "android"]),
        app("c2", "Damus", ["ios-arm64"], ["nostr-client"]),
        app("c3", "Blockdoku", ["android-arm64"], ["games"]),
      ].map((event) => ({ event, author: author(event.pubkey, "x"), rank: null })),
      eose: true,
      timeMs: 90,
    });
    await screen.findByText("Amethyst");

    // Categories with counts, best first; a t-tag that just restates a
    // platform word never becomes a category chip.
    expect(screen.getByTestId("app-cat-facet-nostr-client")).toHaveTextContent("nostr-client");
    expect(screen.getByTestId("app-cat-facet-nostr-client")).not.toHaveTextContent(/\d/);
    expect(screen.queryByTestId("app-cat-facet-android")).toBeNull();

    fireEvent.click(screen.getByTestId("app-cat-facet-nostr-client"));
    expect(screen.getByText("Amethyst")).toBeInTheDocument();
    expect(screen.getByText("Damus")).toBeInTheDocument();
    expect(screen.queryByText("Blockdoku")).toBeNull();

    // Facets stack: nostr-client AND Android leaves only Amethyst.
    fireEvent.click(screen.getByTestId("app-facet-android"));
    expect(screen.getByText("Amethyst")).toBeInTheDocument();
    expect(screen.queryByText("Damus")).toBeNull();
  });

  it("license chips complete the facet set and stack with the rest", async () => {
    setUrlTab("apps");
    render(<SearchResults query="" pov="nosfabrica" />);
    const app = (id: string, name: string, license?: string) =>
      ev(id, 32267, id.repeat(32).slice(0, 64), "", [
        ["d", id],
        ["name", name],
        ["f", "android-arm64"],
        ...(license ? [["license", license]] : []),
      ]);
    emit({
      hits: [
        app("l1", "Amethyst", "MIT"),
        app("l2", "Damus", "MIT"),
        app("l3", "Nucube", "CC-BY-NC-ND-4.0"),
        app("l4", "Mystery"),
      ].map((event) => ({ event, author: author(event.pubkey, "x"), rank: null })),
      eose: true,
      timeMs: 90,
    });
    await screen.findByText("Amethyst");
    // A licence is a fact for the app page, not a way people browse: no licence chips.
    expect(screen.queryByTestId("app-lic-facet-mit")).toBeNull();
    expect(screen.queryByTestId("app-cat-facets")).toBeNull();
  });

  // Apps was the one tab with two chip rows. One row now: platforms, a
  // hairline, then the apps' own categories — like Repos.
  // Benjamin, over PlayOnDlna on a phone: a blank line sat where its summary
  // would be. The slot is reserved for a short summary, not for none.
  it("an app with no summary closes the gap", async () => {
    setUrlTab("apps");
    render(<SearchResults query="" pov="nosfabrica" />);
    const bare = ev("bare", 32267, "7".repeat(64), "", [
      ["d", "bare"],
      ["name", "PlayOnDlna"],
      ["f", "android-arm64-v8a"],
    ]);
    emit({ hits: [{ event: bare, author: author(bare.pubkey, "Zapstore"), rank: null }], eose: true, timeMs: 90 });
    const card = await screen.findByTestId("app-card-bare");
    expect(within(card).queryByTestId("app-summary-bare")).toBeNull();
    // The chips sit in the text column, beside the icon — under the name, not under the icon's height.
    const chips = within(card).getByTestId("app-platforms-bare");
    expect(chips.parentElement).toContainElement(within(card).getByText("PlayOnDlna"));
    // The Apps tab says what these are; no pill on every card.
    expect(within(card).queryByTestId("kind-pill")).toBeNull();
  });

  it("the Apps strip is one row: platforms, then categories, without counts", async () => {
    setUrlTab("apps");
    render(<SearchResults query="" pov="nosfabrica" />);
    const app = (id: string, name: string, fs: string[], cats: string[]) =>
      ev(id, 32267, id.repeat(32).slice(0, 64), "", [
        ["d", id],
        ["name", name],
        ...fs.map((f) => ["f", f]),
        ...cats.map((c) => ["t", c]),
      ]);
    emit({
      hits: [
        app("c1", "Amethyst", ["android-arm64-v8a"], ["nostr-client", "android"]),
        app("c2", "Damus", ["ios"], ["nostr-client"]),
        app("c3", "Nucube", ["web"], ["cube"]),
      ].map((event) => ({ event, author: author(event.pubkey, "x"), rank: null })),
      eose: true,
      timeMs: 90,
    });
    await screen.findByText("Amethyst");
    const strip = screen.getByTestId("app-facets");
    expect(within(strip).getByTestId("app-facet-android")).not.toHaveTextContent(/\d/);
    const cat = within(strip).getByTestId("app-cat-facet-nostr-client");
    expect(cat).not.toHaveTextContent(/\d/);
    // Platforms come first, categories after.
    expect(
      within(strip).getByTestId("app-facet-android").compareDocumentPosition(cat) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    fireEvent.click(cat);
    expect(screen.queryByText("Nucube")).toBeNull();
    expect(screen.getByTestId("text-search-stats")).toHaveTextContent("2 of 3 match");
  });

  it("lists earn their place: untitled and empty junk hides, people-packs lead", async () => {
    setUrlTab("lists");
    render(<SearchResults query="" pov="nosfabrica" />);
    const untitled = ev("junk1", 30003, "a".repeat(64), "", [["e", "x".repeat(64)]]);
    const empty = ev("junk2", 30003, "b".repeat(64), "", [["title", "My bookmarks"]]);
    const bookmarks = ev("bm1", 30003, "c".repeat(64), "", [
      ["title", "Reading List"],
      ["e", "y".repeat(64)],
    ]);
    const pack = ev("fs1", 30000, "d".repeat(64), "", [
      ["title", "Verified Human"],
      ["p", "1".repeat(64)],
    ]);
    emit({
      hits: [untitled, empty, bookmarks, pack].map((event) => ({
        event,
        author: author(event.pubkey, "x"),
        rank: null,
      })),
      eose: true,
      timeMs: 100,
    });
    // Junk gone…
    await screen.findByText("Verified Human");
    expect(screen.queryByTestId("list-card-junk1")).toBeNull();
    expect(screen.queryByTestId("list-card-junk2")).toBeNull();
    // …and the people-pack outranks the bookmark list despite arriving after.
    const cards = screen.getAllByTestId(/^list-card-/);
    expect(cards[0].getAttribute("data-testid")).toBe("list-card-fs1");
    expect(within(cards[0] as HTMLElement).queryByTestId("kind-pill")).toBeNull(); // the Lists tab says it
    expect(cards[1].getAttribute("data-testid")).toBe("list-card-bm1");
  });

  // The team: "This is bad, right? We have multiple lists of the same tag" —
  // ten "Nostr devs" packs at 39% overlap. One row per title: the most
  // trusted curator's list carries the fold, the count says how many people
  // all of them add up to, and the faces are the ones most lists agree on.
  // The row promises a group, so a tap opens the group where it is — the
  // lists with their own counts and doors — not one list of five (Benjamin,
  // 2026-09-09: "it said 78 people, the list I clicked has 5").
  it("folds same-title follow packs into one row with the union, and a tap opens the group where it is", async () => {
    setUrlTab("lists");
    render(<SearchResults query="nostr devs" pov="nosfabrica" />);
    const A = "1".repeat(64),
      B = "2".repeat(64),
      C = "3".repeat(64),
      D = "4".repeat(64),
      E = "5".repeat(64);
    profileMapMock.set(A, { name: "alice" });
    const pack = (id: string, pk: string, title: string, members: string[]) =>
      ev(id, 30000, pk, "", [["d", id], ["title", title], ...members.map((m) => ["p", m])]);
    const hits = [
      {
        event: pack("g1", "a".repeat(64), "Nostr devs", [A, B, C]),
        author: { ...author("a".repeat(64), "curator one"), wotRank: 0.5 },
        rank: null,
      },
      {
        event: pack("g2", "b".repeat(64), "#nostr-devs", [A, B, D]),
        author: { ...author("b".repeat(64), "curator two"), wotRank: 0.9 },
        rank: null,
      },
      {
        event: pack("g3", "c".repeat(64), "Nostr Dev", [A, E]),
        author: { ...author("c".repeat(64), "curator three"), wotRank: 0.7 },
        rank: null,
      },
      {
        event: pack("o1", "d".repeat(64), "Bitcoin news", [A, B]),
        author: { ...author("d".repeat(64), "someone"), wotRank: 0.8 },
        rank: null,
      },
    ];
    emit({ hits, eose: true, timeMs: 120 });
    const primary = await screen.findByTestId("list-card-g2");
    expect(screen.queryByTestId("list-card-g1")).toBeNull();
    expect(screen.queryByTestId("list-card-g3")).toBeNull();
    expect(within(primary).getByTestId("list-count-g2")).toHaveTextContent("3 lists · 5 people");
    // The faces most lists agree on lead: alice is in all three.
    const faces = within(primary).getByTestId("list-members-g2");
    await vi.waitFor(() => expect(faces.textContent).toMatch(/^alice/));
    // The row says what it is: the curator who carries the fold, and how many stand behind them.
    expect(primary).toHaveTextContent("curator two & 2 others");
    expect(screen.getByTestId("list-card-o1")).toBeInTheDocument();
    expect(screen.getByTestId("list-card-o1")).not.toHaveTextContent(/others/);
    // No chip beside the card; the card itself is the door to the group.
    expect(screen.queryByTestId("cluster-expand-g2")).toBeNull();
    fireEvent.click(within(primary).getByTestId("list-group-toggle-g2"));
    const group = screen.getByTestId("list-group-g2");
    const rows = within(group).getAllByTestId(/^list-group-list-/);
    expect(rows.map((r) => r.getAttribute("data-testid"))).toEqual([
      "list-group-list-g2",
      "list-group-list-g3",
      "list-group-list-g1",
    ]);
    expect(rows[2]).toHaveTextContent("curator one");
    expect(rows[2]).toHaveTextContent("3 members");
    expect(within(rows[2]).getByRole("link", { name: /open/i }).getAttribute("href")).toMatch(/^\/e\//);
    // No wall of person chips under the lists (Benjamin, 2026-09-09: "remove
    // this section") — the faces on the row already say who the lists agree
    // on, and each list's own page has its roster.
    expect(within(group).queryByTestId("list-group-people")).toBeNull();
    expect(within(group).queryAllByTestId(/^list-group-person-/)).toHaveLength(0);
    fireEvent.click(within(primary).getByTestId("list-group-toggle-g2"));
    expect(screen.queryByTestId("list-group-g2")).toBeNull();
  });

  it("fresh cards say how real-time they are, not just a date", async () => {
    setUrlTab("lists");
    render(<SearchResults query="" pov="nosfabrica" />);
    const fresh = {
      ...ev("fr1", 30000, "a".repeat(64), "", [
        ["title", "Fresh Pack"],
        ["p", "1".repeat(64)],
      ]),
      created_at: Math.floor(Date.now() / 1000) - 120,
    } as NostrEvent;
    const old = {
      ...ev("old1", 30003, "b".repeat(64), "", [
        ["title", "Old Bookmarks"],
        ["e", "x".repeat(64)],
      ]),
      created_at: Math.floor(Date.now() / 1000) - 86400 * 90,
    } as NostrEvent;
    emit({
      hits: [fresh, old].map((event) => ({ event, author: author(event.pubkey, "x"), rank: null })),
      eose: true,
      timeMs: 90,
    });
    await screen.findByText("Fresh Pack");
    expect(screen.getByTestId("list-card-fr1")).toHaveTextContent("2m ago");
    // Beyond a month, a date reads better than "90d ago".
    expect(screen.getByTestId("list-card-old1")).toHaveTextContent(/[A-Z][a-z]{2} \d/);
  });

  it("a Brainstorm follow set shows its members as named faces", async () => {
    setUrlTab("lists");
    profileMapMock.set("1".repeat(64), { name: "david" });
    render(<SearchResults query="verified human" pov="nosfabrica" />);
    const followSet = ev("fs1", 30000, "f".repeat(64), "", [
      ["d", "tl-pin-verified-human"],
      ["title", "Verified Human"],
      ["description", "A Pinned-tag list from Brainstorm."],
      ["p", "1".repeat(64)],
      ["p", "2".repeat(64)],
      ["p", "3".repeat(64)],
    ]);
    emit({
      hits: [{ event: followSet, author: author(followSet.pubkey, "exporter"), rank: null }],
      eose: true,
      timeMs: 150,
    });

    expect(await screen.findByText("Verified Human")).toBeInTheDocument();
    // Members, not generic "items".
    expect(screen.getByTestId("list-count-fs1")).toHaveTextContent("3 members");
    // Search wears no trust rings, face piles included.
    const pile = screen.getByTestId("list-members-fs1");
    const ringed = [...pile.querySelectorAll("span")].filter((el) => el.className.includes("shadow-[0_0_0"));
    expect(ringed.length).toBe(0);
    // Faces carry NAMES, staging-style — an anonymous circle sells nothing.
    expect(await screen.findByText("david")).toBeInTheDocument();
  });

  it("renders media with a thumbnail from imeta", async () => {
    setUrlTab("media");
    render(<SearchResults query="sunset" pov="nosfabrica" />);
    const pic = ev("m1", 20, "8".repeat(64), "sunset over the lake", [
      ["imeta", "url https://img.example/sunset.jpg", "m image/jpeg"],
    ]);
    emit({ hits: [{ event: pic, author: author(pic.pubkey, "hank"), rank: null }], eose: true, timeMs: 200 });
    const img = (await screen.findByTestId("media-thumb-m1")) as HTMLImageElement;
    expect(img.src).toContain("img.example/sunset.jpg");
    expect(screen.getByText(/sunset over the lake/)).toBeInTheDocument();
  });

  // A partner's own mark, by their rules: Divine's logotype in place of the
  // bare host, Dark Green on light and Green on dark, the name always "Divine".
  // Benjamin, over "via cdn.midjourney.com": a CDN hostname tells a reader
  // nothing, so the byline exists only for a brand people recognise.
  it("a Divine video's byline carries the Divine wordmark; an unbranded host gets no byline at all", async () => {
    setUrlTab("media");
    render(<SearchResults query="dance" pov="nosfabrica" />);
    const divine = ev("dv1", 34236, "8".repeat(64), "late night dance", [
      ["d", "dv1"],
      ["title", "late night dance"],
      [
        "imeta",
        "url https://media.divine.video/clips/abc.mp4",
        "m video/mp4",
        "image https://media.divine.video/clips/abc.jpg",
      ],
    ]);
    const other = ev("bl1", 21, "9".repeat(64), "another clip", [
      ["d", "bl1"],
      ["title", "another clip"],
      ["imeta", "url https://blossom.primal.net/xyz.mp4", "m video/mp4"],
    ]);
    emit({
      hits: [
        { event: divine, author: author(divine.pubkey, "dancer"), rank: null },
        { event: other, author: author(other.pubkey, "someone"), rank: null },
      ],
      eose: true,
      timeMs: 200,
    });
    const card = await screen.findByTestId("media-card-dv1");
    expect(within(card).queryByTestId("kind-pill")).toBeNull(); // the picture says what it is
    const mark = within(card).getByRole("img", { name: "Divine" });
    expect(mark.tagName.toLowerCase()).toBe("svg");
    expect(card).not.toHaveTextContent("media.divine.video");
    expect(card).toHaveTextContent(/via/);
    const plain = screen.getByTestId("media-card-bl1");
    expect(plain).not.toHaveTextContent(/via/);
    expect(plain).not.toHaveTextContent("blossom.primal.net");
  });

  // Divine publishes each clip's soundtrack as its own kind-1063 file
  // ("m audio/wav", allow_audio_reuse, an `a` back to the 34236 video) so
  // other creators can reuse the sound. Benjamin, over one of them: "why does
  // this show divine, video media - but its audio?" It is audio — and it
  // duplicates a video that is already in the results, so it stays out.
  it("a Divine sound-reuse file stays out of the Media tab; its video stays in", async () => {
    setUrlTab("media");
    render(<SearchResults query="oh no" pov="nosfabrica" />);
    const pk = "8".repeat(64);
    const video = ev("dvid", 34236, pk, "Oh No!!", [
      ["d", "e4d2"],
      ["title", "Oh No!!"],
      ["imeta", "url https://media.divine.video/clips/e4d2.mp4", "m video/mp4"],
    ]);
    const sound = ev("dsnd", 1063, pk, "Oh No!!", [
      ["url", "https://media.divine.video/1bb23d.wav"],
      ["m", "audio/wav"],
      ["duration", "6.324"],
      ["title", "Oh No!!"],
      ["allow_audio_reuse", "true"],
      ["a", `34236:${pk}:e4d2`, "wss://relay.divine.video"],
    ]);
    const song = ev("indie", 1063, "9".repeat(64), "a whole song", [
      ["url", "https://cdn.example/song.mp3"],
      ["m", "audio/mpeg"],
    ]);
    emit({
      hits: [video, sound, song].map((event) => ({ event, author: author(event.pubkey, "x"), rank: null })),
      eose: true,
      timeMs: 90,
    });
    await screen.findByTestId("media-card-dvid");
    await screen.findByTestId("media-card-indie");
    expect(screen.queryByTestId("media-card-dsnd")).toBeNull();
  });

  // Benjamin, over "Rabbit Hole Recap": their videos never reached the Media
  // tab. Probed: the account has 254 notes and zero events of any media kind;
  // 22 of its last 40 notes carry a video. On Nostr, most media is a note with
  // a file attached — so the Media tab asks for notes too and keeps the ones
  // that carry something to look at.
  it("the Media tab also shows notes that carry a video or picture, and not the text-only ones", async () => {
    setUrlTab("media");
    render(<SearchResults query="Rabbit Hole Recap" pov="nosfabrica" />);
    const notesStream = [...allStreams].reverse().find((c) => c.params.tab === "notes");
    expect(notesStream).toBeTruthy();

    // The media-kinds stream answers with nothing…
    emit({ hits: [], eose: true, timeMs: 120 });
    // …the notes stream with one episode video and one plain reply.
    const rhr = "7".repeat(64);
    const episode = ev("ep395", 1, rhr, "RHR 395: STAY HUMBLE AND STACK SATS https://blossom.primal.net/abc.mp4", [
      ["imeta", "url https://blossom.primal.net/abc.mp4", "m video/mp4", "image https://blossom.primal.net/abc.jpg"],
    ]);
    const plain = ev("reply1", 1, "8".repeat(64), "great episode as always");
    notesStream!.cb({
      hits: [
        { event: episode, author: author(rhr, "RABBIT HOLE RECAP"), rank: null },
        { event: plain, author: author(plain.pubkey, "fan"), rank: null },
      ],
      eose: true,
      timeMs: 140,
      error: null,
    });

    const card = await screen.findByTestId("media-card-ep395");
    expect(card.querySelector("video")).not.toBeNull();
    expect(screen.queryByTestId("media-card-reply1")).toBeNull();
    expect(screen.queryByText(/great episode as always/)).toBeNull();
    expect(screen.queryByTestId("container-no-results")).toBeNull();
  });

  // Their own videos don't say "Rabbit Hole Recap" in the text — they're
  // episode posts. When the query IS a person, the Media tab leads with the
  // media that person published, the way a channel's videos lead on Google.
  it("when the query is a person, the Media tab leads with that person's own media", async () => {
    const RHR = "b".repeat(64);
    suggestMock.mockResolvedValueOnce([
      {
        pubkey: RHR,
        npub: "npub1rhr",
        name: "RABBIT HOLE RECAP",
        about: "a weekly news show",
        nip05: "rhr@primal.net",
        wotRank: 0.9,
        wotFollowers: 7400,
      },
    ]);
    recentByKindsMock.mockResolvedValue([
      ev("ep396", 1, RHR, "RHR 396 https://blossom.primal.net/396.mp4", [
        ["imeta", "url https://blossom.primal.net/396.mp4", "m video/mp4"],
      ]),
      ev("plain", 1, RHR, "new episode drops Friday"),
    ]);
    setUrlTab("media");
    render(<SearchResults query="Rabbit Hole Recap" pov="nosfabrica" />);
    // Neither the media kinds nor the notes mention the show by name.
    emit({ hits: [], eose: true, timeMs: 100 });
    [...allStreams]
      .reverse()
      .find((c) => c.params.tab === "notes")!
      .cb({ hits: [], eose: true, timeMs: 110, error: null });

    const group = await screen.findByTestId("media-from-person");
    expect(group).toHaveTextContent(/From RABBIT HOLE RECAP/);
    expect(recentByKindsMock).toHaveBeenCalledWith(RHR, expect.arrayContaining([1]), expect.any(Number));
    expect(within(group).getByTestId("media-card-ep396").querySelector("video")).not.toBeNull();
    expect(screen.queryByTestId("media-card-plain")).toBeNull();
    expect(screen.queryByTestId("container-no-results")).toBeNull();
  });

  // A profile's "View all" for videos opens Media scoped to the person and narrowed to the
  // video kinds. The request was narrowed and the lead group was not, so a creator who also
  // posts pictures led a page of videos with pictures.
  describe("the Media tab's lead group under a narrowing", () => {
    const MAKER = "c".repeat(64);
    const from = `from:${nip19.npubEncode(MAKER)}`;
    const VIDEO_KINDS = [21, 22, 34235, 34236];
    const posted = () => [
      ev("pic", 20, MAKER, "golden hour", [["imeta", "url https://cdn/sunset.jpg", "m image/jpeg"]]),
      ev("noteclip", 1, MAKER, "from the road https://cdn/road.mp4", [
        ["imeta", "url https://cdn/road.mp4", "m video/mp4"],
      ]),
      ev("long", 21, MAKER, "the drive", [["imeta", "url https://cdn/drive.mp4", "m video/mp4"]]),
      ev("short", 34236, MAKER, "", [
        ["d", "short"],
        ["imeta", "url https://cdn/short.mp4", "m video/mp4"],
      ]),
      ev("vine", 34236, MAKER, "", [
        ["d", "vine"],
        ["imeta", "url https://cdn/vine.mp4", "m video/mp4", "dim 480x480"],
        ["platform", "vine"],
        ["l", "vine-archive", "archive.divine.video"],
      ]),
    ];
    /** The lead group's cards for `query`, and the kinds the person's media was asked by. */
    const leadFor = async (query: string) => {
      suggestMock.mockResolvedValue([
        { pubkey: MAKER, npub: nip19.npubEncode(MAKER), name: "Maker", wotRank: 0.9, wotFollowers: 10 },
      ]);
      // Whatever is asked, everything comes back: what the group shows is the page's to decide.
      recentByKindsMock.mockImplementation(async (pubkey) => (pubkey === MAKER ? posted() : []));
      setUrlTab("media");
      render(<SearchResults query={query} pov="nosfabrica" onQueryRewrite={() => {}} />);
      emit({ hits: [], eose: true, timeMs: 80 });
      const group = await screen.findByTestId("media-from-person");
      const lead = recentByKindsMock.mock.calls.filter(([pk, kinds]) => pk === MAKER && kinds.includes(34236));
      return {
        cards: within(group)
          .getAllByTestId(/^media-card-/)
          .map((el) => el.getAttribute("data-testid")!.replace("media-card-", ""))
          .sort(),
        asked: lead.map(([, kinds]) => kinds),
      };
    };

    it("with no narrowing it is everything they posted that can be looked at, as before", async () => {
      const { cards, asked } = await leadFor(from);
      expect(cards).toEqual(["long", "noteclip", "pic", "short", "vine"]);
      expect(asked).toContainEqual([1, 20, 21, 22, 34235, 34236]);
    });

    it("with `kind:video` it is video events alone, and only those are asked for", async () => {
      const { cards, asked } = await leadFor(`${from} kind:video`);
      expect(cards).toEqual(["long", "short", "vine"]);
      expect(asked).toContainEqual(VIDEO_KINDS);
      expect(asked).not.toContainEqual([1, 20, 21, 22, 34235, 34236]);
    });

    it("with the four kinds typed out it is the same", async () => {
      const { cards, asked } = await leadFor(`${from} kind:21 kind:22 kind:34235 kind:34236`);
      expect(cards).toEqual(["long", "short", "vine"]);
      expect(asked).toContainEqual(VIDEO_KINDS);
    });

    it("with one typed kind it is that kind", async () => {
      expect((await leadFor(`${from} kind:20`)).cards).toEqual(["pic"]);
      cleanup();
      expect((await leadFor(`${from} kind:34236`)).cards).toEqual(["short", "vine"]);
    });

    it("with Classic Vines it is their restored Vines alone", async () => {
      const { cards, asked } = await leadFor(`${from} #vine-archive`);
      expect(cards).toEqual(["vine"]);
      expect(asked).toContainEqual([34236]);
    });

    it("narrowed to a kind the group never holds, there is no group and nothing is asked", async () => {
      suggestMock.mockResolvedValue([
        { pubkey: MAKER, npub: nip19.npubEncode(MAKER), name: "Maker", wotRank: 0.9, wotFollowers: 10 },
      ]);
      recentByKindsMock.mockImplementation(async (pubkey) => (pubkey === MAKER ? posted() : []));
      setUrlTab("media");
      render(<SearchResults query={`${from} kind:1063`} pov="nosfabrica" onQueryRewrite={() => {}} />);
      emit({ hits: [], eose: true, timeMs: 80 });
      // The companion ask for notes that carry a clip answers too: nothing fits there either.
      [...allStreams]
        .reverse()
        .find((c) => c.params.tab === "notes")!
        .cb({ hits: [], eose: true, timeMs: 90, error: null });
      await screen.findByTestId("container-no-results");
      expect(screen.queryByTestId("media-from-person")).toBeNull();
      expect(recentByKindsMock.mock.calls.some(([pk, kinds]) => pk === MAKER && kinds.includes(20))).toBe(false);
    });
  });

  it("a video result IS a playable video, its raw URL hidden behind a host label", async () => {
    setUrlTab("media");
    render(<SearchResults query="clip" pov="nosfabrica" />);
    const vid = ev("sv1", 22, "8".repeat(64), "street clip https://media.divine.video/abc123.mp4", [
      ["imeta", "url https://media.divine.video/abc123.mp4", "m video/mp4"],
    ]);
    emit({ hits: [{ event: vid, author: author(vid.pubkey, "hank"), rank: null }], eose: true, timeMs: 200 });

    const card = await screen.findByTestId("media-card-sv1");
    // The feed's click-to-play video player, not a 64px thumb.
    expect(card.querySelector("video")).not.toBeNull();
    // The caption drops the URL; a quiet source label says where it lives —
    // for a Divine host, Divine's own wordmark rather than the domain.
    expect(card.textContent).not.toContain("https://media.divine.video/abc123.mp4");
    expect(within(card).getByRole("img", { name: "Divine" })).toBeInTheDocument();
    expect(card).toHaveTextContent("street clip");
  });

  it("a caption's nostr mention renders as the person, not a raw URI", async () => {
    setUrlTab("media");
    const friend = "7".repeat(64);
    profileMapMock.set(friend, { name: "bartholin" });
    const { nip19 } = await import("nostr-tools");
    const npub = nip19.npubEncode(friend);
    render(<SearchResults query="gator" pov="nosfabrica" />);
    const vid = ev("nm1", 22, "8".repeat(64), `nostr:${npub} look at this`, [
      ["imeta", "url https://media.example/gator.mp4", "m video/mp4"],
    ]);
    emit({ hits: [{ event: vid, author: author(vid.pubkey, "hank"), rank: null }], eose: true, timeMs: 200 });
    const card = await screen.findByTestId("media-card-nm1");
    const chip = card.querySelector('[data-testid="mention-chip"]');
    expect(chip).not.toBeNull();
    await vi.waitFor(() => expect(chip!).toHaveTextContent("@bartholin"));
    expect(card.textContent).not.toContain("nostr:npub");
  });

  // Benjamin (2026-09-25): "we don't have images as an option or videos — that gets
  // filtered into Media". Photos and Audio sort through the loaded page, counted, like Shop's
  // categories. Videos and Classic Vines are offered on every Media page and change what is
  // asked (lib/mediaFacet), so they carry no count of the page.
  const mixedMedia = () => {
    const pk = "5".repeat(64);
    const photo = ev("p1", 20, pk, "golden hour", [["imeta", "url https://cdn/sunset.jpg", "m image/jpeg"]]);
    const clip1 = ev("v1", 21, pk, "the drive", [["imeta", "url https://cdn/drive.mp4", "m video/mp4"]]);
    const clip2 = ev("v2", 34236, pk, "", [
      ["d", "v2"],
      ["imeta", "url https://cdn/short.mp4", "m video/mp4"],
    ]);
    const voice = ev("a1", 1222, pk, "", [["imeta", "url https://cdn/voice.ogg", "m audio/ogg"]]);
    return {
      hits: [photo, clip1, clip2, voice].map((event) => ({ event, author: author(pk, "Sunset"), rank: null })),
      eose: true,
      timeMs: 120,
    };
  };
  const VIDEOS = "kind:video";

  it("the Media tab sorts a mixed page by photos or audio, counted", async () => {
    setUrlTab("media");
    render(<SearchResults query="sunset" pov="nosfabrica" onQueryRewrite={() => {}} />);
    emit(mixedMedia());
    await screen.findByTestId("media-card-p1");
    const facets = screen.getByTestId("media-facets");
    expect(within(facets).getByTestId("media-facet-photo")).toHaveTextContent(/Photos\s*1/);
    expect(within(facets).getByTestId("media-facet-audio")).toHaveTextContent(/Audio\s*1/);
    // The two that change the request say nothing of the page's count.
    expect(within(facets).getByTestId("media-facet-video")).toHaveTextContent(/^Videos$/);
    expect(within(facets).getByTestId("media-facet-vines")).toHaveTextContent(/^Classic Vines$/);
    expect(
      within(facets)
        .getAllByRole("button")
        .map((b) => b.textContent?.replace(/\s*\d+$/, "")),
    ).toEqual(["All", "Photos", "Videos", "Classic Vines", "Audio"]);
    fireEvent.click(within(facets).getByTestId("media-facet-photo"));
    expect(screen.getAllByTestId(/^media-card-/).map((el) => el.getAttribute("data-testid"))).toEqual([
      "media-card-p1",
    ]);
    expect(screen.getByTestId("text-search-stats")).toHaveTextContent("1 of 4 match");
    fireEvent.click(within(facets).getByTestId("media-facet-all"));
    expect(screen.getAllByTestId(/^media-card-/)).toHaveLength(4);
  });

  it("Videos and Classic Vines are offered on a Media page of one kind, and on one that found nothing", async () => {
    setUrlTab("media");
    render(<SearchResults query="sunset" pov="nosfabrica" onQueryRewrite={() => {}} />);
    const pk = "5".repeat(64);
    emit({
      hits: [
        ev("p1", 20, pk, "", [["imeta", "url https://cdn/a.jpg", "m image/jpeg"]]),
        ev("p2", 20, pk, "", [["imeta", "url https://cdn/b.jpg", "m image/jpeg"]]),
      ].map((event) => ({ event, author: author(pk, "Sunset"), rank: null })),
      eose: true,
      timeMs: 120,
    });
    await screen.findByTestId("media-card-p1");
    const chips = () =>
      within(screen.getByTestId("media-facets"))
        .getAllByRole("button")
        .map((b) => b.textContent);
    // A page of photos alone needs no Photos chip.
    expect(chips()).toEqual(["All", "Videos", "Classic Vines"]);
    expect(screen.getByTestId("media-facet-all")).toHaveAttribute("aria-pressed", "true");

    cleanup();
    allStreams = [];
    render(<SearchResults query={`zzzz ${VIDEOS}`} pov="nosfabrica" onQueryRewrite={() => {}} />);
    emit({ hits: [], eose: true, timeMs: 80 });
    await screen.findByTestId("container-no-results");
    expect(chips()).toEqual(["All", "Videos", "Classic Vines"]);
    expect(screen.getByTestId("media-facet-video")).toHaveAttribute("aria-pressed", "true");
  });

  it("choosing Videos rewrites the query to ask for videos, and All takes them off", async () => {
    setUrlTab("media");
    const onQueryRewrite = vi.fn();
    const view = render(<SearchResults query="sunset sort:rank" pov="nosfabrica" onQueryRewrite={onQueryRewrite} />);
    emit(mixedMedia());
    await screen.findByTestId("media-card-p1");
    fireEvent.click(screen.getByTestId("media-facet-video"));
    // The words and the panel's own tokens stay as they were.
    expect(onQueryRewrite).toHaveBeenLastCalledWith(`sunset sort:rank ${VIDEOS}`);

    // The caller resubmits: the page comes back asking for videos alone.
    allStreams = [];
    streamMock.mockClear();
    view.rerender(<SearchResults query={`sunset ${VIDEOS}`} pov="nosfabrica" onQueryRewrite={onQueryRewrite} />);
    await waitFor(() => expect(mainStreamCalls().length).toBeGreaterThan(0));
    // One request, for the Media tab: no companion ask for notes that carry a clip.
    expect(mainStreamCalls().map(([q, p]) => [q, (p as { tab: string }).tab])).toEqual([
      [`sunset ${VIDEOS} sort:recent`, "media"],
    ]);
    expect(screen.getByTestId("media-facet-video")).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByTestId("media-facet-all")).toHaveAttribute("aria-pressed", "false");
    // Narrowed to videos, the page has no photos or audio to sort by, and no count of a match.
    emit({ hits: mixedMedia().hits.filter((h) => h.event.id.startsWith("v")), eose: true, timeMs: 90 });
    await screen.findByTestId("media-card-v1");
    expect(screen.queryByTestId("media-facet-photo")).toBeNull();
    expect(screen.queryByTestId("text-search-stats")).toBeNull();

    fireEvent.click(screen.getByTestId("media-facet-all"));
    expect(onQueryRewrite).toHaveBeenLastCalledWith("sunset");
    // Pressing the chosen chip again takes it off too.
    onQueryRewrite.mockClear();
    fireEvent.click(screen.getByTestId("media-facet-video"));
    expect(onQueryRewrite).toHaveBeenLastCalledWith("sunset");
  });

  it("choosing Classic Vines rewrites the query to the archive's hashtag, keeping the words and the person", async () => {
    setUrlTab("media");
    const onQueryRewrite = vi.fn();
    const from = `from:${nip19.npubEncode("5".repeat(64))}`;
    const view = render(<SearchResults query={`cats ${from}`} pov="nosfabrica" onQueryRewrite={onQueryRewrite} />);
    emit(mixedMedia());
    await screen.findByTestId("media-card-p1");
    fireEvent.click(screen.getByTestId("media-facet-vines"));
    expect(onQueryRewrite).toHaveBeenLastCalledWith(`cats ${from} #vine-archive`);

    allStreams = [];
    streamMock.mockClear();
    view.rerender(
      <SearchResults query={`cats ${from} #vine-archive`} pov="nosfabrica" onQueryRewrite={onQueryRewrite} />,
    );
    await waitFor(() => expect(mainStreamCalls().length).toBeGreaterThan(0));
    // One request, for the Media tab: no companion ask for notes that carry a clip.
    expect(mainStreamCalls().map(([q, p]) => [q, (p as { tab: string }).tab])).toEqual([
      [`cats ${from} #vine-archive sort:recent`, "media"],
    ]);
    expect(screen.getByTestId("media-facet-vines")).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByTestId("media-facet-video")).toHaveAttribute("aria-pressed", "false");

    // From Vines to Videos is one chip for the other.
    fireEvent.click(screen.getByTestId("media-facet-video"));
    expect(onQueryRewrite).toHaveBeenLastCalledWith(`cats ${from} ${VIDEOS}`);
  });

  it("a link carrying a chip opens with it chosen", async () => {
    window.history.replaceState({}, "", `/?q=${encodeURIComponent(VIDEOS)}&t=media`);
    render(<SearchResults query={VIDEOS} pov="nosfabrica" onQueryRewrite={() => {}} />);
    expect(screen.getByTestId("media-facet-video")).toHaveAttribute("aria-pressed", "true");
    cleanup();
    window.history.replaceState({}, "", "/?q=cats%20%23vine-archive&t=media");
    render(<SearchResults query="cats #vine-archive" pov="nosfabrica" onQueryRewrite={() => {}} />);
    expect(screen.getByTestId("media-facet-vines")).toHaveAttribute("aria-pressed", "true");
    // A hand-typed kind is the reader's own: it narrows the request and presses nothing.
    cleanup();
    window.history.replaceState({}, "", "/?q=kind%3A34236&t=media");
    render(<SearchResults query="kind:34236" pov="nosfabrica" onQueryRewrite={() => {}} />);
    expect(screen.getByTestId("media-facet-all")).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByTestId("media-facet-video")).toHaveAttribute("aria-pressed", "false");
  });

  // `#vine-archive` alone used to leave for /t/vinearchive, a page that asks notes and articles
  // by `#t` and so showed nothing: restored Vines carry the word as a label.
  it("`#vine-archive` alone opens on Media with Classic Vines chosen, and the address says so", async () => {
    window.history.replaceState({}, "", "/?q=%23vine-archive");
    render(<SearchResults query="#vine-archive" pov="nosfabrica" onQueryRewrite={() => {}} />);
    expect(screen.getByTestId("search-tab-media")).toHaveAttribute("aria-selected", "true");
    expect(screen.getByTestId("media-facet-vines")).toHaveAttribute("aria-pressed", "true");
    await waitFor(() => expect(new URLSearchParams(window.location.search).get("t")).toBe("media"));
    expect(new URLSearchParams(window.location.search).get("q")).toBe("#vine-archive");
    // It asked the Media tab, and never the Top page's sections.
    const tabs = streamMock.mock.calls
      .filter(([q]) => String(q).includes("#vine-archive sort:recent"))
      .map(([, p]) => (p as { tab: string }).tab);
    expect(tabs).toEqual(["media"]);
  });

  it("typed on the Top page, `#vine-archive` alone moves the page to Media; any other tag stays put", async () => {
    const view = render(<SearchResults query="jack" pov="nosfabrica" onQueryRewrite={() => {}} />);
    expect(screen.getByTestId("search-tab-top")).toHaveAttribute("aria-selected", "true");
    window.history.replaceState({}, "", "/?q=%23bitcoin-art");
    view.rerender(<SearchResults query="#bitcoin-art" pov="nosfabrica" onQueryRewrite={() => {}} />);
    expect(screen.getByTestId("search-tab-top")).toHaveAttribute("aria-selected", "true");

    streamMock.mockClear();
    window.history.replaceState({}, "", "/?q=%23vine-archive");
    view.rerender(<SearchResults query="#vine-archive" pov="nosfabrica" onQueryRewrite={() => {}} />);
    expect(screen.getByTestId("search-tab-media")).toHaveAttribute("aria-selected", "true");
    await waitFor(() => expect(new URLSearchParams(window.location.search).get("t")).toBe("media"));
    // It asked the Media tab alone: the Top page it was on never asked for the tag.
    const tabs = streamMock.mock.calls
      .filter(([q]) => String(q).includes("#vine-archive sort:recent"))
      .map(([, p]) => (p as { tab: string }).tab);
    expect(tabs).toEqual(["media"]);
    // With words beside it, it is a search like any other and stays where it was typed.
    cleanup();
    window.history.replaceState({}, "", "/?q=cats%20%23vine-archive");
    render(<SearchResults query="cats #vine-archive" pov="nosfabrica" onQueryRewrite={() => {}} />);
    expect(screen.getByTestId("search-tab-top")).toHaveAttribute("aria-selected", "true");
  });

  it("a link that names a tab keeps it, even for `#vine-archive` alone", async () => {
    window.history.replaceState({}, "", "/?q=%23vine-archive&t=all");
    render(<SearchResults query="#vine-archive" pov="nosfabrica" onQueryRewrite={() => {}} />);
    expect(screen.getByTestId("search-tab-all")).toHaveAttribute("aria-selected", "true");
  });

  // The same rule once the page is up. Back, Forward and an in-app link change the address
  // and the query under a mounted page; an address that names a tab is not overridden.
  it("on a page already open, an address that names a tab is not moved to Media", async () => {
    window.history.replaceState({}, "", "/?q=jack&t=all");
    const view = render(<SearchResults query="jack" pov="nosfabrica" onQueryRewrite={() => {}} />);
    expect(screen.getByTestId("search-tab-all")).toHaveAttribute("aria-selected", "true");
    // What Back, or a link to `/?q=%23vine-archive&t=all`, does.
    window.history.pushState({}, "", "/?q=%23vine-archive&t=all");
    view.rerender(<SearchResults query="#vine-archive" pov="nosfabrica" onQueryRewrite={() => {}} />);
    expect(screen.getByTestId("search-tab-all")).toHaveAttribute("aria-selected", "true");
    expect(new URLSearchParams(window.location.search).get("t")).toBe("all");
    expect(streamMock.mock.calls.some(([q, p]) => String(q).includes("#vine-archive") && p.tab === "media")).toBe(
      false,
    );
  });

  // The address names the tab a reader is on once they have picked one, so the tag typed
  // there is searched there. Media is one click away, with the chip already chosen.
  it("typed on a tab the reader picked, `#vine-archive` alone stays on that tab", async () => {
    setUrlTab("notes");
    const view = render(<SearchResults query="jack" pov="nosfabrica" onQueryRewrite={() => {}} />);
    window.history.replaceState({}, "", "/?q=%23vine-archive&t=notes");
    view.rerender(<SearchResults query="#vine-archive" pov="nosfabrica" onQueryRewrite={() => {}} />);
    expect(screen.getByTestId("search-tab-notes")).toHaveAttribute("aria-selected", "true");
    fireEvent.click(screen.getByTestId("search-tab-media"));
    expect(screen.getByTestId("media-facet-vines")).toHaveAttribute("aria-pressed", "true");
  });

  it("with nobody to rewrite the query through, Videos sorts through the loaded page", async () => {
    setUrlTab("media");
    render(<SearchResults query="sunset" pov="nosfabrica" />);
    emit(mixedMedia());
    await screen.findByTestId("media-card-p1");
    expect(screen.queryByTestId("media-facet-vines")).toBeNull();
    fireEvent.click(screen.getByTestId("media-facet-video"));
    expect(screen.getAllByTestId(/^media-card-/).map((el) => el.getAttribute("data-testid"))).toEqual([
      "media-card-v1",
      "media-card-v2",
    ]);
    expect(screen.getByTestId("text-search-stats")).toHaveTextContent("2 of 4 match");
  });

  it("the Media tab shows media — APKs and other file blobs stay out", async () => {
    setUrlTab("media");
    render(<SearchResults query="" pov="nosfabrica" />);
    const apk = ev("apk1", 1063, "5".repeat(64), "cooking.zap.app@3.2.2", [
      ["url", "https://cdn.zapstore.dev/abc.apk"],
      ["m", "application/vnd.android.package-archive"],
    ]);
    const photo = ev("ph1", 1063, "6".repeat(64), "sunset", [
      ["url", "https://cdn.example/sunset.jpg"],
      ["m", "image/jpeg"],
    ]);
    emit({
      hits: [apk, photo].map((event) => ({ event, author: author(event.pubkey, "x"), rank: null })),
      eose: true,
      timeMs: 90,
    });
    await screen.findByTestId("media-card-ph1");
    expect(screen.queryByTestId("media-card-apk1")).toBeNull();
  });

  it("an audio result gets the real track player", async () => {
    setUrlTab("media");
    render(<SearchResults query="remix" pov="nosfabrica" />);
    const track = ev("au1", 1222, "9".repeat(64), "Dilemma (Breezy Dance Remix) https://media.divine.video/song.mp4", [
      ["imeta", "url https://media.divine.video/song.mp4", "m audio/mp4"],
    ]);
    emit({ hits: [{ event: track, author: author(track.pubkey, "breezy"), rank: null }], eose: true, timeMs: 200 });
    const card = await screen.findByTestId("media-card-au1");
    expect(card.querySelector('[data-testid="embedded-track"]')).not.toBeNull();
    // The track's source pill follows the byline rule: the brand's name, never the raw host.
    expect(card).toHaveTextContent("Divine");
    expect(card).not.toHaveTextContent(/media\.divine\.video/i);
  });

  it("an audio result from an unbranded host carries no source pill", async () => {
    setUrlTab("media");
    render(<SearchResults query="demo" pov="nosfabrica" />);
    const track = ev("au2", 1222, "9".repeat(64), "demo take", [
      ["imeta", "url https://blossom.band/take.mp3", "m audio/mpeg"],
    ]);
    emit({ hits: [{ event: track, author: author(track.pubkey, "someone"), rank: null }], eose: true, timeMs: 200 });
    const card = await screen.findByTestId("media-card-au2");
    expect(card.querySelector('[data-testid="embedded-track"]')).not.toBeNull();
    expect(card).not.toHaveTextContent("blossom.band");
  });

  it("a video with a poster image in imeta shows the poster, not an icon", async () => {
    setUrlTab("media");
    render(<SearchResults query="talk" pov="nosfabrica" />);
    const vid = ev("v1", 21, "8".repeat(64), "conference talk", [
      ["imeta", "url https://cdn.example/talk.mp4", "m video/mp4", "image https://cdn.example/talk-poster.jpg"],
    ]);
    emit({ hits: [{ event: vid, author: author(vid.pubkey, "hank"), rank: null }], eose: true, timeMs: 200 });
    const card = await screen.findByTestId("media-card-v1");
    expect(card.querySelector("video")?.getAttribute("poster")).toContain("talk-poster.jpg");
  });

  it("a bare video URL still gets a real first-frame thumb via <video>", async () => {
    setUrlTab("media");
    render(<SearchResults query="clip" pov="nosfabrica" />);
    const vid = ev("v2", 22, "8".repeat(64), "street clip", [
      ["imeta", "url https://cdn.example/clip.mp4", "m video/mp4"],
    ]);
    emit({ hits: [{ event: vid, author: author(vid.pubkey, "hank"), rank: null }], eose: true, timeMs: 200 });
    const card = await screen.findByTestId("media-card-v2");
    const video = card.querySelector("video") as HTMLVideoElement;
    expect(video).not.toBeNull();
    expect(video.getAttribute("src")).toContain("clip.mp4");
    // metadata-only fetch until the viewer engages.
    expect(video.getAttribute("preload")).toBe("metadata");
  });

  it("in browse, the trust and follower sorts are unavailable — a link carrying one falls back to newest, and the panel says why", async () => {
    window.history.replaceState({}, "", "/?t=notes&f=sort%3Arank");
    render(<SearchResults query="sort:rank" pov="nosfabrica" onQueryRewrite={vi.fn()} />);
    await vi.waitFor(() => expect(mainStreamCalls().length).toBeGreaterThan(0));
    const [q] = mainStreamCalls().at(-1)!;
    expect(String(q)).toMatch(/sort:recent/);
    expect(String(q)).not.toMatch(/sort:rank/);
    fireEvent.click(screen.getByTestId("search-filters-toggle"));
    const sort = screen.getByTestId("filter-sort") as HTMLSelectElement;
    expect(sort).toHaveValue("recent");
    const option = (v: string) => [...sort.querySelectorAll("option")].find((o) => o.value === v)!;
    expect(option("rank").disabled).toBe(true);
    expect(option("followers").disabled).toBe(true);
    expect(option("recent").disabled).toBe(false);
    expect(screen.getByTestId("filter-sort-hint")).toHaveTextContent(/need a search term/i);
  });

  it("the browse hint is a footnote under the row, not a tenant of the Sort column — Sort and Time stand at one height", () => {
    window.history.replaceState({}, "", "/?t=notes");
    render(<SearchResults query="" pov="nosfabrica" onQueryRewrite={vi.fn()} />);
    fireEvent.click(screen.getByTestId("search-filters-toggle"));
    const sort = screen.getByTestId("filter-sort");
    const time = screen.getByTestId("filter-date");
    const hint = screen.getByTestId("filter-sort-hint");
    expect(sort.closest("label")).not.toContainElement(hint);
    expect(hint.className).toMatch(/basis-full/);
    // Same field, same height, same width rule — nothing to line up by eye.
    expect(time.className).toBe(sort.className);
    expect(sort.closest("label")!.className).toBe(time.closest("label")!.className);
  });

  it("with words, every sort is offered and honoured", async () => {
    render(<SearchResults query="bitcoin sort:rank" pov="nosfabrica" onQueryRewrite={vi.fn()} />);
    await vi.waitFor(() => expect(mainStreamCalls().length).toBeGreaterThan(0));
    expect(String(mainStreamCalls().at(-1)![0])).toMatch(/sort:rank/);
    fireEvent.click(screen.getByTestId("search-filters-toggle"));
    const sort = screen.getByTestId("filter-sort") as HTMLSelectElement;
    expect(sort).toHaveValue("rank");
    expect([...sort.querySelectorAll("option")].every((o) => !o.disabled)).toBe(true);
    expect(screen.queryByTestId("filter-sort-hint")).toBeNull();
  });

  it("Filters offers a visitor one line to sign in for their own perspective; a member sees none", () => {
    render(<SearchResults query="bitcoin" pov="nosfabrica" onQueryRewrite={vi.fn()} />);
    fireEvent.click(screen.getByTestId("search-filters-toggle"));
    const line = screen.getByTestId("filters-signin");
    expect(line).toHaveTextContent("Sign in to rank through your own network");
    expect(within(line).getByRole("link").getAttribute("href")).toMatch(/^\/login/);
    cleanup();
    render(<SearchResults query="bitcoin" pov="nosfabrica" userPubkey={"a".repeat(64)} onQueryRewrite={vi.fn()} />);
    fireEvent.click(screen.getByTestId("search-filters-toggle"));
    expect(screen.queryByTestId("filters-signin")).toBeNull();
  });

  it("filters write visible syntax into the query via onQueryRewrite", async () => {
    const rewrite = vi.fn();
    render(<SearchResults query="bitcoin" pov="nosfabrica" onQueryRewrite={rewrite} />);

    fireEvent.click(screen.getByTestId("search-filters-toggle"));
    openAdvanced();
    fireEvent.change(screen.getByTestId("filter-sort"), { target: { value: "recent" } });
    expect(rewrite).toHaveBeenLastCalledWith("bitcoin sort:recent");

    fireEvent.change(screen.getByTestId("filter-date"), { target: { value: "custom" } });
    fireEvent.change(screen.getByTestId("filter-since"), { target: { value: "2026-01-01" } });
    expect(rewrite).toHaveBeenLastCalledWith("bitcoin since:2026-01-01");

    fireEvent.click(screen.getByTestId("filter-spam"));
    expect(rewrite).toHaveBeenLastCalledWith("bitcoin include:spam");
  });

  // Probed 2026-09-03: the relay ignores filter:rank and has no hops token, and
  // sort:text orders exactly like include:spam. Benjamin: show only filters
  // that are real. So the panel drops those, and the two that people still
  // want — Verified only, and how far to cast the net — are done on the client.
  describe("filters that are real", () => {
    it("offers no relay filter the relay ignores", () => {
      render(<SearchResults query="bitcoin" pov="nosfabrica" onQueryRewrite={vi.fn()} />);
      fireEvent.click(screen.getByTestId("search-filters-toggle"));
      expect(screen.queryByTestId("filter-min-tier")).toBeNull();
      const sorts = [...(screen.getByTestId("filter-sort") as HTMLSelectElement).options].map((o) => o.value);
      expect(sorts).toEqual(["", "recent", "rank", "followers"]);
    });

    it("Verified only is a client toggle that writes trust:verified and hides unrated authors", async () => {
      const rewrite = vi.fn();
      setUrlTab("people");
      const RATED = "1".repeat(64);
      const UNRATED = "2".repeat(64);
      scoreOfMock.mockImplementation((pk) => (pk === UNRATED ? null : 0.85));
      const { rerender } = render(<SearchResults query="jack" pov="nosfabrica" onQueryRewrite={rewrite} />);
      fireEvent.click(screen.getByTestId("search-filters-toggle"));
      // The Verified-only control is gone (results are verified by construction);
      // the token still works for a shared link, and the page honours it itself.
      expect(screen.queryByTestId("filter-verified")).toBeNull();
      rerender(<SearchResults query="jack trust:verified" pov="nosfabrica" onQueryRewrite={rewrite} />);
      emit({
        hits: [
          { event: person("p0", RATED, "rated"), author: author(RATED, "rated"), rank: null },
          { event: person("p1", UNRATED, "unrated"), author: author(UNRATED, "unrated"), rank: null },
        ],
        eose: true,
        timeMs: 100,
      });
      await screen.findByTestId("result-profile-0");
      expect(screen.getByTestId("result-profile-0")).toHaveTextContent("rated");
      expect(screen.queryByTestId("result-profile-1")).toBeNull();
      // Off the wire, and the relay is asked for a deeper page to filter from.
      const main = mainStreamCalls().at(-1)!;
      expect(main[0]).toBe("jack trust:verified");
      expect((main[1] as { limit?: number }).limit).toBeGreaterThanOrEqual(200);
    });

    // The relay's own floor, at the far end of the same dial as "Include unranked". A floor
    // DELETES the rows below it (vespa-relay store e1ecd7f23e), so the two cannot both be on.
    it("a trust floor writes filter:rank:gte:N, and turns the spam waiver off", () => {
      const rewrite = vi.fn();
      render(<SearchResults query="bitcoin include:spam" pov="nosfabrica" onQueryRewrite={rewrite} />);
      fireEvent.click(screen.getByTestId("search-filters-toggle"));
      // Advanced opens itself when a shared link set one of its controls.
      const floor = screen.getByTestId("filter-rank-floor") as HTMLSelectElement;
      expect([...floor.options].map((o) => o.value)).toEqual(["", "25", "50", "75", "90"]);
      fireEvent.change(floor, { target: { value: "50" } });
      expect(rewrite).toHaveBeenLastCalledWith("bitcoin filter:rank:gte:50");
    });

    it("the floor reads back out of a hand-typed query, and clears", () => {
      const rewrite = vi.fn();
      render(<SearchResults query="bitcoin filter:rank:gte:75" pov="nosfabrica" onQueryRewrite={rewrite} />);
      fireEvent.click(screen.getByTestId("search-filters-toggle"));
      expect((screen.getByTestId("filter-rank-floor") as HTMLSelectElement).value).toBe("75");
      expect(screen.getByTestId("filters-active-count")).toHaveTextContent("1");
      fireEvent.change(screen.getByTestId("filter-rank-floor"), { target: { value: "" } });
      expect(rewrite).toHaveBeenLastCalledWith("bitcoin");
    });

    // The menu is coarse; the grammar takes any 0..100. A typed floor the menu has no step
    // for must still SHOW, or the panel says "No floor" while the badge counts one.
    it("a hand-typed floor joins the menu rather than reading as none", () => {
      render(<SearchResults query="bitcoin filter:rank:gte:33" pov="nosfabrica" onQueryRewrite={vi.fn()} />);
      fireEvent.click(screen.getByTestId("search-filters-toggle"));
      const floor = screen.getByTestId("filter-rank-floor") as HTMLSelectElement;
      expect(floor.value).toBe("33");
      expect([...floor.options].map((o) => o.value)).toEqual(["", "25", "33", "50", "75", "90"]);
      expect(screen.getByTestId("filters-active-count")).toHaveTextContent("1");
    });

    it("switching the spam waiver back on drops the floor", () => {
      const rewrite = vi.fn();
      render(<SearchResults query="bitcoin filter:rank:gte:50" pov="nosfabrica" onQueryRewrite={rewrite} />);
      fireEvent.click(screen.getByTestId("search-filters-toggle"));
      fireEvent.click(screen.getByTestId("filter-spam"));
      expect(rewrite).toHaveBeenLastCalledWith("bitcoin include:spam");
    });

    // `observer:` is a debug token: typed by hand, drawn as a pill in the box, and given no
    // control here on purpose. The panel must neither show it nor count it.
    it("offers no Ranking-as control, and does not count a typed observer", () => {
      const rewrite = vi.fn();
      const GAL = "f".repeat(64);
      render(<SearchResults query={`bitcoin observer:${GAL}`} pov="nosfabrica" onQueryRewrite={rewrite} />);
      fireEvent.click(screen.getByTestId("search-filters-toggle"));
      expect(screen.queryByTestId("filter-observer")).toBeNull();
      expect(screen.queryByTestId("filters-active-count")).toBeNull();
      // Advanced stays shut: a typed observer is not something it can show.
      expect(screen.queryByTestId("filters-advanced")).toBeNull();
    });

    it("dates are presets — one tap for the past week — with Custom revealing the pickers", () => {
      const rewrite = vi.fn();
      render(<SearchResults query="bitcoin" pov="nosfabrica" onQueryRewrite={rewrite} />);
      fireEvent.click(screen.getByTestId("search-filters-toggle"));
      expect(screen.queryByTestId("filter-since")).toBeNull();
      const preset = screen.getByTestId("filter-date") as HTMLSelectElement;
      expect([...preset.options].map((o) => o.value)).toEqual(["any", "day", "week", "month", "year", "custom"]);
      fireEvent.change(preset, { target: { value: "week" } });
      const weekAgo = new Date();
      weekAgo.setDate(weekAgo.getDate() - 7);
      const ymd = `${weekAgo.getFullYear()}-${String(weekAgo.getMonth() + 1).padStart(2, "0")}-${String(weekAgo.getDate()).padStart(2, "0")}`;
      expect(rewrite).toHaveBeenLastCalledWith(`bitcoin since:${ymd}`);
      fireEvent.change(preset, { target: { value: "custom" } });
      expect(screen.getByTestId("filter-since")).toBeInTheDocument();
      expect(screen.getByTestId("filter-until")).toBeInTheDocument();
    });

    // Benjamin's slider: "Trust distance" — how far the search casts its net.
    // The relay can't; the viewer's own follow graph can. Signed out there is
    // no "you" to measure from, so the control isn't there.
    it("reach — People you follow · Everyone — only for a signed-in viewer", async () => {
      const rewrite = vi.fn();
      render(<SearchResults query="jack" pov="nosfabrica" onQueryRewrite={rewrite} />);
      fireEvent.click(screen.getByTestId("search-filters-toggle"));
      openAdvanced();
      expect(screen.queryByTestId("filter-reach")).toBeNull();
      cleanup();
      render(<SearchResults query="jack" pov="nosfabrica" userPubkey={"e".repeat(64)} onQueryRewrite={rewrite} />);
      fireEvent.click(screen.getByTestId("search-filters-toggle"));
      openAdvanced();
      const reach = screen.getByTestId("filter-reach");
      expect(reach).toHaveTextContent("People you follow");
      expect(reach).not.toHaveTextContent("Friends of friends");
      expect(reach).toHaveTextContent("Everyone");
      fireEvent.click(screen.getByTestId("filter-reach-follows"));
      expect(rewrite).toHaveBeenLastCalledWith("jack reach:follows");
    });

    it("reach:follows keeps only people you follow", async () => {
      setUrlTab("people");
      const ME = "e".repeat(64);
      const FOLLOWED = "1".repeat(64);
      const STRANGER = "2".repeat(64);
      reachMock.mockReturnValue({ direct: new Set([FOLLOWED]), ready: true });
      render(<SearchResults query="jack reach:follows" pov="nosfabrica" userPubkey={ME} onQueryRewrite={vi.fn()} />);
      emit({
        hits: [
          { event: person("p0", STRANGER, "stranger"), author: author(STRANGER, "stranger"), rank: null },
          { event: person("p1", FOLLOWED, "friend"), author: author(FOLLOWED, "friend"), rank: null },
        ],
        eose: true,
        timeMs: 100,
      });
      await screen.findByTestId("result-profile-0");
      expect(screen.getByTestId("result-profile-0")).toHaveTextContent("friend");
      expect(screen.queryByText("stranger")).toBeNull();
      expect(reachMock).toHaveBeenCalledWith(ME);
    });

    it("a plain signed-in search doesn't load the viewer's network", () => {
      setUrlTab("people");
      const ME = "e".repeat(64);
      render(<SearchResults query="jack" pov="nosfabrica" userPubkey={ME} onQueryRewrite={vi.fn()} />);
      expect(reachMock).not.toHaveBeenCalledWith(ME);
    });

    // With the tokens gone from the box, the Filters button carries the count.
    it("the Filters button shows how many filters are on", () => {
      render(<SearchResults query="btc sort:rank trust:verified" pov="nosfabrica" onQueryRewrite={vi.fn()} />);
      expect(screen.getByTestId("search-filters-toggle")).toHaveTextContent("Filters");
      expect(screen.getByTestId("filters-active-count")).toHaveTextContent("2");
      cleanup();
      render(<SearchResults query="btc" pov="nosfabrica" onQueryRewrite={vi.fn()} />);
      expect(screen.queryByTestId("filters-active-count")).toBeNull();
    });

    it("the panel reads current filter state back from the query", () => {
      render(
        <SearchResults
          query="btc sort:rank include:spam trust:verified reach:follows"
          pov="nosfabrica"
          userPubkey={"e".repeat(64)}
          onQueryRewrite={vi.fn()}
        />,
      );
      fireEvent.click(screen.getByTestId("search-filters-toggle"));
      openAdvanced();
      expect((screen.getByTestId("filter-sort") as HTMLSelectElement).value).toBe("rank");
      // Advanced opens itself when one of its controls is set.
      expect(screen.getByTestId("filters-advanced-toggle").getAttribute("aria-expanded")).toBe("true");
      expect((screen.getByTestId("filter-spam") as HTMLInputElement).checked).toBe(true);
      expect(screen.getByTestId("filter-reach-follows").getAttribute("aria-pressed")).toBe("true");
    });

    // The team: less busy. Sort and date show at once — the two anyone uses;
    // trust distance and unranked accounts wait behind one word.
    it("the Filters panel shows sort and date up front, and the rest behind Advanced", () => {
      render(<SearchResults query="btc" pov="nosfabrica" userPubkey={"e".repeat(64)} onQueryRewrite={vi.fn()} />);
      fireEvent.click(screen.getByTestId("search-filters-toggle"));
      expect(screen.getByTestId("filter-sort")).toBeInTheDocument();
      expect(screen.getByTestId("filter-date")).toBeInTheDocument();
      expect(screen.queryByTestId("filter-spam")).toBeNull();
      expect(screen.queryByTestId("filter-reach")).toBeNull();
      const advanced = screen.getByTestId("filters-advanced-toggle");
      expect(advanced.getAttribute("aria-expanded")).toBe("false");
      fireEvent.click(advanced);
      expect(screen.getByTestId("filter-spam")).toBeInTheDocument();
      expect(screen.getByTestId("filter-reach")).toBeInTheDocument();
      // Ranking through someone else's eyes is gone — nobody asked to see the
      // network as a stranger sees it (Benjamin, 2026-09-09: "this is not
      // needed"). The lens is the Brainstorm / My perspective toggle.
      expect(screen.queryByTestId("filter-rank-as")).toBeNull();
      expect(screen.queryByTestId("filter-verified")).toBeNull();
    });
  });

  // On the composed page the panel reads the People section rather than asking
  // the relay the same question again (the section asks it deeper).
  it("raises a knowledge panel when a person matches the query strongly", async () => {
    const alice = {
      pubkey: "b".repeat(64),
      npub: "npub1panel",
      name: "alice",
      about: "chief bitcoiner",
      nip05: "alice@example.com",
      wotRank: 0.9,
      wotFollowers: 1234,
    };
    render(<SearchResults query="alice" pov="nosfabrica" />);
    const people = allStreams.find((s) => s.params.tab === "people")!;
    people.cb({
      hits: [
        {
          event: {
            id: "k0",
            kind: 0,
            pubkey: alice.pubkey,
            tags: [],
            content: "{}",
            created_at: 1,
            sig: "s",
          } as NostrEvent,
          author: alice,
          rank: null,
        },
      ],
      eose: true,
      timeMs: 10,
      error: null,
    });
    const panel = await screen.findByTestId("search-knowledge-panel");
    expect(panel).toHaveTextContent("alice");
    expect(panel).toHaveTextContent("chief bitcoiner");
    // The deep-dive CTA links to the full profile.
    expect(screen.getByTestId("knowledge-panel-profile").getAttribute("href")).toBe("/p/npub1panel");
  });

  // Benjamin (2026-09-24): Handled's profile shows two songs and `from:Handled`
  // finds them, but "handled" on the Music tab said Nothing found — the relay
  // holds no track events for them and Wavlake's word search knows no
  // "handled". The Media tab already leads with a named person's own media;
  // the Music tab now leads with a named person's own music.
  it("on the Music tab, words that name a person find that person's music, as their profile does", async () => {
    setUrlTab("music");
    const handled = {
      pubkey: "c".repeat(64),
      npub: nip19.npubEncode("c".repeat(64)),
      name: "Handled",
      picture: "https://img/handled.jpg",
      wotRank: 0.8,
      wotFollowers: 36,
    };
    catalogueMock.mockImplementation((pk) =>
      pk === handled.pubkey
        ? {
            artist: {
              id: "wl-handled",
              name: "Handled",
              url: "https://wavlake.com/artist/wl-handled",
              artworkUrl: "https://img/handled.jpg",
              artistNpub: handled.npub,
            },
            songs: [
              {
                id: "wavlake:paper-thin",
                title: "Paper Thin",
                artist: "Handled",
                audio: "https://cdn/paper-thin.mp3",
                durationSec: 297,
                url: "https://wavlake.com/track/paper-thin",
                source: "wavlake",
                artistNpub: handled.npub,
              },
              {
                id: "wavlake:need-you-whole",
                title: "Need You Whole",
                artist: "Handled",
                audio: "https://cdn/nyw.mp3",
                durationSec: 219,
                url: "https://wavlake.com/track/nyw",
                source: "wavlake",
                artistNpub: handled.npub,
              },
            ],
            loading: false,
          }
        : { artist: null, songs: [], loading: false },
    );
    suggestMock.mockResolvedValue([handled]);
    render(<SearchResults query="handled" pov="nosfabrica" />);
    emit({ hits: [], eose: true, timeMs: 50 });
    await screen.findByTestId("search-knowledge-panel");
    const songs = await screen.findByTestId("music-songs");
    expect(within(songs).getByTestId("wavlake-song-wavlake:paper-thin")).toHaveTextContent("Paper Thin");
    expect(within(songs).getByTestId("wavlake-song-wavlake:need-you-whole")).toBeInTheDocument();
    expect(screen.getByTestId("music-top-result")).toHaveTextContent("Handled");
    expect(screen.queryByTestId("container-no-results")).toBeNull();
  });

  it("a person's music view with no songs here says so and offers the profile, instead of a blank Nothing found", async () => {
    setUrlTab("music");
    const pk = "d".repeat(64);
    const npub = nip19.npubEncode(pk);
    suggestMock.mockResolvedValue([{ pubkey: pk, npub, name: "Matt Finlay", wotRank: 0.5, wotFollowers: 10 }]);
    render(<SearchResults query={`from:${npub}`} pov="nosfabrica" />);
    emit({ hits: [], eose: true, timeMs: 50 });
    const empty = await screen.findByTestId("music-scoped-empty");
    expect(empty).toHaveTextContent("No songs from Matt Finlay here yet");
    expect(within(empty).getByRole("link", { name: /profile/i })).toHaveAttribute("href", `/p/${npub}`);
    expect(screen.queryByTestId("container-no-results")).toBeNull();
  });

  // Benjamin (2026-09-24): Matt Finlay is the first face on the Musicians
  // shelf and his music view was empty — his music lives on Fountain, linked
  // from his notes, which the panel beside the empty state was already playing.
  it("a person's music view plays the songs they linked on Fountain, as their panel does", async () => {
    setUrlTab("music");
    const pk = "d".repeat(64);
    const npub = nip19.npubEncode(pk);
    suggestMock.mockResolvedValue([{ pubkey: pk, npub, name: "Matt Finlay", wotRank: 0.5, wotFollowers: 10 }]);
    recentByKindsMock.mockImplementation(async (pubkey, kinds) =>
      pubkey === pk && kinds.includes(1)
        ? [
            ev("f1", 1, pk, "New one out now https://fountain.fm/track/abc123"),
            ev("f2", 1, pk, "Homegrown ep 4 https://fountain.fm/episode/ep4"),
          ]
        : [],
    );
    fountainItemMock.mockImplementation(async (url: string) =>
      url.includes("abc123")
        ? {
            kind: "track",
            id: "abc123",
            show: "Matt Finlay",
            title: "Homegrown Blues",
            description: null,
            image: "https://img/hb.jpg",
            audio: "https://cdn/hb.mp3",
            url,
          }
        : {
            kind: "episode",
            id: "ep4",
            show: "Homegrown",
            title: "Episode 4 • Listen on Fountain",
            description: null,
            image: null,
            audio: "https://cdn/ep4.mp3",
            url,
          },
    );
    render(<SearchResults query={`from:${npub}`} pov="nosfabrica" />);
    emit({ hits: [], eose: true, timeMs: 50 });
    const songs = await screen.findByTestId("music-songs");
    const row = within(songs).getByTestId("fountain-song-fountain:abc123");
    expect(row).toHaveTextContent("Homegrown Blues");
    expect(within(row).getByTestId("track-source")).toHaveAttribute("title", "Fountain");
    expect(within(songs).getByTestId("fountain-song-fountain:ep4")).toHaveTextContent("Episode 4");
    expect(within(songs).getByTestId("fountain-song-fountain:ep4")).not.toHaveTextContent("Listen on Fountain");
    expect(screen.getByTestId("music-top-result")).toHaveTextContent("1 song · 1 episode");
    expect(screen.queryByTestId("music-scoped-empty")).toBeNull();
  });

  it("keeps quiet when the top person is only a weak match", async () => {
    setUrlTab("notes");
    suggestMock.mockResolvedValueOnce([
      { pubkey: "b".repeat(64), npub: "npub1x", name: "completely different", wotRank: null, wotFollowers: null },
    ]);
    render(<SearchResults query="alice" pov="nosfabrica" />);
    emit({ hits: [], eose: true, timeMs: 50 });
    await screen.findByTestId("container-no-results");
    expect(screen.queryByTestId("search-knowledge-panel")).toBeNull();
  });

  it("never probes for a panel when the query carries syntax", () => {
    render(<SearchResults query="alice from:npub1abc" pov="nosfabrica" />);
    expect(suggestMock).not.toHaveBeenCalled();
  });

  it("shows the relay's refusal reason when the stream errors", async () => {
    setUrlTab("notes");
    render(<SearchResults query="jack" pov="nosfabrica" />);
    emit({ error: "auth-required: name a lens" });
    expect(await screen.findByTestId("search-error")).toHaveTextContent("auth-required");
  });

  it("says so plainly when a search finds nothing", async () => {
    setUrlTab("notes");
    render(<SearchResults query="zzz" pov="nosfabrica" />);
    emit({ hits: [], eose: true, timeMs: 100 });
    expect(await screen.findByTestId("container-no-results")).toBeInTheDocument();
  });

  // Tap Staci's Shop, switch to Articles where she has nothing: a door, not a dead end.
  it("an empty tab under a scope names the person, offers what they do publish, and switches the tab in place", async () => {
    const joe = "e".repeat(64);
    const npub = nip19.npubEncode(joe);
    contentMock.mockImplementation(
      (pks: string[]) =>
        new Map(
          pks.map((pk) => [
            pk,
            pk === joe
              ? {
                  chips: [
                    { key: "shop", label: "Shop", tab: "shop", liveNow: false },
                    { key: "articles", label: "Articles", tab: "articles", liveNow: false },
                  ],
                }
              : undefined,
          ]),
        ),
    );
    suggestMock.mockResolvedValue([{ pubkey: joe, npub, name: "Joe Martin", wotRank: 0.9, wotFollowers: 3 }]);
    setUrlTab("articles");
    render(<SearchResults query={`from:${npub}`} pov="nosfabrica" />);
    emit({ hits: [], eose: true, timeMs: 100 });
    const empty = await screen.findByTestId("container-no-results");
    await vi.waitFor(() => expect(empty).toHaveTextContent("Joe Martin hasn't published articles here yet"));
    const chips = within(empty).getByTestId("scoped-empty-chips");
    expect(within(chips).queryByTestId("person-content-chip-articles")).toBeNull();
    expect(within(empty).getByTestId("scoped-empty-all").getAttribute("href")).toBe(scopedSearchHref(joe, "top"));
    fireEvent.click(within(chips).getByTestId("person-content-chip-shop"));
    await vi.waitFor(() => expect(screen.getByTestId("search-tab-shop")).toHaveAttribute("aria-selected", "true"));
    expect(new URLSearchParams(window.location.search).get("t")).toBe("shop");
    // Benjamin (2026-09-25): "See everything from …" changed the URL and nothing moved —
    // the page reads its tab once, on mount. The link switches the tab the way the chips do.
    emit({ hits: [], eose: true, timeMs: 100 });
    const all = await screen.findByTestId("scoped-empty-all");
    fireEvent.click(all);
    await vi.waitFor(() => expect(screen.getByTestId("search-tab-top")).toHaveAttribute("aria-selected", "true"));
    expect(new URLSearchParams(window.location.search).get("t")).toBeNull();
    contentMock.mockImplementation(() => new Map());
  });
});

// The Notes tab showed "@nprofile1q…", "Replying to @someone" and "↳ quoted
// note" (megistus, 2026-09-07) because search knew only each hit's author.
// A note names who it mentions, who it answers, and shows what it quotes.
describe("notes on the search page name who they mention", () => {
  it("a note's mention, reply target and quote read as people and a card, never raw keys", async () => {
    setUrlTab("notes");
    const CAROL = "c".repeat(64);
    const DAVE = "d".repeat(64);
    const QUOTER = "b".repeat(64);
    const QUOTED = "e".repeat(64);
    profileMapMock.set(CAROL, { name: "carol" });
    profileMapMock.set(DAVE, { name: "dave" });
    profileMapMock.set(QUOTER, { name: "quoter" });
    refEventsMock.mockResolvedValue([
      {
        id: QUOTED,
        kind: 1,
        pubkey: QUOTER,
        content: "the quoted words",
        tags: [],
        created_at: 1,
        sig: "s",
      } as NostrEvent,
    ]);
    render(<SearchResults query="bitcoin" pov="nosfabrica" />);
    const note = ev(
      "n1",
      1,
      "a".repeat(64),
      `Yo quiero nostr:${nip19.nprofileEncode({ pubkey: CAROL })} nostr:${nip19.neventEncode({ id: QUOTED })}`,
      [
        ["e", "f".repeat(64), "", "reply"],
        ["p", DAVE],
      ],
    );
    emit({ hits: [{ event: note, author: author(note.pubkey, "alice"), rank: null }], eose: true, timeMs: 300 });
    const card = await screen.findByTestId("note-card");
    await vi.waitFor(() => expect(card).toHaveTextContent("@carol"));
    expect(card).not.toHaveTextContent("nprofile1");
    expect(screen.getByTestId("note-reply-context")).toHaveTextContent("dave");
    const quote = await screen.findByTestId("embedded-note");
    expect(quote).toHaveTextContent("the quoted words");
    expect(quote).toHaveTextContent("quoter");
    expect(card).not.toHaveTextContent("quoted note");
  });

  it("tells the page which tab is showing, on arrival and on a tab change", () => {
    setUrlTab("notes");
    const onTabChange = vi.fn();
    render(<SearchResults query="bitcoin" pov="nosfabrica" onTabChange={onTabChange} />);
    expect(onTabChange).toHaveBeenCalledWith("notes");
    fireEvent.click(screen.getByTestId("search-tab-media"));
    expect(onTabChange).toHaveBeenLastCalledWith("media");
  });
});

// Recent-first buried the page named "List of comedians" at position 26
// under this month's news; best match puts it first (relay probe, 2026-09-07).
// Articles are evergreen: with words typed, relevance leads. A wordless
// browse still asks newest — the relay cannot rank the whole index.
describe("the Articles tab orders worded searches by best match", () => {
  it("words on Articles go to the relay without a sort; a browse still asks newest first", async () => {
    setUrlTab("articles");
    render(<SearchResults query="list of comedians" pov="nosfabrica" />);
    await vi.waitFor(() => expect(mainStreamCalls().length).toBeGreaterThan(0));
    expect(String(mainStreamCalls().at(-1)![0])).toBe("list of comedians");
    cleanup();
    render(<SearchResults query="" pov="nosfabrica" />);
    await vi.waitFor(() => expect(mainStreamCalls().length).toBeGreaterThan(1));
    expect(String(mainStreamCalls().at(-1)![0])).toBe("sort:recent");
  });

  it("Recipes sort like Articles — best match with words, newest on a browse", async () => {
    setUrlTab("recipes");
    render(<SearchResults query="chili" pov="nosfabrica" />);
    await vi.waitFor(() => expect(mainStreamCalls().length).toBeGreaterThan(0));
    expect(String(mainStreamCalls().at(-1)![0])).toBe("chili");
    cleanup();
    render(<SearchResults query="" pov="nosfabrica" />);
    await vi.waitFor(() => expect(mainStreamCalls().length).toBeGreaterThan(1));
    expect(String(mainStreamCalls().at(-1)![0])).toBe("sort:recent");
  });

  it("Notes keep fresh-first, and a typed sort on Articles is honoured verbatim", async () => {
    setUrlTab("notes");
    render(<SearchResults query="list of comedians" pov="nosfabrica" />);
    await vi.waitFor(() => expect(mainStreamCalls().length).toBeGreaterThan(0));
    expect(String(mainStreamCalls().at(-1)![0])).toBe("list of comedians sort:recent");
    cleanup();
    setUrlTab("articles");
    render(<SearchResults query="comedians sort:recent" pov="nosfabrica" />);
    await vi.waitFor(() => expect(mainStreamCalls().length).toBeGreaterThan(1));
    expect(String(mainStreamCalls().at(-1)![0])).toBe("comedians sort:recent");
  });
});

describe("more results", () => {
  // Benjamin (2026-09-09): "search pages are getting capped" — an endless
  // feed feel when there is more. The end of a page offers it; choosing it
  // turns the page and the rows grow in place.
  it("the end of a page offers more, choosing it turns the page, and the rows grow in place", async () => {
    setUrlTab("notes");
    render(<SearchResults query="nostr" pov="nosfabrica" />);
    const hits = (n: number) =>
      Array.from({ length: n }, (_, i) => ({
        event: ev(`n${i}`, 1, "a".repeat(64), `note ${i}`),
        author: author("a".repeat(64), "alice"),
        rank: null,
      }));
    emit({ hits: hits(3), eose: true, exhausted: false });
    await screen.findByText("note 2");
    const more = screen.getByTestId("search-more");
    expect(more).toHaveTextContent(/more/i);
    fireEvent.click(more);
    expect(moreMock).toHaveBeenCalledTimes(1);
    emit({ hits: hits(3), eose: true, loadingMore: true });
    await vi.waitFor(() => expect(screen.getByTestId("search-more")).toBeDisabled());
    emit({ hits: hits(5), eose: true, exhausted: true });
    await screen.findByText("note 4");
    expect(screen.getByText("note 0")).toBeInTheDocument();
    expect(screen.queryByTestId("search-more")).toBeNull();
  });
});

// Benjamin (2026-09-09): "fix the live stream indicators to properly
// distinguish between actual live streams and replays." Off the Live tab —
// a flat list under a typed sort — a stream that ended without a recording
// wore a LIVE pill, because nothing had classified it and the tile assumed.
describe("a stream's pill off the Live tab", () => {
  it("a stream that ended without a recording reads Ended, never LIVE", async () => {
    render(<SearchResults query="tunic sort:recent" pov="nosfabrica" />);
    const over = ev("s-over", 30311, "d".repeat(64), "", [
      ["d", "s-over"],
      ["title", "mar says.. tunic"],
      ["status", "ended"],
    ]);
    emit({ hits: [{ event: over, author: author("d".repeat(64), "letsfo"), rank: null }], eose: true });
    const pill = await screen.findByTestId("live-status-s-over");
    expect(pill).toHaveTextContent(/ended/i);
    expect(pill).not.toHaveTextContent(/live/i);
  });
});

// Opening a result and coming back restarted the search at page one, so a
// reader ten pages deep landed at the top with nothing below (2026-09-09).
// The tab remembers the pages it had and where the reader was, and comes
// back to both before the relay answers.
describe("coming back to a search", () => {
  it("shows the pages it had at once, seeds the stream with them, and returns to where the reader was", async () => {
    setUrlTab("notes");
    const hits = (n: number) =>
      Array.from({ length: n }, (_, i) => ({
        event: ev(`n${i}`, 1, "a".repeat(64), `note ${i}`),
        author: author("a".repeat(64), "alice"),
        rank: null,
      }));
    const first = render(<SearchResults query="nostr" pov="nosfabrica" />);
    emit({ hits: hits(5), eose: true });
    await screen.findByText("note 4");
    Object.defineProperty(window, "scrollY", { value: 2400, configurable: true });
    first.unmount();
    const jump = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    allStreams.length = 0;
    render(<SearchResults query="nostr" pov="nosfabrica" />);
    // Before any snapshot from the new stream: the five rows are already there.
    expect(screen.getByText("note 4")).toBeInTheDocument();
    const again = allStreams.filter((c) => !isPanelProbe(c.query, c.params)).find((c) => c.params.tab === "notes")!;
    expect((again.params as { seed?: unknown[] }).seed).toHaveLength(5);
    await vi.waitFor(() => expect(jump).toHaveBeenCalledWith(expect.objectContaining({ top: 2400 })));
    jump.mockRestore();
    Object.defineProperty(window, "scrollY", { value: 0, configurable: true });
  });

  const row = (id: string) => ({
    event: ev(id, 1, "a".repeat(64), `text ${id}`),
    author: author("a".repeat(64), "alice"),
    rank: null,
  });
  const streamOf = (tab: string) =>
    allStreams
      .filter((c) => !isPanelProbe(c.query, c.params))
      .filter((c) => c.params.tab === tab)
      .at(-1)! as (typeof allStreams)[number] & { params: Record<string, unknown> };

  it("asks only for what is new when the relay had finished under a minute ago, and in full when it hadn't", async () => {
    setUrlTab("notes");
    const first = render(<SearchResults query="whole" pov="nosfabrica" />);
    emit({ hits: [row("w1")], eose: true });
    await screen.findByText("text w1");
    first.unmount();
    const second = render(<SearchResults query="whole" pov="nosfabrica" />);
    expect(streamOf("notes").params.seedIsAnswer).toBe(true);
    second.unmount();

    const cut = render(<SearchResults query="cut" pov="nosfabrica" />);
    emit({ hits: [row("c1")], eose: false });
    await screen.findByText("text c1");
    cut.unmount();
    render(<SearchResults query="cut" pov="nosfabrica" />);
    expect(streamOf("notes").params.seedIsAnswer).toBeUndefined();
    expect(streamOf("notes").params.seed).toHaveLength(1);
  });

  it("opens a tab from Top on what Top's section showed, as a guess the tab's own answer settles", async () => {
    render(<SearchResults query="fromtop" pov="nosfabrica" />);
    act(() => streamOf("notes").cb({ hits: [row("t1")], eose: true, timeMs: 1, error: null }));
    await screen.findByText("text t1");
    fireEvent.click(screen.getByTestId("search-tab-notes"));
    expect(await screen.findByText("text t1")).toBeInTheDocument();
    expect(streamOf("notes").params).toMatchObject({ provisionalSeed: true });
    expect(streamOf("notes").params.seed).toHaveLength(1);
  });

  const answer = (tab: string, hits: SearchHit[], eose = true) =>
    act(() => streamOf(tab).cb({ hits, eose, timeMs: 1, error: null }));
  const TOP = ["people", "notes", "articles", "events", "live", "media", "music", "shop"];

  it("keeps Top's rows while a search started ahead has fewer, and takes it at its end", async () => {
    render(<SearchResults query="hovered" pov="nosfabrica" />);
    answer("notes", [row("k1"), row("k2")]);
    await screen.findByText("text k1");
    let say!: (s: never) => void;
    ahead.take = (cb) => (say = cb);
    try {
      fireEvent.click(screen.getByTestId("search-tab-notes"));
      const came = (hits: SearchHit[], eose: boolean) =>
        act(() => say({ hits, eose, timeMs: 1, error: null } as never));
      came([row("k3")], false);
      expect(screen.getByText("text k1")).toBeInTheDocument();
      expect(screen.queryByText("text k3")).toBeNull();
      came([row("k3")], true);
      expect(await screen.findByText("text k3")).toBeInTheDocument();
      expect(screen.queryByText("text k1")).toBeNull();
    } finally {
      ahead.take = null;
    }
  });

  it("does not remember Top's rows as a tab's own results when the tab never answered", async () => {
    render(<SearchResults query="leftearly" pov="nosfabrica" />);
    answer("notes", [row("g1")]);
    fireEvent.click(await screen.findByTestId("search-tab-notes"));
    expect(streamOf("notes").params.provisionalSeed).toBe(true);
    cleanup();
    render(<SearchResults query="leftearly" pov="nosfabrica" />);
    expect(streamOf("notes").params.seed ?? []).toHaveLength(streamOf("notes").params.provisionalSeed ? 1 : 0);
  });

  it("does not restart Top's sections when a minute passes on the page", async () => {
    const now = vi.spyOn(Date, "now");
    try {
      const start = 1_800_000_000_000;
      now.mockReturnValue(start);
      const first = render(<SearchResults query="minute" pov="nosfabrica" />);
      for (const tab of TOP) answer(tab, tab === "notes" ? [row("m1")] : []);
      first.unmount();
      now.mockReturnValue(start + 30_000);
      const back = render(<SearchResults query="minute" pov="nosfabrica" />);
      expect(streamOf("notes").params.since).toBeDefined();
      const asked = allStreams.length;
      now.mockReturnValue(start + 61_000);
      back.rerender(<SearchResults query="minute" pov="nosfabrica" onQueryRewrite={() => {}} />);
      expect(allStreams.slice(asked).filter((c) => c.params.tab === "notes")).toHaveLength(0);
    } finally {
      now.mockRestore();
    }
  });

  it("does not take one perspective's finished answer for another's", async () => {
    const me = "c".repeat(64);
    const page = render(<SearchResults query="twoviews" pov="nosfabrica" />);
    for (const tab of TOP) answer(tab, tab === "notes" ? [row("v1")] : []);
    page.rerender(<SearchResults query="twoviews" pov="mywot" userPubkey={me} />);
    answer("notes", [row("v2")], false);
    page.unmount();
    render(<SearchResults query="twoviews" pov="mywot" userPubkey={me} />);
    expect(streamOf("notes").params.seed).toHaveLength(1);
    expect(streamOf("notes").params.since).toBeUndefined();
  });

  it("names each search's own person as the words and the perspective change", async () => {
    const me = "c".repeat(64);
    const found = (name: string, key: string) =>
      answer("people", [
        { event: person(`${name}-ev`, key.repeat(64), name), author: author(key.repeat(64), name), rank: null },
      ]);
    const shows = async (name: string) =>
      vi.waitFor(() => expect(screen.getByTestId("search-knowledge-panel")).toHaveTextContent(name));
    const page = render(<SearchResults query="jack" pov="nosfabrica" />);
    found("jack", "1");
    await shows("jack");
    const steps = [
      ["vitor pamplona", "2", "nosfabrica"],
      ["fiatjaf", "3", "nosfabrica"],
      ["fiatjaf", "3", "mywot"],
      ["fiatjaf", "3", "nosfabrica"],
    ] as const;
    for (const [name, key, pov] of steps) {
      page.rerender(<SearchResults query={name} pov={pov} userPubkey={pov === "mywot" ? me : undefined} />);
      found(name, key);
      await shows(name);
    }
    // Other words, and straight back before they were answered.
    page.rerender(<SearchResults query="jack" pov="nosfabrica" />);
    page.rerender(<SearchResults query="fiatjaf" pov="nosfabrica" />);
    found("fiatjaf", "3");
    await shows("fiatjaf");
  });

  it("starts a tab's search when it is pressed, and opens the tab on it without asking again", async () => {
    render(<SearchResults query="pressed" pov="nosfabrica" />);
    const button = screen.getByTestId("search-tab-notes");
    fireEvent.pointerDown(button);
    const started = streamOf("notes");
    expect(started.params.beside).toBe(true);
    const asked = allStreams.length;
    fireEvent.click(button);
    expect(allStreams.slice(asked).filter((c) => c.params.tab === "notes")).toHaveLength(0);
    act(() => started.cb({ hits: [row("p1")], eose: true, timeMs: 1, error: null }));
    expect(await screen.findByText("text p1")).toBeInTheDocument();
  });
});

// The search relay is down: the results area says so — the box, the tabs
// and Filters stay usable — on every tab, the composed Everything page
// included; and when the relay is back the search restarts by itself.
describe("when the search relay is down", () => {
  beforeEach(() => {
    serverStatusMock.mockReturnValue({ api: "ok", search: "ok", recovery: 0, checking: false, nextProbeAt: null });
  });

  it("the results area is the sorry state on a tab and on Everything, and Try again asks the store", async () => {
    serverStatusMock.mockReturnValue({ api: "ok", search: "down", recovery: 0, checking: false, nextProbeAt: null });
    setUrlTab("notes");
    const first = render(<SearchResults query="nostr" pov="nosfabrica" />);
    expect(screen.getByTestId("sorry-search")).toBeInTheDocument();
    expect(screen.queryByTestId("container-search-loading")).toBeNull();
    expect(screen.getByTestId("search-toolbar")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("sorry-retry"));
    expect(retryNowMock).toHaveBeenCalledWith("search");
    first.unmount();
    setUrlTab("");
    render(<SearchResults query="nostr" pov="nosfabrica" />);
    expect(screen.getByTestId("sorry-search")).toBeInTheDocument();
  });

  it("a search the server couldn't run is the sorry state too, not the server's own words; what had already come stays", async () => {
    setUrlTab("notes");
    render(<SearchResults query="nostr" pov="nosfabrica" />);
    const stream = allStreams.find((c) => !isPanelProbe(c.query, c.params))!;
    const down = { eose: false, timeMs: null, error: "Search is running behind.", down: true };
    act(() => stream.cb({ hits: [], ...down }));
    expect(screen.getByTestId("sorry-search")).toBeInTheDocument();
    expect(screen.queryByTestId("search-error")).toBeNull();
    fireEvent.click(screen.getByTestId("sorry-retry"));
    expect(retryNowMock).toHaveBeenCalledWith("search");

    retryNowMock.mockClear();
    const note = ev("kept", 1, "a".repeat(64), "still worth reading", []);
    act(() => stream.cb({ hits: [{ event: note, author: null, rank: null }], ...down }));
    expect(await screen.findByText("still worth reading")).toBeInTheDocument();
    expect(screen.queryByTestId("sorry-search")).toBeNull();
    expect(screen.getByTestId("search-behind")).toHaveTextContent(
      "Search is running behind, so this may not be all of it.",
    );
    fireEvent.click(within(screen.getByTestId("search-behind")).getByRole("button", { name: "Try again" }));
    expect(retryNowMock).toHaveBeenCalledWith("search");
  });

  it("a recovery restarts the search", async () => {
    setUrlTab("notes");
    const { rerender } = render(<SearchResults query="nostr" pov="nosfabrica" />);
    const before = allStreams.filter((c) => !isPanelProbe(c.query, c.params)).length;
    serverStatusMock.mockReturnValue({ api: "ok", search: "ok", recovery: 1, checking: false, nextProbeAt: null });
    // SearchResults is memoised, and this mock has no subscription to re-render it the way
    // lib/serverStatus does: a new prop stands in for that.
    rerender(<SearchResults query="nostr" pov="nosfabrica" onTabChange={() => {}} />);
    expect(allStreams.filter((c) => !isPanelProbe(c.query, c.params)).length).toBe(before + 1);
  });
});

describe("the Music tab's V4V lists from Podcast Index", () => {
  // The team (2026-09-24): the V4V Songs and V4V Musicians D-lists feed the
  // music category. Their items live on the tag hub, not the search relay.
  const AUTHOR = "77599c5c4a7ba08456679d812a414037f4b01c975fb4f577187df11d189f80d3";
  const SONGS = `39998:${AUTHOR}:b504f5a8-949f-4d31-ad14-8afcebde2b34`;
  const MUSICIANS = `39998:${AUTHOR}:c7e2e5f1-2258-4d9d-92ed-d29b9837a82a`;
  const songItem = ev("s1", 9999, AUTHOR, "", [
    ["z", SONGS],
    ["t", "https://podcastindex.org/podcast/4148683#4"],
    ["title", "Step Into the Light"],
    ["artist", "Torcon 7"],
    ["url", "https://mp3s.podcastindex.org/Step_Into_The_Light.mp3"],
    ["duration", "316"],
    ["artwork", "https://feeds.podcastindex.org/torcon7cover.jpg"],
  ]);
  const musicianItem = ev("m1", 9999, AUTHOR, "", [
    ["z", MUSICIANS],
    ["t", "a94f5cc9"],
    ["name", "Torcon 7"],
    ["feedId", "4148683"],
    ["feedGuid", "a94f5cc9"],
    ["artwork", "https://feeds.podcastindex.org/torcon7cover.jpg"],
  ]);

  beforeEach(async () => {
    dlistFetchMock.mockReset();
    dlistFetchMock.mockResolvedValue([]);
    (await import("@/services/dlists")).__resetPodcastIndexCache();
  });

  it("browsing the Music tab shows the lists even when the relay has no native tracks", async () => {
    setUrlTab("music");
    dlistFetchMock.mockResolvedValue([songItem, musicianItem]);
    render(<SearchResults query="" pov="nosfabrica" />);
    emit({ hits: [], eose: true, timeMs: 150 });
    const songs = await screen.findByTestId("music-podcastindex-songs");
    expect(songs).toHaveTextContent("Step Into the Light");
    expect(screen.getByTestId("music-podcastindex-musicians")).toHaveTextContent("Torcon 7");
    expect(screen.queryByTestId("container-no-results")).toBeNull();
    expect(dlistFetchMock).toHaveBeenCalledWith(
      expect.objectContaining({ kinds: [9999], "#z": [SONGS, MUSICIANS] }),
      expect.anything(),
    );
  });

  it("a search scoped to one person never asks the hub — the lists are not per person", async () => {
    setUrlTab("music");
    render(<SearchResults query={`from:${nip19.npubEncode("b".repeat(64))}`} pov="nosfabrica" />);
    emit({ hits: [], eose: true, timeMs: 150 });
    await new Promise((r) => setTimeout(r, 30));
    expect(dlistFetchMock).not.toHaveBeenCalled();
  });

  it("with words, the lists narrow to what answers them", async () => {
    setUrlTab("music");
    dlistFetchMock.mockResolvedValue([songItem, musicianItem]);
    const { rerender } = render(<SearchResults query="jazz" pov="nosfabrica" />);
    emit({ hits: [], eose: true, timeMs: 150 });
    await waitFor(() => expect(dlistFetchMock).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 30));
    expect(screen.queryByTestId(/^podcastindex-song-/)).toBeNull();
    rerender(<SearchResults query="torcon" pov="nosfabrica" />);
    emit({ hits: [], eose: true, timeMs: 150 });
    await screen.findByTestId(/^podcastindex-song-/);
    expect(within(screen.getByTestId("music-artists")).getByTestId(/^music-artist-podcastindex-/)).toBeInTheDocument();
  });
});

describe("a People search whose words match a tag", () => {
  const TAG_AUTHOR = "9".repeat(64);
  const human = {
    key: `39999:${TAG_AUTHOR}:verified-human`,
    authorPubkey: TAG_AUTHOR,
    slug: "verified-human",
    name: "Verified Human",
    people: 5,
    vouches: 2,
    sharesName: 0,
    unverified: false,
  };
  const pk = (c: string) => c.repeat(64);
  const carrier = (c: string, name: string) => ({ ...author(pk(c), name), applications: 1, addedAt: 0 });
  const carriersOf = (people: ReturnType<typeof carrier>[]) => ({
    byPubkey: new Map(people.map((p) => [p.pubkey, [human]])),
    people,
    settled: true,
  });
  const nameOf = (i: number) => screen.getByTestId(`text-result-name-${i}`).textContent;

  beforeEach(() => {
    setUrlTab("people");
    window.history.replaceState({}, "", "/?q=verified%20human&t=people");
    tagMatchesMock.mockReturnValue([human]);
  });

  it("leads with the tag's people, best first, each wearing the tag; the relay's name match follows without one", async () => {
    carriersMock.mockReturnValue(carriersOf([carrier("b", "Bill"), carrier("a", "Avi")]));
    scoreOfMock.mockImplementation((p) => (p === pk("a") ? 0.9 : p === pk("b") ? 0.5 : 0.7));
    render(<SearchResults query="verified human" pov="nosfabrica" />);
    emit({
      hits: [{ event: person("p1", pk("c"), "Human Verifier"), author: author(pk("c"), "Human Verifier"), rank: null }],
      eose: true,
      timeMs: 100,
    });
    await screen.findByTestId("result-profile-2");
    expect([0, 1, 2].map(nameOf)).toEqual(["Avi", "Bill", "Human Verifier"]);
    const chip = within(screen.getByTestId("result-profile-0")).getByTestId("person-tag-chip-verified-human");
    expect(chip).toHaveTextContent("Verified Human");
    expect(
      within(screen.getByTestId("result-profile-1")).getByTestId("person-tag-chip-verified-human"),
    ).toBeInTheDocument();
    expect(within(screen.getByTestId("result-profile-2")).queryByTestId("person-tag-chip-verified-human")).toBeNull();
  });

  it("a prefix of the tag's name marks its people but leaves the relay's order alone", async () => {
    const aos = {
      ...human,
      key: `39999:${TAG_AUTHOR}:aos-2026`,
      slug: "aos-2026",
      name: "AOS 2026 Participant",
      people: 99,
    };
    tagMatchesMock.mockReturnValue([aos]);
    carriersMock.mockReturnValue({
      byPubkey: new Map([[pk("a"), [aos]]]),
      people: [carrier("a", "Alice")],
      settled: true,
    });
    window.history.replaceState({}, "", "/?q=aos&t=people");
    render(<SearchResults query="aos" pov="nosfabrica" />);
    emit({
      hits: [
        { event: person("p1", pk("c"), "Aos Lopez"), author: author(pk("c"), "Aos Lopez"), rank: null },
        { event: person("p2", pk("a"), "Alice"), author: author(pk("a"), "Alice"), rank: null },
      ],
      eose: true,
      timeMs: 100,
    });
    await screen.findByTestId("result-profile-1");
    expect([0, 1].map(nameOf)).toEqual(["Aos Lopez", "Alice"]);
    expect(within(screen.getByTestId("result-profile-1")).getByTestId("person-tag-chip-aos-2026")).toBeInTheDocument();
  });

  it("shows a person the relay also found once, in the tag's place, with the relay's fuller profile", async () => {
    carriersMock.mockReturnValue(carriersOf([carrier("a", "Avi")]));
    verifyNip05Mock.mockImplementation(async (nip05) => (nip05 === "avi@nip21.media" ? "verified" : "unknown"));
    render(<SearchResults query="verified human" pov="nosfabrica" />);
    emit({
      hits: [
        { event: person("p1", pk("c"), "Human Verifier"), author: author(pk("c"), "Human Verifier"), rank: null },
        {
          event: person("p2", pk("a"), "Avi"),
          author: { ...author(pk("a"), "Avi"), nip05: "avi@nip21.media" },
          rank: null,
        },
      ],
      eose: true,
      timeMs: 100,
    });
    await screen.findByTestId("result-profile-1");
    expect([0, 1].map(nameOf)).toEqual(["Avi", "Human Verifier"]);
    expect(screen.queryByTestId("result-profile-2")).toBeNull();
    expect(within(screen.getByTestId("result-profile-0")).getByTestId("text-nip05-0")).toHaveTextContent(
      "avi@nip21.media",
    );
  });

  it("is not Nothing found when the relay found nobody but the tag has people", async () => {
    carriersMock.mockReturnValue(carriersOf([carrier("a", "Avi")]));
    render(<SearchResults query="verified human" pov="nosfabrica" />);
    emit({ hits: [], eose: true, timeMs: 100 });
    await screen.findByTestId("result-profile-0");
    expect(screen.queryByText(/Nothing found/i)).toBeNull();
  });

  it("holds the skeleton until the tag hub answers, then paints the tag's people and the relay's together", async () => {
    carriersMock.mockReturnValue({ byPubkey: new Map(), people: [], settled: false });
    const { rerender } = render(<SearchResults query="verified human" pov="nosfabrica" />);
    emit({
      hits: [{ event: person("p1", pk("c"), "Human Verifier"), author: author(pk("c"), "Human Verifier"), rank: null }],
      eose: true,
      timeMs: 100,
    });
    await act(async () => {});
    expect(screen.queryByTestId("result-profile-0")).toBeNull();
    expect(screen.queryByText(/Nothing found/i)).toBeNull();
    carriersMock.mockReturnValue(carriersOf([carrier("a", "Avi")]));
    // Memoised: the mocked hook cannot re-render it the way the real one does, so a new prop does.
    rerender(<SearchResults query="verified human" pov="nosfabrica" onTabChange={() => {}} />);
    await screen.findByTestId("result-profile-1");
    expect([0, 1].map(nameOf)).toEqual(["Avi", "Human Verifier"]);
  });

  it("keeps the order it painted when a score lands late", async () => {
    carriersMock.mockReturnValue(carriersOf([carrier("b", "Bill"), carrier("a", "Avi")]));
    scoreOfMock.mockImplementation((p) => (p === pk("a") ? 0.9 : p === pk("b") ? 0.5 : 0.7));
    const { rerender } = render(<SearchResults query="verified human" pov="nosfabrica" />);
    emit({ hits: [], eose: true, timeMs: 100 });
    await screen.findByTestId("result-profile-1");
    expect([0, 1].map(nameOf)).toEqual(["Avi", "Bill"]);
    // Bill's score arrives higher a moment later — the block does not jump.
    scoreOfMock.mockImplementation((p) => (p === pk("a") ? 0.9 : p === pk("b") ? 0.95 : 0.7));
    // Memoised: the mocked scores cannot re-render it the way the real hook does, so a new prop does.
    rerender(<SearchResults query="verified human" pov="nosfabrica" onTabChange={() => {}} />);
    await act(async () => {});
    expect([0, 1].map(nameOf)).toEqual(["Avi", "Bill"]);
  });

  it("a chip tap opens the tag page, not the person", async () => {
    const onOpenProfile = vi.fn();
    carriersMock.mockReturnValue(carriersOf([carrier("a", "Avi")]));
    render(<SearchResults query="verified human" pov="nosfabrica" onOpenProfile={onOpenProfile} />);
    emit({ hits: [], eose: true, timeMs: 100 });
    const chip = await screen.findByTestId("person-tag-chip-verified-human");
    fireEvent.click(chip);
    expect(onOpenProfile).not.toHaveBeenCalled();
    expect(window.location.pathname).toBe(`/tags/${nip19.npubEncode(TAG_AUTHOR)}/verified-human`);
  });
});

// Tags used to come from walking the hub's whole catalogue — about 25 seconds,
// and never on a page opened from a link. The search relay answers in one ask.
describe("where a People search reads its tags", () => {
  it("asks the search relay for the tags and their people", async () => {
    searchTagsAsked.mockClear();
    setUrlTab("people");
    render(<SearchResults query="aos" pov="nosfabrica" />);
    emit({ hits: [], eose: true, timeMs: 100 });
    await act(async () => {});
    expect(searchTagsAsked).toHaveBeenCalledWith("aos", expect.objectContaining({ pov: "nosfabrica", members: true }));
  });
});

describe("the tag pill on a People card", () => {
  // The team, 2026-10-01: a card wears the tag the words matched, never the
  // person's other tags — so a plain name search shows none.
  it("a name search that matches no tag shows no pill", async () => {
    setUrlTab("people");
    const nathan = "a".repeat(64);
    render(<SearchResults query="nathan" pov="nosfabrica" />);
    emit({
      hits: [{ event: person("p1", nathan, "Nathan Day"), author: author(nathan, "Nathan Day"), rank: null }],
      eose: true,
      timeMs: 100,
    });
    const card = await screen.findByTestId("result-profile-0");
    expect(within(card).queryAllByTestId(/^person-tag-chip-/)).toHaveLength(0);
  });
});

// The kinds with no card of their own (lib/thing), each where a searcher
// looks for it — shapes as staging holds them, 2026-09-29.
describe("SearchResults — the kinds lib/thing reads", () => {
  const who = "7".repeat(64);
  const hitOf = (event: NostrEvent) => ({ event, author: author(event.pubkey, "Someone"), rank: null });

  it("Communities shows one card per channel (the newest of its 40 and 41s), groups and communities, and drops the unnamed", async () => {
    setUrlTab("communities");
    render(<SearchResults query="chess" pov="nosfabrica" />);
    expect([...allStreams].reverse()[0].params.tab).toBe("communities");
    const channel = ev("ch40", 40, who, '{"name":"Chess chat","about":"Old about"}');
    const update = {
      ...ev("ch41", 41, who, '{"name":"Chess chat","about":"The global chat of Chess."}', [["e", "ch40"]]),
      created_at: 1_700_000_500,
    };
    const group = ev("g1", 39000, who, "", [["d", "x"], ["name", "nutshell"], ["public"], ["closed"]]);
    const community = ev("c1", 34550, who, "", [
      ["d", "k"],
      ["name", "Kiteh Kawasaki"],
      ["description", "Hi fans"],
    ]);
    const unnamed = ev("ch-junk", 40, who, '{"about":"no name"}');
    emit({ hits: [channel, update, group, community, unnamed].map(hitOf), eose: true, timeMs: 100 });

    const card = await screen.findByTestId("thing-card-ch41");
    expect(card).toHaveTextContent("Chess chat");
    expect(card).toHaveTextContent("The global chat of Chess.");
    expect(screen.queryByTestId("thing-card-ch40")).toBeNull();
    expect(screen.getByTestId("thing-card-g1")).toHaveTextContent("Closed");
    expect(screen.getByTestId("thing-card-c1")).toHaveTextContent("Hi fans");
    expect(screen.queryByTestId("thing-card-ch-junk")).toBeNull();
  });

  it("Reviews shows a relay review's stars and a mint review's door to the mint", async () => {
    setUrlTab("reviews");
    render(<SearchResults query="reliable" pov="nosfabrica" />);
    const relay = ev("r1", 31987, who, "maybe a bit slow", [
      ["d", "wss://relay.nostrcheck.me/"],
      ["rating", "0.8"],
    ]);
    const mint = ev("m1", 38000, who, "Stable and reliable", [
      ["d", "https://mint.lnpay.cz"],
      ["u", "https://mint.lnpay.cz"],
      ["rating", "5"],
    ]);
    // Kind 38000 also carries BAO's prediction markets: a market is no review.
    const market = ev("k1", 38000, who, "Will it be reliable?", [
      ["market", "m1"],
      ["title", "Will the mint stay reliable?"],
      ["outcome", "YES"],
      ["outcome", "NO"],
    ]);
    emit({ hits: [relay, mint, market].map(hitOf), eose: true, timeMs: 100 });

    expect(await screen.findByTestId("thing-stars-r1")).toHaveAttribute("aria-label", "4 out of 5 stars");
    expect(screen.queryByTestId("thing-card-k1")).toBeNull();
    expect(screen.getByTestId("thing-title-r1")).toHaveTextContent("relay.nostrcheck.me");
    expect(screen.getByTestId("thing-link-m1")).toHaveAttribute("href", "https://mint.lnpay.cz");
    expect(screen.getByTestId("thing-card-m1")).toHaveTextContent("Reviewed by");
  });

  it("the Shop sells a NIP-15 product as a priced card and shows a named stall, never the typing game that shares its kind", async () => {
    setUrlTab("shop");
    render(<SearchResults query="art" pov="nosfabrica" />);
    const product = ev(
      "p1",
      30018,
      who,
      JSON.stringify({
        name: "Riding Peas",
        description: "Livingroom art",
        images: ["https://img/peas.jpg"],
        currency: "sat",
        price: 21000,
      }),
      [["d", "p1"]],
    );
    const stall = ev(
      "s1",
      30017,
      who,
      JSON.stringify({ name: "BKBoom Paper Art", description: "handcrafted", currency: "sat" }),
      [["d", "s1"]],
    );
    const game = ev("s2", 30017, who, '{"wpm":63,"accuracy":99}', [
      ["d", "s2"],
      ["t", "typing-test"],
    ]);
    emit({ hits: [product, stall, game].map(hitOf), eose: true, timeMs: 100 });

    expect(await screen.findByTestId("listing-card-p1")).toHaveTextContent("Riding Peas");
    expect(screen.getByTestId("thing-card-s1")).toHaveTextContent("BKBoom Paper Art");
    expect(screen.queryByTestId("thing-card-s2")).toBeNull();
    expect(screen.queryByTestId("listing-card-s2")).toBeNull();
  });

  it("Events keeps calendars below the dated events, under their own heading", async () => {
    setUrlTab("events");
    render(<SearchResults query="meetup" pov="nosfabrica" />);
    const soon = Math.floor(Date.now() / 1000) + 86_400 * 2;
    const meetup = ev("e1", 31923, who, "", [
      ["d", "e1"],
      ["title", "Bitcoin meetup"],
      ["start", String(soon)],
    ]);
    const calendar = ev("cal1", 31924, who, "", [
      ["d", "meetup-370"],
      ["title", "Jednadvacet"],
      ["a", "31923:x:1"],
    ]);
    emit({ hits: [calendar, meetup].map(hitOf), eose: true, timeMs: 100 });

    const cal = await screen.findByTestId("thing-card-cal1");
    expect(cal).toHaveTextContent("Jednadvacet");
    expect(screen.getByTestId("event-day-calendars")).toHaveTextContent("Calendars");
    const results = screen.getByTestId("container-search-results");
    expect(results.textContent!.indexOf("Bitcoin meetup")).toBeLessThan(results.textContent!.indexOf("Jednadvacet"));
  });

  it("Communities with nothing lib/thing can name says Nothing found, not a blank grid", async () => {
    setUrlTab("communities");
    render(<SearchResults query="chess" pov="nosfabrica" />);
    const unnamed = ev("ch-junk", 40, who, '{"about":"no name"}');
    emit({ hits: [hitOf(unnamed)], eose: true, timeMs: 100 });
    expect(await screen.findByTestId("container-no-results")).toBeInTheDocument();
  });

  it("a calendar never folds into its events' cluster", async () => {
    setUrlTab("events");
    render(<SearchResults query="jednadvacet" pov="nosfabrica" />);
    const past = Math.floor(Date.now() / 1000) - 86_400 * 3;
    const meetup = ev("e1", 31923, who, "", [
      ["d", "e1"],
      ["title", "Jednadvacet Brno"],
      ["start", String(past)],
    ]);
    const calendar = {
      ...ev("cal1", 31924, who, "", [
        ["d", "brno"],
        ["title", "Jednadvacet Brno"],
        ["a", "31923:x:e1"],
      ]),
      created_at: Math.floor(Date.now() / 1000),
    };
    emit({ hits: [calendar, meetup].map(hitOf), eose: true, timeMs: 100 });

    // Nothing upcoming: the tab shows the past, and the calendar still sits below it on its own.
    const cal = await screen.findByTestId("thing-card-cal1");
    expect(screen.queryByTestId("cluster-expand-cal1")).toBeNull();
    expect(screen.queryByTestId("cluster-expand-e1")).toBeNull();
    const results = screen.getByTestId("container-search-results");
    expect(results.textContent!.indexOf("Calendars")).toBeGreaterThan(0);
    expect(cal).toHaveTextContent("Jednadvacet Brno");
  });

  it("Fundraisers shows a zap goal's progress, and 0 only once a complete answer found no receipt", async () => {
    setUrlTab("fundraisers");
    const funded = ev("g1", 9041, who, "Fiatjaf Protection Fees", [["amount", "10000000"]]);
    const quiet = ev("g2", 9041, who, "combine upkeep", [["amount", "60000000"]]);
    goalProgressMock.mockResolvedValueOnce({ byGoal: new Map([["g1", { sats: 1056, zappers: [] }]]), complete: true });
    render(<SearchResults query="fees" pov="nosfabrica" />);
    emit({ hits: [funded, quiet].map(hitOf), eose: true, timeMs: 100 });
    expect(await screen.findByText(/1,056 sats/)).toBeInTheDocument();
    expect(screen.getByTestId("thing-goal-g2")).toHaveTextContent("0 sats of 60k");
    expect(goalProgressMock).toHaveBeenCalledWith(["g1", "g2"]);
  });

  it("an incomplete answer leaves a goal's progress unknown, not zero", async () => {
    setUrlTab("fundraisers");
    goalProgressMock.mockResolvedValueOnce({ byGoal: new Map(), complete: false });
    render(<SearchResults query="upkeep" pov="nosfabrica" />);
    emit({ hits: [hitOf(ev("g3", 9041, who, "combine upkeep", [["amount", "60000000"]]))], eose: true, timeMs: 100 });
    await waitFor(() => expect(goalProgressMock).toHaveBeenCalled());
    await Promise.resolve();
    expect(screen.getByTestId("thing-goal-g3")).toHaveTextContent("Goal 60,000 sats");
    expect(screen.queryByRole("progressbar")).toBeNull();
  });

  it("Lists keeps a badge and an emoji pack, which hold no p/e/a/r items", async () => {
    setUrlTab("lists");
    render(<SearchResults query="cool" pov="nosfabrica" />);
    const badge = ev("b1", 30009, who, "", [
      ["d", "ice"],
      ["name", "Ice Cool Builder"],
      ["description", "Only the coolest"],
    ]);
    const pack = ev("ep1", 30030, who, "", [
      ["d", "p"],
      ["title", "Legends"],
      ["emoji", "a", "https://x.test/a.png"],
    ]);
    emit({ hits: [badge, pack].map(hitOf), eose: true, timeMs: 100 });

    expect(await screen.findByTestId("thing-card-b1")).toHaveTextContent("Ice Cool Builder");
    expect(screen.getByTestId("thing-previews-ep1")).toBeInTheDocument();
  });

  it("Music plays a kind-36787 track", async () => {
    setUrlTab("music");
    render(<SearchResults query="acapella" pov="nosfabrica" />);
    const track = ev("t36787", 36787, who, "", [
      ["d", "6704f12b"],
      ["title", "Acapella Random Song"],
      ["artist", "Beatbox Serenade"],
      ["url", "https://blossom.ditto.pub/ef316b48.mp3"],
    ]);
    emit({ hits: [hitOf(track)], eose: true, timeMs: 100 });

    expect(await screen.findByTestId("track-card-t36787")).toHaveTextContent("Acapella Random Song");
  });
});

// A person whose own profile never carries the words typed, searched by the name copies of
// their profile use: the copies kept the person's handle, and the handle's server names them.
describe("a People search answered only by profiles using someone else's handle", () => {
  const REAL = "f".repeat(64);
  const copy = (c: string) => ({
    event: person(`copy-${c}`, c.repeat(64), "Jo Rivers"),
    author: { ...author(c.repeat(64), "Jo Rivers"), displayName: "Jo Rivers", nip05: "rivers@music.example" },
    rank: null,
  });

  beforeEach(() => {
    setUrlTab("people");
    window.history.replaceState({}, "", "/?q=jo%20rivers&t=people");
    handleOwnerMock.mockImplementation(async (nip05, pk) =>
      nip05 === "rivers@music.example" && pk !== REAL ? REAL : null,
    );
    pillProfilesMock.mockImplementation(
      async (pks) => new Map(pks.filter((pk) => pk === REAL).map((pk) => [pk, author(pk, "rivers")])),
    );
    scoreOfMock.mockImplementation((pk) => (pk === REAL ? 0.6 : 0.01));
  });
  afterEach(() => {
    handleOwnerMock.mockImplementation(async () => null);
    pillProfilesMock.mockImplementation(async () => new Map());
    scoreOfMock.mockImplementation(() => 0.85);
  });

  it("leads with the account the handle belongs to, saying why, while the copies stay hidden", async () => {
    render(<SearchResults query="jo rivers" pov="nosfabrica" />);
    emit({ hits: [copy("1"), copy("2")], eose: true, timeMs: 100 });
    const first = await screen.findByTestId("result-profile-0");
    expect(within(first).getByTestId("text-result-name-0")).toHaveTextContent("rivers");
    expect(within(first).getByTestId("person-handle-pointers")).toHaveTextContent(
      "Profiles named “Jo Rivers” use this account's handle",
    );
    expect(screen.queryByTestId("result-profile-1")).toBeNull();
  });
});

// A handle is shown only once its own server confirms it; while it's asked, or when the server
// can't be reached or doesn't list the name, the card says nothing about one.
describe("a person's handle on their search card", () => {
  const card = (nip05: string) => ({
    event: person("p1", "a".repeat(64), "Ada"),
    author: { ...author("a".repeat(64), "Ada"), nip05 },
    rank: null,
  });

  beforeEach(() => {
    setUrlTab("people");
    window.history.replaceState({}, "", "/?q=ada&t=people");
  });
  afterEach(() => verifyNip05Mock.mockImplementation(async () => "unknown"));

  it("shows a confirmed handle, with its check", async () => {
    verifyNip05Mock.mockImplementation(async () => "verified");
    render(<SearchResults query="ada" pov="nosfabrica" />);
    emit({ hits: [card("ada@example.com")], eose: true, timeMs: 100 });
    const handle = await screen.findByTestId("text-nip05-0");
    expect(handle).toHaveTextContent("ada@example.com");
    expect(handle).toHaveAttribute("data-nip05-status", "verified");
  });

  it("shows no handle that its server hasn't confirmed", async () => {
    render(<SearchResults query="ada" pov="nosfabrica" />);
    emit({ hits: [card("ada@down.example")], eose: true, timeMs: 100 });
    await screen.findByTestId("result-profile-0");
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.queryByTestId("text-nip05-0")).toBeNull();
  });
});

// The kinds with a look of their own (Books, Places, GitHub accounts) are handed down from the
// app's root; each has a page of its own, listed under More with its neighbours.
describe("a kind's own page", () => {
  const kinds: ListKindSearch[] = [
    {
      key: "books",
      label: "Books",
      group: "Read & listen",
      community: "39998:b:books",
      Preview: () => null,
      Warm: () => null,
      Suggestion: () => null,
      Page: ({ query }: { query: string }) => <div data-testid="kind-page-books">{query}</div>,
    },
    {
      key: "places",
      label: "Places",
      group: "Out & about",
      community: "39998:p:places",
      Preview: () => null,
      Warm: () => null,
      Suggestion: () => null,
      Page: ({ query }: { query: string }) => <div data-testid="kind-page-places">{query}</div>,
    },
  ];
  const withKinds = (query: string) =>
    render(
      <ListKindsContext.Provider value={kinds}>
        <SearchResults query={query} pov="nosfabrica" />
      </ListKindsContext.Provider>,
    );

  it("is listed under More with its neighbours, and opens with the reader's words", () => {
    setUrlTab(null);
    withKinds("dune");
    fireEvent.click(screen.getByTestId("search-tab-more"));
    expect(
      within(screen.getByRole("group", { name: "Read & listen" })).getByTestId("search-tab-books"),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole("group", { name: "Out & about" })).getByTestId("search-tab-places"),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("search-tab-books"));
    expect(screen.getByTestId("kind-page-books")).toHaveTextContent("dune");
    expect(new URLSearchParams(window.location.search).get("t")).toBe("books");
    expect(screen.getByTestId("search-tab-more")).toHaveTextContent("Books");
  });

  it("opens from its link", () => {
    setUrlTab("places");
    withKinds("coffee");
    expect(screen.getByTestId("kind-page-places")).toHaveTextContent("coffee");
  });

  it("takes the page for itself: no side panel asks the relay about the words", () => {
    setUrlTab("places");
    streamMock.mockClear();
    withKinds("coffee");
    expect(streamMock.mock.calls.filter(([q, prm]) => isPanelProbe(String(q), prm as never))).toEqual([]);
  });

  it("gives way to a main tab", () => {
    setUrlTab("books");
    withKinds("dune");
    fireEvent.click(screen.getByTestId("search-tab-people"));
    expect(screen.queryByTestId("kind-page-books")).toBeNull();
    expect(new URLSearchParams(window.location.search).get("t")).toBe("people");
  });

  // A searched area is the Places page's (a step in history of its own): leaving the page leaves
  // it out of the link, and Back or Forward put the page the address names on screen.
  it("leaves a searched area behind, and follows Back to the page the address names", () => {
    window.history.replaceState({}, "", "/?q=coffee&t=places&area=30.1,-97.9,30.4,-97.5");
    withKinds("coffee");
    expect(screen.getByTestId("kind-page-places")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("search-tab-people"));
    expect(new URLSearchParams(window.location.search).get("area")).toBeNull();
    act(() => {
      window.history.replaceState({}, "", "/?q=coffee&t=places");
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    expect(screen.getByTestId("kind-page-places")).toBeInTheDocument();
    act(() => {
      window.history.replaceState({}, "", "/?q=coffee&t=people");
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    expect(screen.queryByTestId("kind-page-places")).toBeNull();
  });
});

describe("All's categories", () => {
  const PLACES = `39998:${"b".repeat(64)}:food-and-drink-places`;
  const forkAndCoin = ev("f".repeat(64), 39999, "c".repeat(64), "", [
    ["d", "fork-and-coin"],
    ["z", PLACES],
    ["name", "Fork & Coin"],
  ]);
  const places: RibbonList = {
    coordinate: PLACES,
    name: "Food and Drink Places",
    image: null,
    hits: [{ event: forkAndCoin, author: null, rank: null }],
    more: false,
    href: "/e/naddr1places",
    headers: [PLACES],
    whole: false,
  };
  const row = (n: string, kind: number) => ({
    event: ev(n.repeat(64), kind, "a".repeat(64), "fork & coin burgers"),
    author: null,
    rank: null,
  });
  // A note, a video, an article, a photo and a wiki on All's page; Places from the lists.
  const page = [row("1", 1), row("2", 21), row("3", 30023), row("4", 20), row("5", 30818)];
  const COUNTS: [string, number][] = [
    ["kind:Note", 50],
    ["kind:Video", 900],
    ["kind:Article", 10],
    [PLACES, 400],
    ["kind:Photo", 5],
    ["kind:Wiki", 3],
  ];
  const answerCounts = async () => {
    await waitFor(() => expect(categoryCountAsks.length).toBeGreaterThan(0));
    act(() => categoryCountAsks.forEach((a) => a.onCounts(new Map(COUNTS))));
  };
  const rowTabs = () =>
    within(screen.getByTestId("search-tabs"))
      .getAllByRole("tab")
      .map((t) => t.textContent);
  const lastMain = () => mainStreamCalls().at(-1)![1] as { tab?: string; kinds?: number[]; tags?: unknown };
  const listInUrl = () => new URLSearchParams(window.location.search).get("list");

  beforeEach(() => {
    __forgetAllCategories();
    categoryCountAsks.length = 0;
    ribbonMock.mockImplementation((_q, { enabled }) => (enabled ? [places] : []));
    ribbonSettled = true;
  });

  it("the row holds All's categories once counted, most results first, the rest behind More", async () => {
    setUrlTab("all");
    render(<SearchResults query="fork & coin" pov="nosfabrica" />);
    emit({ hits: page, eose: true });
    expect(rowTabs()).toEqual(["Top", "All"]);
    // Until counted, the row says they are coming.
    expect(screen.getByTestId("search-categories-loading")).toBeInTheDocument();
    await answerCounts();
    expect(screen.queryByTestId("search-categories-loading")).not.toBeInTheDocument();
    // Notes lead, then People (none here) and the biggest list, then the rest by their results.
    expect(rowTabs()).toEqual(["Top", "All", "Notes", "Food and Drink Places", "Videos", "Articles"]);
    // A long name ends in an ellipsis in the row, and says itself whole on hover.
    expect(screen.getByTestId("search-category-food-and-drink-places")).toHaveAttribute(
      "title",
      "Food and Drink Places",
    );
    fireEvent.click(screen.getByTestId("search-tab-more"));
    expect(
      within(screen.getByRole("menu"))
        .getAllByRole("menuitem")
        .map((m) => m.textContent),
    ).toEqual(["Photos", "Wikis"]);
    // Under Top's More headings: a photo is Media, a wiki is read.
    expect(
      within(screen.getByRole("menu"))
        .getAllByRole("group")
        .map((g) => [
          g.getAttribute("aria-label"),
          within(g)
            .getAllByRole("menuitem")
            .map((m) => m.textContent),
        ]),
    ).toEqual([
      ["Media", ["Photos"]],
      ["Read & listen", ["Wikis"]],
    ]);
  });

  it("an open More holds still while counts land, and settles when it closes", async () => {
    setUrlTab("all");
    render(<SearchResults query="fork & coin" pov="nosfabrica" />);
    emit({ hits: page, eose: true });
    await answerCounts();
    const menu = () =>
      within(screen.getByRole("menu"))
        .getAllByRole("menuitem")
        .map((m) => m.textContent);
    fireEvent.click(screen.getByTestId("search-tab-more"));
    expect(menu()).toEqual(["Photos", "Wikis"]);
    // Wikis now outnumber everything: they would take a place in the row, and Articles go behind More.
    act(() => categoryCountAsks.forEach((a) => a.onCounts(new Map([...COUNTS, ["kind:Wiki", 5000]]))));
    expect(menu()).toEqual(["Photos", "Wikis"]);
    fireEvent.click(screen.getByTestId("search-tab-more"));
    fireEvent.click(screen.getByTestId("search-tab-more"));
    expect(menu()).toEqual(["Photos", "Articles"]);
  });

  it("each is counted as its own page asks it: a kind by its kinds, a list by the headers its items are filed under", async () => {
    setUrlTab("all");
    render(<SearchResults query="fork & coin" pov="nosfabrica" />);
    emit({ hits: page, eose: true });
    await waitFor(() => expect(categoryCountAsks.length).toBeGreaterThan(0));
    const asked = new Map(categoryCountAsks.flatMap((a) => a.categories).map((c) => [c.key, c]));
    expect(asked.get("kind:Video")?.kinds).toEqual([21, 22, 34235, 34236]);
    expect(asked.get(PLACES)).toMatchObject({ kinds: [39999, 9999], tags: { "#z": [PLACES] } });
    // A list item a list holds is its list's, not one more kind.
    expect(asked.has("kind:List item")).toBe(false);
  });

  it("pressed, a category is a search of its own — All's, of its kinds alone — that turns its pages; All lets go", async () => {
    setUrlTab("all");
    render(<SearchResults query="fork & coin" pov="nosfabrica" />);
    emit({ hits: page, eose: true });
    await answerCounts();
    fireEvent.click(screen.getByTestId("search-category-video"));
    expect(listInUrl()).toBe("kind:Video");
    await waitFor(() => expect(lastMain()).toMatchObject({ tab: "all", kinds: [21, 22, 34235, 34236] }));
    emit({ hits: [row("2", 21), row("6", 34235), row("7", 1)], eose: true });
    // A kind's page keeps the rows its label names.
    // Its count is its page's: the whole of it, not what has come so far.
    expect(await screen.findByTestId("category-count")).toHaveTextContent(/^900 Videos$/);
    expect(screen.queryByTestId(`all-row-${"7".repeat(64)}`)).not.toBeInTheDocument();
    expect(screen.getByTestId("search-category-video")).toHaveAttribute("aria-selected", "true");
    fireEvent.click(screen.getByTestId("search-more"));
    expect(moreMock).toHaveBeenCalled();

    fireEvent.click(screen.getByTestId("search-tab-all"));
    expect(listInUrl()).toBeNull();
    await waitFor(() => expect(lastMain().kinds).toBeUndefined());
    expect(screen.queryByTestId("category-count")).not.toBeInTheDocument();
  });

  it("a list's page asks its items by its headers", async () => {
    setUrlTab("all");
    render(<SearchResults query="fork & coin" pov="nosfabrica" />);
    emit({ hits: page, eose: true });
    await answerCounts();
    fireEvent.click(screen.getByTestId("search-category-food-and-drink-places"));
    expect(listInUrl()).toBe(PLACES);
    await waitFor(() => expect(lastMain()).toMatchObject({ kinds: [39999, 9999], tags: { "#z": [PLACES] } }));
  });

  it("a list's page offers the tags kept on its items, though no row loaded carries them", async () => {
    listTagsMock.mockImplementation(async (list) =>
      list.coordinate === PLACES
        ? [{ key: `${"a".repeat(64)}|vegan`, authorPubkey: "a".repeat(64), slug: "vegan", name: "Vegan", items: 40 }]
        : [],
    );
    setUrlTab("all");
    render(<SearchResults query="fork & coin" pov="nosfabrica" />);
    emit({ hits: page, eose: true });
    await answerCounts();
    fireEvent.click(screen.getByTestId("search-category-food-and-drink-places"));
    expect(await screen.findByTestId("tag-facet-vegan")).toHaveTextContent("Vegan");
    expect(listTagsMock).toHaveBeenCalledWith({ coordinate: PLACES, name: "Food and Drink Places" });
    listTagsMock.mockReset();
    listTagsMock.mockImplementation(async () => []);
  });

  it("where All's own tag filters are off (production), a list's tab still offers its lists' tags, and All none", async () => {
    const flags = FEATURES as { searchTagFilters: boolean };
    flags.searchTagFilters = false;
    try {
      listTagsMock.mockImplementation(async (list) =>
        list.coordinate === PLACES
          ? [{ key: `${"a".repeat(64)}|vegan`, authorPubkey: "a".repeat(64), slug: "vegan", name: "Vegan", items: 40 }]
          : [],
      );
      setUrlTab("all");
      render(<SearchResults query="fork & coin" pov="nosfabrica" />);
      emit({ hits: page, eose: true });
      await answerCounts();
      expect(screen.queryByTestId("tag-facets")).toBeNull();
      fireEvent.click(screen.getByTestId("search-category-food-and-drink-places"));
      expect(await screen.findByTestId("tag-facet-vegan")).toHaveTextContent("Vegan");
    } finally {
      flags.searchTagFilters = true;
      listTagsMock.mockReset();
      listTagsMock.mockImplementation(async () => []);
    }
  });

  it("coming back to a link with a kind opens on it at once: the kinds Top's tabs ask are known before any page", async () => {
    window.history.replaceState({}, "", "/?q=jack&t=all&list=kind%3AVideo");
    render(<SearchResults query="fork & coin" pov="nosfabrica" />);
    await waitFor(() => expect(lastMain().kinds).toEqual([21, 22, 34235, 34236]));
    expect(mainStreamCalls().some(([, p]) => !(p as { kinds?: number[] }).kinds)).toBe(false);
    // Pressed, it stands in the row before it is counted.
    expect(screen.getByTestId("search-category-video")).toHaveAttribute("aria-selected", "true");
  });

  it("coming back to a link with a list waits for the lists to find it rather than showing all of All", async () => {
    window.history.replaceState({}, "", `/?q=jack&t=all&list=${encodeURIComponent(PLACES)}`);
    ribbonSettled = false;
    ribbonMock.mockImplementation(() => []);
    const { rerender } = render(<SearchResults query="fork & coin" pov="nosfabrica" />);
    emit({ hits: page, eose: true });
    expect(screen.getByTestId("container-search-loading")).toBeInTheDocument();
    ribbonSettled = true;
    ribbonMock.mockImplementation((_q, { enabled }) => (enabled ? [places] : []));
    // Memoised: the mocked hook cannot re-render it the way the real one does, so a new prop does.
    rerender(<SearchResults query="fork & coin" pov="nosfabrica" onTabChange={() => {}} />);
    await waitFor(() => expect(lastMain()).toMatchObject({ kinds: [39999, 9999], tags: { "#z": [PLACES] } }));
  });

  it("Events, which All's rows don't show, follows what they do, and pressed is asked as the Events tab asks it — Event Index's items with it — and stays on All", async () => {
    setUrlTab("all");
    render(<SearchResults query="fork & coin" pov="nosfabrica" />);
    emit({ hits: page, eose: true });
    await waitFor(() => expect(categoryCountAsks.length).toBeGreaterThan(0));
    act(() => categoryCountAsks.forEach((a) => a.onCounts(new Map([...COUNTS, ["kind:Event", 1000]]))));
    expect(rowTabs().slice(2, 5)).toEqual(["Notes", "Food and Drink Places", "Videos"]);
    expect(rowTabs()).not.toContain("Events");
    fireEvent.click(screen.getByTestId("search-tab-more"));
    fireEvent.click(await screen.findByTestId("search-category-event"));
    await waitFor(() => expect(lastMain()).toMatchObject({ tab: "events" }));
    expect(lastMain().kinds).toBeUndefined();
    expect(new URLSearchParams(window.location.search).get("t")).toBe("all");
  });

  it("new words let go of the category, and another tab leaves it out of the link", async () => {
    setUrlTab("all");
    const { rerender } = render(<SearchResults query="fork & coin" pov="nosfabrica" />);
    emit({ hits: page, eose: true });
    await answerCounts();
    fireEvent.click(screen.getByTestId("search-category-video"));
    // A new search leaves the category out of the link (pages/landing).
    window.history.pushState({}, "", "/?q=coffee&t=all");
    rerender(<SearchResults query="coffee" pov="nosfabrica" />);
    await waitFor(() => expect(lastMain().kinds).toBeUndefined());

    fireEvent.click(screen.getByTestId("search-tab-top"));
    expect(listInUrl()).toBeNull();
  });

  it("Top keeps its own row, and asks for no categories", () => {
    render(<SearchResults query="fork & coin" pov="nosfabrica" />);
    expect(ribbonMock).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ enabled: false }));
    expect(screen.getByTestId("search-tab-people")).toBeInTheDocument();
    expect(screen.getByTestId("search-tab-more")).toBeInTheDocument();
    expect(categoryCountAsks).toEqual([]);
  });
});

// The roadmap's first step toward categories the query chooses (E4): a tab the words find nothing
// under is a door to "Nothing found" — "bars in funchal" offers no People tab — so it goes, and the
// More menu holds only what they find, most first within each group. One-sided: unknown never hides.
describe("SearchResults: tabs the words find nothing under", () => {
  const ALL_ZERO = [
    "people",
    "notes",
    "media",
    "shop",
    "articles",
    "music",
    "recipes",
    "events",
    "live",
    "apps",
    "repos",
    "issues",
    "prs",
    "nips",
    "communities",
    "fundraisers",
    "reviews",
    "lists",
  ];
  const answer = (counts: Record<string, number | null>) =>
    act(() => {
      const { onCount } = tabCountAsks[tabCountAsks.length - 1];
      for (const [tab, n] of Object.entries(counts)) onCount(tab, n);
    });
  const zeroesBut = (some: Record<string, number | null>) => ({
    ...Object.fromEntries(ALL_ZERO.map((t) => [t, 0])),
    ...some,
  });
  const menuItems = () =>
    [
      ...screen
        .getByRole("menu")
        .querySelectorAll(
          '[data-testid^="search-tab-"]:not([data-testid^="search-tab-group-"]):not([data-testid$="-soon"])',
        ),
    ].map((el) => el.getAttribute("data-testid"));
  const onNotes = async (query = "jack") => {
    window.history.replaceState({}, "", `/?q=${encodeURIComponent(query)}&t=notes`);
    const view = render(<SearchResults query={query} pov="nosfabrica" />);
    emit({ eose: true, timeMs: 5 });
    await waitFor(() => expect(tabCountAsks).toHaveLength(1));
    return view;
  };

  it("asks once the page's own results have answered, never before, and without the sort", async () => {
    window.history.replaceState({}, "", "/?q=jack%20sort%3Arecent&t=notes");
    render(<SearchResults query="jack sort:recent" pov="nosfabrica" />);
    expect(tabCountAsks).toHaveLength(0);
    emit({ eose: true, timeMs: 5 });
    await waitFor(() => expect(tabCountAsks).toHaveLength(1));
    expect(tabCountAsks[0].query).toBe("jack");
    expect(tabCountAsks[0].tabs).not.toContain("top");
    expect(tabCountAsks[0].tabs).not.toContain("all");
  });

  it("new words wait for their own results: the last search's answer on screen doesn't count", async () => {
    const view = await onNotes("jack");
    view.rerender(<SearchResults query="jill" pov="nosfabrica" />);
    await act(async () => {});
    expect(tabCountAsks).toHaveLength(1);
    emit({ eose: true, timeMs: 5 });
    await waitFor(() => expect(tabCountAsks).toHaveLength(2));
    expect(tabCountAsks[1].query).toBe("jill");
  });

  it("a tab known to hold nothing leaves the row; the one being read stays, and More keeps what the words find, most first", async () => {
    await onNotes();
    answer(zeroesBut({ articles: 2, music: 0, events: 3, live: 9 }));
    await waitFor(() => expect(screen.queryByTestId("search-tab-people")).toBeNull());
    expect(screen.getByTestId("search-tab-top")).toBeInTheDocument();
    expect(screen.getByTestId("search-tab-all")).toBeInTheDocument();
    // The tab being read stays, though it holds nothing.
    expect(screen.getByTestId("search-tab-notes")).toBeInTheDocument();
    expect(screen.queryByTestId("search-tab-media")).toBeNull();
    expect(screen.queryByTestId("search-tab-shop")).toBeNull();
    fireEvent.click(screen.getByTestId("search-tab-more"));
    const groups = [...screen.getByRole("menu").querySelectorAll('[data-testid^="search-tab-group-"]')].map(
      (el) => el.textContent,
    );
    expect(groups).toEqual(["Read & listen", "Out & about"]);
    // Music stays: Wavlake, the Podcast Index and tagged musicians are its sources too.
    expect(menuItems()).toEqual(["search-tab-articles", "search-tab-music", "search-tab-live", "search-tab-events"]);
    // The roadmap's "Soon" row rides with Build, and Build is gone for these words.
    expect(screen.queryByTestId("search-tab-agents-soon")).toBeNull();
  });

  it("nothing changes until every count is in, and a count that failed is not a zero", async () => {
    await onNotes();
    answer({ people: null, shop: 0 });
    await act(async () => {});
    expect(screen.getByTestId("search-tab-shop")).toBeInTheDocument();
    answer(zeroesBut({ people: null, notes: 4 }));
    await waitFor(() => expect(screen.queryByTestId("search-tab-shop")).toBeNull());
    expect(screen.getByTestId("search-tab-people")).toBeInTheDocument();
    expect(screen.getByTestId("search-tab-media")).toBeInTheDocument();
  });

  it("People stays for words that name a tag, whose people lead it, though no profile matches", async () => {
    fetchSearchTagsMock.mockImplementation(() => Promise.resolve([{ key: "devs" }]));
    await onNotes("nostr devs");
    answer(zeroesBut({ notes: 4 }));
    await waitFor(() => expect(screen.queryByTestId("search-tab-shop")).toBeNull());
    expect(fetchSearchTagsMock).toHaveBeenCalledWith("nostr devs", { pov: "nosfabrica" }, { members: true });
    expect(screen.getByTestId("search-tab-people")).toBeInTheDocument();
  });

  it("Media stays while a matching note might carry a picture, or a matching profile name a person", async () => {
    await onNotes();
    answer(zeroesBut({ people: 2 }));
    await waitFor(() => expect(screen.queryByTestId("search-tab-shop")).toBeNull());
    expect(screen.getByTestId("search-tab-media")).toBeInTheDocument();
  });

  it("an open More holds still while the counts land, and settles when it closes", async () => {
    await onNotes();
    fireEvent.click(screen.getByTestId("search-tab-more"));
    answer(zeroesBut({ notes: 3 }));
    await act(async () => {});
    expect(menuItems()).toContain("search-tab-apps");
    fireEvent.click(screen.getByTestId("search-tab-more"));
    fireEvent.click(screen.getByTestId("search-tab-more"));
    expect(menuItems()).toEqual(["search-tab-music"]);
  });

  it("the row holds while focus is in it, so a focused tab never vanishes, and settles when focus leaves", async () => {
    await onNotes();
    const shop = screen.getByTestId("search-tab-shop");
    act(() => shop.focus());
    answer(zeroesBut({ notes: 3 }));
    await act(async () => {});
    expect(screen.getByTestId("search-tab-shop")).toBe(document.activeElement);
    act(() => shop.blur());
    await waitFor(() => expect(screen.queryByTestId("search-tab-shop")).toBeNull());
  });

  it("new words arriving while the row is held keep the full row: the held one was the last words' answer", async () => {
    const view = await onNotes("jack");
    answer(zeroesBut({ notes: 3 }));
    await waitFor(() => expect(screen.queryByTestId("search-tab-shop")).toBeNull());
    const toolbar = screen.getByTestId("search-toolbar");
    fireEvent.pointerEnter(toolbar);
    view.rerender(<SearchResults query="jill" pov="nosfabrica" />);
    await act(async () => {});
    expect(screen.getByTestId("search-tab-shop")).toBeInTheDocument();
    emit({ eose: true, timeMs: 5 });
    await waitFor(() => expect(tabCountAsks).toHaveLength(2));
    answer(zeroesBut({ notes: 3 }));
    await act(async () => {});
    expect(screen.getByTestId("search-tab-shop")).toBeInTheDocument();
    fireEvent.pointerLeave(toolbar);
    await waitFor(() => expect(screen.queryByTestId("search-tab-shop")).toBeNull());
  });

  it("the row holds while the pointer is over it, so nothing moves under a click", async () => {
    await onNotes();
    const toolbar = screen.getByTestId("search-toolbar");
    fireEvent.pointerEnter(toolbar);
    answer(zeroesBut({ notes: 3 }));
    await act(async () => {});
    expect(screen.getByTestId("search-tab-shop")).toBeInTheDocument();
    fireEvent.pointerLeave(toolbar);
    await waitFor(() => expect(screen.queryByTestId("search-tab-shop")).toBeNull());
  });

  it("under a from: scope Media stays: its page leads with that person's latest media", async () => {
    const npub = nip19.npubEncode("1".repeat(64));
    await onNotes(`from:${npub} podcast`);
    answer(zeroesBut({ notes: 0 }));
    await waitFor(() => expect(screen.queryByTestId("search-tab-shop")).toBeNull());
    expect(screen.getByTestId("search-tab-media")).toBeInTheDocument();
  });

  it("coming back to the same words shows the settled row at once and asks nothing again", async () => {
    const first = await onNotes();
    answer(zeroesBut({ notes: 3 }));
    await waitFor(() => expect(screen.queryByTestId("search-tab-shop")).toBeNull());
    first.unmount();
    render(<SearchResults query="jack" pov="nosfabrica" />);
    expect(screen.queryByTestId("search-tab-shop")).toBeNull();
    emit({ eose: true, timeMs: 5 });
    await act(async () => {});
    expect(tabCountAsks).toHaveLength(1);
  });
});

describe("All's tag filters", () => {
  const AUTHOR = "b".repeat(64);
  const tag = (slug: string, name: string, counted = true) => ({
    key: `${AUTHOR}|${slug}`,
    authorPubkey: AUTHOR,
    slug,
    name,
    counted,
  });
  const stoicism = tag("stoicism", "Stoicism");
  const artist = tag("artist", "Artist");
  const row = (n: string, kind: number, tags: string[][] = []) => ({
    event: ev(n.repeat(64), kind, "a".repeat(64), "the obstacle is the way", tags),
    author: null,
    rank: null,
  });
  // A note and an article carry Stoicism, the article Artist too; a video only an uncounted tag.
  const note = row("1", 1);
  const article = row("2", 30023, [["d", "meditations"]]);
  const video = row("3", 21);
  const ARTICLE = `30023:${"a".repeat(64)}:meditations`;
  const resultRows = () => screen.getByTestId("container-search-results").children.length;
  const tagged = () => new URLSearchParams(window.location.search).get("tagged");

  beforeEach(() => {
    __forgetResultTags();
    resultTagsMock.events.mockImplementation(
      async () =>
        new Map([
          [note.event.id, { tags: [stoicism] }],
          [ARTICLE, { tags: [artist, stoicism] }],
          [video.event.id, { tags: [tag("spam", "Spam", false)] }],
        ]),
    );
  });
  // Back to none, not to nothing: a page still asking after the test gets an answer.
  afterEach(() => resultTagsMock.events.mockImplementation(async () => new Map()));

  it("offers the results' tags, most carried first; pressing one keeps the results carrying it", async () => {
    setUrlTab("all");
    render(<SearchResults query="stoicism" pov="nosfabrica" />);
    emit({ hits: [note, article, video], eose: true });

    const facets = await screen.findByTestId("tag-facets");
    // The note's id and the article's coordinate were asked; a tag nobody's support carries isn't offered.
    expect(resultTagsMock.events).toHaveBeenCalledWith(expect.arrayContaining([note.event.id, ARTICLE]));
    expect(
      within(facets)
        .getAllByRole("button")
        .map((b) => b.textContent),
    ).toEqual(["Stoicism", "Artist"]);
    expect(resultRows()).toBe(3);

    fireEvent.click(screen.getByTestId("tag-facet-stoicism"));
    expect(resultRows()).toBe(2);
    expect(tagged()).toBe(stoicism.key);
    // What the tag found, not "of" the rows loaded: those are a page of the search, not its whole.
    expect(screen.getByTestId("text-search-stats")).toHaveTextContent(/^2 results tagged Stoicism so far$/);

    fireEvent.click(screen.getByTestId("tag-facet-artist"));
    expect(resultRows()).toBe(1);
    expect(screen.getByTestId("text-search-stats")).toHaveTextContent(/^1 result tagged Artist so far$/);
    // Once the search has no more to load, what it found is all there is.
    emit({ hits: [note, article, video], eose: true, exhausted: true });
    await waitFor(() => expect(screen.getByTestId("text-search-stats")).toHaveTextContent(/^1 result tagged Artist$/));
    fireEvent.click(screen.getByTestId("tag-facet-artist"));
    expect(resultRows()).toBe(3);
    expect(tagged()).toBeNull();
  });

  it("a tag the link names waits for the results' tags, then keeps those carrying it", async () => {
    window.history.replaceState({}, "", `/?q=jack&t=all&tagged=${encodeURIComponent(artist.key)}`);
    render(<SearchResults query="stoicism" pov="nosfabrica" />);
    emit({ hits: [note, article, video], eose: true });
    // Not "nothing found" while the tags are still coming.
    expect(screen.queryByTestId("container-search-results")).not.toBeInTheDocument();
    await waitFor(() => expect(resultRows()).toBe(1));
    expect(screen.getByTestId("tag-facet-artist")).toHaveAttribute("aria-pressed", "true");
  });

  it("a tag with lists asks the search again, of everything carrying it, and shows that answer", async () => {
    const PERSON = "d".repeat(64);
    const PLACE = `39999:${"e".repeat(64)}:cafe`;
    tagMembersMock.mockImplementation(async () => ({ pubkeys: [PERSON], ids: ["9".repeat(64)], addresses: [PLACE] }));
    setUrlTab("all");
    render(<SearchResults query="stoicism" pov="nosfabrica" />);
    emit({ hits: [note, article, video], eose: true });
    await screen.findByTestId("tag-facets");
    const asked = allStreams.length;

    fireEvent.click(screen.getByTestId("tag-facet-stoicism"));
    expect(tagMembersMock).toHaveBeenCalledWith({ key: stoicism.key, name: "Stoicism" });
    await waitFor(() => expect(allStreams.length).toBeGreaterThan(asked));
    const narrowed = allStreams[allStreams.length - 1].params as { members?: unknown };
    expect(narrowed.members).toEqual({ pubkeys: [PERSON], ids: ["9".repeat(64)], addresses: [PLACE] });
    // The relay's answer is the tag's, not thinned again by what the loaded rows were tagged — and
    // the loaded rows that carried it stay, though the relay sent only one of them again.
    const place = row("4", 39999, [["d", "cafe"]]);
    emit({ hits: [place, note], eose: true, exhausted: true });
    await waitFor(() => expect(resultRows()).toBe(3));
    expect(screen.getByTestId("text-search-stats")).toHaveTextContent(/^3 results tagged Stoicism$/);

    // Let go, All's own search again.
    fireEvent.click(screen.getByTestId("tag-facet-stoicism"));
    await waitFor(() =>
      expect((allStreams[allStreams.length - 1].params as { members?: unknown }).members).toBeUndefined(),
    );
    tagMembersMock.mockReset();
    tagMembersMock.mockImplementation(async () => null);
  });

  it("a tag with no list keeps thinning the loaded rows, and asks nothing again", async () => {
    setUrlTab("all");
    render(<SearchResults query="stoicism" pov="nosfabrica" />);
    emit({ hits: [note, article, video], eose: true });
    await screen.findByTestId("tag-facets");
    const asked = allStreams.length;
    fireEvent.click(screen.getByTestId("tag-facet-stoicism"));
    await waitFor(() => expect(tagMembersMock).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 0));
    expect(allStreams.length).toBe(asked);
    expect(resultRows()).toBe(2);
  });

  it("shows the first few, and the rest on asking", async () => {
    const many = Array.from({ length: 8 }, (_, i) => tag(`t${i}`, `Tag ${i}`));
    resultTagsMock.events.mockImplementation(async () => new Map([[note.event.id, { tags: many }]]));
    setUrlTab("all");
    render(<SearchResults query="stoicism" pov="nosfabrica" />);
    emit({ hits: [note], eose: true });

    const more = await screen.findByTestId("tag-facets-more");
    expect(more).toHaveTextContent("+2 more");
    expect(within(screen.getByTestId("tag-facets")).getAllByRole("button")).toHaveLength(7);
    fireEvent.click(more);
    expect(within(screen.getByTestId("tag-facets")).getAllByRole("button")).toHaveLength(8);
  });

  it("isn't offered off All", async () => {
    setUrlTab("notes");
    render(<SearchResults query="stoicism" pov="nosfabrica" />);
    emit({ hits: [note], eose: true });
    await screen.findByTestId("container-search-results");
    await new Promise((r) => setTimeout(r, 400));
    expect(resultTagsMock.events).not.toHaveBeenCalled();
    expect(screen.queryByTestId("tag-facets")).not.toBeInTheDocument();
  });
});

describe("A tag's tab in All's row", () => {
  const AUTHOR = "b".repeat(64);
  const GITHUB = `39998:${"c".repeat(64)}:github-accounts`;
  const vh = {
    key: `${AUTHOR}|verified-human`,
    authorPubkey: AUTHOR,
    slug: "verified-human",
    name: "Verified Human",
    people: [{ pubkey: "d".repeat(64), applications: 2, addedAt: 1 }],
    things: [{ address: `39999:${"e".repeat(64)}:vcavallo`, applications: 1, addedAt: 1, relays: [] }],
  };
  const profile = ev("1".repeat(64), 0, "d".repeat(64), JSON.stringify({ name: "Avi" }));
  const account = ev("2".repeat(64), 39999, "e".repeat(64), "", [
    ["d", "vcavallo"],
    ["z", GITHUB],
    ["name", "vcavallo"],
  ]);
  const note = { event: ev("3".repeat(64), 1, "a".repeat(64), "verified human"), author: null, rank: null };
  const rowTabs = () =>
    within(screen.getByTestId("search-tabs"))
      .getAllByRole("tab")
      .map((t) => t.textContent);
  const answerCounts = async () => {
    await waitFor(() => expect(categoryCountAsks.length).toBeGreaterThan(0));
    act(() => categoryCountAsks.forEach((a) => a.onCounts(new Map([["kind:Note", 5]]))));
  };

  beforeEach(() => {
    __forgetAllCategories();
    categoryCountAsks.length = 0;
    ribbonMock.mockImplementation(() => []);
    ribbonSettled = true;
    namedTagsMock.tags.mockImplementation(async () => [vh]);
    namedTagsMock.rows.mockImplementation(async () => [profile, account]);
  });
  afterEach(() => {
    namedTagsMock.tags.mockReset();
    namedTagsMock.rows.mockReset();
  });

  it("stands after Notes and People when the words name a tag, and holds everything carrying it", async () => {
    setUrlTab("all");
    render(<SearchResults query="verified human" pov="nosfabrica" />);
    emit({ hits: [note], eose: true });
    await answerCounts();
    await waitFor(() => expect(rowTabs()).toEqual(["Top", "All", "Notes", "Verified Human"]));

    fireEvent.click(screen.getByTestId("search-category-verified-human"));
    expect(new URLSearchParams(window.location.search).get("list")).toBe(`tag:${AUTHOR}:verified-human`);
    const page = await screen.findByTestId("tag-tab-results");
    expect(within(page).getByTestId("tag-tab-count")).toHaveTextContent("2 tagged Verified Human");
    await waitFor(() => expect(within(page).getByTestId("container-search-results").children).toHaveLength(2));
    // The words' own results aren't the tag's page, and neither are their tag filters.
    expect(screen.queryByTestId("tag-facets")).not.toBeInTheDocument();
  });

  it("keeps one kind of thing carrying the tag: its people, or one list's items", async () => {
    window.history.replaceState({}, "", `/?q=jack&t=all&list=${encodeURIComponent(`tag:${AUTHOR}:verified-human`)}`);
    render(<SearchResults query="verified human" pov="nosfabrica" />);
    emit({ hits: [note], eose: true });

    const kinds = await screen.findByTestId("tag-tab-kinds");
    expect(
      within(kinds)
        .getAllByRole("button")
        .map((b) => b.textContent),
    ).toEqual([
      "All",
      // A tie goes by name; a list is named by its header once read, its `d` until then.
      "github-accounts 1",
      "People 1",
    ]);
    fireEvent.click(within(kinds).getByText("People"));
    expect(screen.getByTestId("container-search-results").children).toHaveLength(1);
    expect(screen.getByTestId("tag-tab-count")).toHaveTextContent("1 of 2 tagged Verified Human");
  });

  it("offers the other tags what carries it carry, and keeps those carrying the one pressed", async () => {
    __forgetResultTags();
    const own = { key: vh.key, authorPubkey: AUTHOR, slug: vh.slug, name: vh.name, counted: true };
    const podcaster = {
      key: `${AUTHOR}|podcaster`,
      authorPubkey: AUTHOR,
      slug: "podcaster",
      name: "Podcaster",
      counted: true,
    };
    resultTagsMock.people.mockImplementation(async () => new Map([["d".repeat(64), { tags: [own, podcaster] }]]));
    window.history.replaceState({}, "", `/?q=jack&t=all&list=${encodeURIComponent(`tag:${AUTHOR}:verified-human`)}`);
    render(<SearchResults query="verified human" pov="nosfabrica" />);
    emit({ hits: [note], eose: true });

    const facets = await screen.findByTestId("tag-facets");
    // The tab's own tag is on every row: not a filter.
    expect(
      within(facets)
        .getAllByRole("button")
        .map((b) => b.textContent),
    ).toEqual(["Podcaster"]);
    fireEvent.click(within(facets).getByText("Podcaster"));
    expect(screen.getByTestId("container-search-results").children).toHaveLength(1);
    expect(screen.getByTestId("tag-tab-count")).toHaveTextContent("1 of 2 tagged Verified Human");
    resultTagsMock.people.mockImplementation(async () => new Map());
  });

  it("isn't there when the words name no tag", async () => {
    namedTagsMock.tags.mockImplementation(async () => []);
    setUrlTab("all");
    render(<SearchResults query="verified human" pov="nosfabrica" />);
    emit({ hits: [note], eose: true });
    await answerCounts();
    await waitFor(() => expect(rowTabs()).toEqual(["Top", "All", "Notes"]));
  });
});
