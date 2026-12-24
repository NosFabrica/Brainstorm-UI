// @vitest-environment jsdom
/**
 * The relay-backed search seam. The relay is faked at the transport edge
 * (lib/searchRelay) with a controllable frame stream that reports its own
 * teardown — what these tests assert is behavior the UI depends on:
 * what goes on the wire, how snapshots arrive, and that cancellation is real.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EMPTY, Observable, Subject, of, throwError } from "rxjs";
import type { NostrEvent } from "nostr-tools";
import type { SearchParams } from "./search";
import { nip19 } from "nostr-tools";

interface ReqFrame {
  type: "OPEN" | "EVENT" | "EOSE" | "CLOSED";
  from: string;
  id: string;
  event?: NostrEvent;
  reason?: string;
  filters?: unknown[];
}

const reqMock = vi.fn();
const countMock = vi.fn();
const zapReqMock = vi.fn();
vi.mock("@/lib/zapstoreRelay", () => ({
  zapstoreRelay: () => ({ req: (...args: unknown[]) => zapReqMock(...args) }),
}));
/** The relay's socket state as search.ts reads it — tests move it. */
const relayState = { connected: true, ready: true, lastMessageAt: Date.now() };
const reportSearchFailureMock = vi.fn();
vi.mock("@/lib/serverStatus", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/serverStatus")>();
  return { ...actual, reportSearchFailure: () => reportSearchFailureMock() };
});
vi.mock("@/lib/searchRelay", () => ({
  searchRelay: () => ({
    get connected() {
      return relayState.connected;
    },
    get ready() {
      return relayState.ready;
    },
    get lastMessageAt() {
      return relayState.lastMessageAt;
    },
    req: (...args: unknown[]) => reqMock(...args),
    count: (...args: unknown[]) => countMock(...args),
  }),
  // The tab counts' own socket: a fake whose COUNTs a test answers, and which says when it closed.
  openSideSearchRelay: () => sideOpenMock(),
  // The shared side socket for per-row questions. By default the same fake transport as the
  // search's, so a test answers both alike; a lease taken is a lease given back (leaseReleaseMock).
  leaseSideSearchRelay: () => leaseMock(),
}));
const leaseReleaseMock = vi.fn();
const leaseMock = vi.fn(() => ({
  relay: {
    count: (...args: unknown[]) => countMock(...args),
    req: (...args: unknown[]) => reqMock(...args),
    connected: true,
    get lastMessageAt() {
      return relayState.lastMessageAt;
    },
  },
  release: () => leaseReleaseMock(),
}));
const sideCountMock = vi.fn();
const sideCloseMock = vi.fn();
const sideOpenMock = vi.fn(() => sideRelay);
const sideRelay = {
  count: (...args: unknown[]) => sideCountMock(...args),
  close: () => sideCloseMock(),
};
const houseMock = vi.fn(() => Promise.resolve<string | null>("f".repeat(64)));
vi.mock("@/services/trustSource", () => ({
  resolveHouseObserver: () => houseMock(),
}));
const getReplaceableMock = vi.fn<(kind: number, pubkey: string) => NostrEvent | undefined>(() => undefined);
const storeAddMock = vi.fn((event: unknown) => event);
// The device's own profile copies (IndexedDB), read for a page's authors as they arrive.
const deviceProfiles = vi.hoisted(() => new Map<string, { event: unknown; at: number }>());
vi.mock("@/lib/eventCache", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  readProfileRows: async (pubkeys: string[]) =>
    new Map(pubkeys.flatMap((pk) => (deviceProfiles.has(pk) ? [[pk, deviceProfiles.get(pk)!]] : []))),
}));
vi.mock("@/lib/eventStore", () => ({
  // lib/eventStore's verified-deletion seam (useStoreEvents reads it): nothing deleted here.
  isDeleted: () => false,
  deletions$: { subscribe: () => ({ unsubscribe: () => {} }) },
  eventStore: {
    getReplaceable: (kind: number, pubkey: string) => getReplaceableMock(kind, pubkey),
    add: (event: unknown) => storeAddMock(event),
    getEvent: () => undefined,
  },
}));

import {
  appAddress,
  fetchAppReviews,
  fetchAppZaps,
  fetchGoalProgress,
  fetchFromSearch,
  fetchByAddress,
  bolt11Msats,
  parseZapReceipt,
  fetchAppEndorsementCounts,
  fetchNoteEngagement,
  fetchAppsByAddress,
  fetchPersonVouches,
  fetchVouchReplies,
  fetchNipPage,
  fetchSpecsForKind,
  fetchPersonSets,
  fetchReleases,
  fetchRepoActivity,
  fetchRepoCounts,
  fetchReleaseAsset,
  zapStoreUrl,
  fetchSimilarApps,
  fetchSimilarListings,
  fetchCommentsByAddress,
  fetchGitStatuses,
  fetchGitCommentCounts,
  fetchRepoForks,
  fetchRepoByAddress,
  fetchEventRsvps,
  NO_PERSPECTIVE,
  FRAME_FALLBACK_MS,
  searchStream,
  narrowToMembers,
  countCategories,
  countTabs,
  suggestProfileHits,
  suggestProfiles,
  suggestionsHeld,
  suggestListings,
  kindsForTab,
  bandKindsForTab,
  TAB_KINDS,
  type SearchSnapshot,
  type SearchHit,
  type SearchTab,
} from "./search";
import { __resetAuthorProfileQueue } from "./authorProfileQueue";
import { withMediaFacet } from "@/lib/mediaFacet";

const HOUSE = "f".repeat(64);

function controllable() {
  const subject = new Subject<ReqFrame>();
  const torndown = { count: 0 };
  const source = new Observable<ReqFrame>((subscriber) => {
    const inner = subject.subscribe(subscriber);
    return () => {
      torndown.count++;
      inner.unsubscribe();
    };
  });
  reqMock.mockImplementation(() => source);
  return { subject, torndown };
}

function ev(id: string, kind = 0, pubkey = "a".repeat(64), content = "{}"): NostrEvent {
  return { id, kind, pubkey, tags: [], content, created_at: 1, sig: "s" } as NostrEvent;
}

const frame = (event: NostrEvent): ReqFrame => ({ type: "EVENT", from: "wss://x", id: "s", event });
const EOSE: ReqFrame = { type: "EOSE", from: "wss://x", id: "s" };

async function tick() {
  await Promise.resolve();
  await Promise.resolve();
}

/**
 * The filters one REQ carried. searchStream now sends a UNION — a `#tag`, a
 * `group:`, a `label:` or a NIP-73 scope asks several questions ORed in one
 * subscription — so `[0]` is the primary filter and the rest are its side
 * questions. Everything else in this file still sends a single filter.
 */
function askedFilters(call = 0): Record<string, unknown>[] {
  const arg = reqMock.mock.calls[call][0];
  return (Array.isArray(arg) ? arg : [arg]) as Record<string, unknown>[];
}
const asked = (call = 0) => askedFilters(call)[0];

beforeEach(() => vi.clearAllMocks());

describe("narrowToMembers", () => {
  const PERSON = "1".repeat(64);
  const NOTE = "2".repeat(64);
  const AUTHOR = "3".repeat(64);
  const members = {
    pubkeys: [PERSON],
    ids: [NOTE],
    addresses: [`39999:${AUTHOR}:cafe`, `30023:${AUTHOR}:a:b`],
  };

  it("asks each filter once for the people, once by id and once by author and d", () => {
    expect(narrowToMembers([{ search: "coffee", limit: 100 }], members)).toEqual([
      { search: "coffee", limit: 100, kinds: [0], authors: [PERSON] },
      { search: "coffee", limit: 100, ids: [NOTE] },
      { search: "coffee", limit: 100, kinds: [39999, 30023], authors: [AUTHOR], "#d": ["cafe", "a:b"] },
    ]);
  });

  it("keeps a filter's own kinds and authors, and drops a part none of them fit", () => {
    expect(narrowToMembers([{ search: "coffee", kinds: [1, 30023] }], members)).toEqual([
      { search: "coffee", kinds: [1, 30023], ids: [NOTE] },
      { search: "coffee", kinds: [30023], authors: [AUTHOR], "#d": ["cafe", "a:b"] },
    ]);
  });
});

describe("searchStream", () => {
  it("narrowed to members, keeps only them: not another author's item under a d it asked", async () => {
    const { subject } = controllable();
    const AUTHOR = "3".repeat(64);
    const snaps: SearchSnapshot[] = [];
    searchStream(
      "coffee",
      {
        tab: "all",
        pov: "nosfabrica",
        members: { pubkeys: [], ids: [], addresses: [`39999:${AUTHOR}:cafe`, `39999:${"4".repeat(64)}:bar`] },
      },
      (s) => snaps.push(s),
    );
    await tick();
    expect(askedFilters()).toEqual([expect.objectContaining({ kinds: [39999], "#d": ["cafe", "bar"] })]);
    const item = (id: string, pubkey: string, d: string) => ({ ...ev(id, 39999, pubkey), tags: [["d", d]] });
    subject.next(frame(item("a".repeat(64), AUTHOR, "cafe")));
    subject.next(frame(item("b".repeat(64), AUTHOR, "bar")));
    subject.next(EOSE);
    await tick();
    expect(snaps.at(-1)!.hits.map((h) => h.event.id)).toEqual(["a".repeat(64)]);
  });

  it("a typed kind narrows the tab it is on — spec: on Articles asks for specs alone", async () => {
    controllable();

    searchStream("dvm spec:", { tab: "articles", pov: "nosfabrica" }, () => {});
    await tick();

    const filter = asked() as { kinds?: number[]; search: string };
    expect(filter.kinds).toEqual([30817]);
    expect(filter.search).toMatch(/^dvm observer:/);
  });

  /**
   * Recipes are ordinary long-form articles with zap.cooking's tag on them, so
   * a Recipes vertical is not a kind of its own — it is the article kind narrowed
   * by tag on the relay (probed on the search relay, 2026-09-22: the tag alone
   * returns the newest recipes; tag plus words returns "chili, but only recipes").
   */
  // Public events from Luma, Meetup and other feeds reach Brainstorm only as Event Index's list
  // items (config/events), so the Events tab asks them beside NIP-52, by the same words.
  it("the Events tab asks Event Index's list items beside NIP-52 events, words and all", async () => {
    controllable();
    searchStream("pubkey", { tab: "events", pov: "nosfabrica" }, () => {});
    await tick();
    const [nip52, items] = askedFilters() as { kinds?: number[]; "#z"?: string[]; search: string; limit?: number }[];
    expect(nip52.kinds).toEqual([31922, 31923, 31924]);
    expect(items.kinds).toEqual([39999]);
    expect(items["#z"]).toEqual(["39998:b83a28b7e4e5d20bd960c5faeb6625f95529166b8bdb045d42634a2f35919450:events"]);
    expect(items.search).toBe(nip52.search);
    expect(items.limit).toBe(nip52.limit);
  });

  it("a typed kind on Events, or Top's Happening band, asks NIP-52 alone", async () => {
    controllable();
    searchStream("pubkey kind:31923", { tab: "events", pov: "nosfabrica" }, () => {});
    searchStream("pubkey", { tab: "events", pov: "nosfabrica", band: true }, () => {});
    await tick();
    expect(askedFilters(0).map((f) => f.kinds)).toEqual([[31923]]);
    expect(askedFilters(1).map((f) => f.kinds)).toEqual([[31922, 31923]]);
  });

  it("the Recipes tab asks the relay for articles tagged as recipes, words and all", async () => {
    controllable();

    searchStream("chili", { tab: "recipes", pov: "nosfabrica" }, () => {});
    await tick();

    const filter = asked() as { kinds?: number[]; "#t"?: string[]; search: string };
    expect(filter.kinds).toEqual([30023]);
    expect(filter["#t"]).toEqual(expect.arrayContaining(["zapcooking", "nostrcooking"]));
    expect(filter.search).toMatch(/^chili observer:/);
  });

  /**
   * On the NIPs tab a kind is what a spec COVERS, not what it is: `kind:5905`
   * asks for the specs that define kind 5905, through the `k` tag they carry
   * (probed on the search relay, 2026-09-23: `#k` narrows specs server-side;
   * the relay holds no kind-5905 events at all, so the events meaning would
   * always be empty there). Intersecting the tab's kinds with the typed one
   * left the tab asking nothing.
   */
  it("on NIPs, a typed kind asks for the specs that cover it", async () => {
    controllable();

    searchStream("kind:5905", { tab: "nips", pov: "nosfabrica" }, () => {});
    await tick();

    const filter = asked() as { kinds?: number[]; "#k"?: string[]; search: string };
    expect(filter.kinds).toEqual([30817]);
    expect(filter["#k"]).toEqual(["5905"]);
    expect(filter.search).toMatch(/^observer:/);
  });

  /**
   * Kind 38000 is shared with BAO's prediction markets and an election app's ballots;
   * asked bare, they filled the Reviews page (87 of 100 on "bitcoin", production,
   * 2026-10-01) and the tab, which shows reviews only, came up empty. NIP-87's own
   * reviews carry `k` — the mint's kind — so 38000 is asked in a filter of its own,
   * narrowed by it, beside the other review kinds.
   */
  it("on Reviews, asks kind 38000 only for NIP-87 mint reviews, by `#k`, beside the other review kinds (product reviews among them)", async () => {
    controllable();

    searchStream("bitcoin", { tab: "reviews", pov: "nosfabrica" }, () => {});
    await tick();

    const filters = askedFilters() as { kinds?: number[]; "#k"?: string[]; search: string }[];
    expect(filters).toHaveLength(2);
    expect(filters[0].kinds).toEqual([34259, 31987, 31555]);
    expect(filters[0]["#k"]).toBeUndefined();
    expect(filters[1]).toMatchObject({ kinds: [38000], "#k": ["38172", "38173"] });
    for (const f of filters) expect(f.search).toMatch(/^bitcoin observer:/);
  });

  // Zap Cooking's overwritten recipes (2026-09-24): the search relay still
  // holds the husks — content "", a tombstone tag, a "[Deleted]" title — and
  // they were "[Deleted]" cards on every tab. A husk never becomes a hit.
  it("never turns a husk deleted by overwriting into a hit", async () => {
    const { subject } = controllable();
    const snaps: SearchSnapshot[] = [];
    searchStream("tea", { tab: "articles", pov: "nosfabrica" }, (s) => snaps.push(s));
    await tick();
    const husk = {
      ...ev("h1", 30023, "b".repeat(64), ""),
      tags: [
        ["d", "cheese-foam-tea"],
        ["deleted", "true"],
        ["title", "[Deleted]"],
      ],
    } as NostrEvent;
    const article = {
      ...ev("a1", 30023, "b".repeat(64), "# Cheese foam tea"),
      tags: [
        ["d", "cheese-foam-tea-2"],
        ["title", "Cheese foam tea"],
      ],
    } as NostrEvent;
    subject.next(frame(husk));
    subject.next(frame(article));
    subject.next(EOSE);
    await tick();
    expect(snaps.at(-1)!.eose).toBe(true);
    expect(snaps.at(-1)!.hits.map((h) => h.event.id)).toEqual(["a1"]);
  });

  // NIP-40: "Relays SHOULD NOT send expired events" — and "clients SHOULD ignore" the ones they do.
  it("never turns an event past its NIP-40 expiration into a hit", async () => {
    const { subject } = controllable();
    const snaps: SearchSnapshot[] = [];
    searchStream("sale", { tab: "notes", pov: "nosfabrica" }, (s) => snaps.push(s));
    await tick();
    const now = Math.floor(Date.now() / 1000);
    const at = (id: string, expiration: string) =>
      ({ ...ev(id, 1, "b".repeat(64), "Flash sale"), tags: [["expiration", expiration]] }) as NostrEvent;
    subject.next(frame(at("gone", String(now - 60))));
    subject.next(frame(at("soon", String(now + 3600))));
    subject.next(frame(at("odd", "tomorrow")));
    subject.next(EOSE);
    await tick();
    expect(
      snaps
        .at(-1)!
        .hits.map((h) => h.event.id)
        .sort(),
    ).toEqual(["odd", "soon"]);
  });

  it("streams people hits incrementally, with the house observer on the wire", async () => {
    const { subject } = controllable();
    const snaps: SearchSnapshot[] = [];

    searchStream("jack", { tab: "people", pov: "nosfabrica" }, (s) => snaps.push(s));
    await tick(); // observer resolution is async — the REQ opens after it

    // The wire: query text passes through verbatim, observer appended, tab → kinds.
    expect(reqMock).toHaveBeenCalledTimes(1);
    const filter = asked() as { kinds?: number[]; search: string; limit: number };
    expect(filter.kinds).toEqual([0]);
    expect(filter.search).toBe(`jack observer:${HOUSE}`);
    expect(filter.limit).toBeGreaterThan(0);

    subject.next(frame(ev("e1", 0, "b".repeat(64), JSON.stringify({ name: "jack" }))));
    await tick();
    expect(snaps.at(-1)!.hits).toHaveLength(1);
    expect(snaps.at(-1)!.eose).toBe(false);
    expect(snaps.at(-1)!.hits[0].author?.name).toBe("jack");

    subject.next(frame(ev("e2", 0, "c".repeat(64))));
    subject.next(EOSE);
    await tick();
    const last = snaps.at(-1)!;
    expect(last.hits.map((h) => h.event.id)).toEqual(["e1", "e2"]);
    expect(last.eose).toBe(true);
    expect(last.error).toBeNull();
  });

  // Every relay frame is its own task, so a snapshot per hit was a full results render
  // per hit. The first hit and the page's end are what a reader waits on; the rest wait a frame.
  it("coalesces hits after the first into one snapshot per frame, and EOSE goes out at once", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "requestAnimationFrame", "cancelAnimationFrame"] });
    try {
      const { subject } = controllable();
      const snaps: SearchSnapshot[] = [];
      searchStream("jack", { tab: "people", pov: "nosfabrica" }, (s) => snaps.push(s));
      await vi.advanceTimersByTimeAsync(0);

      subject.next(frame(ev("e1", 0, "b".repeat(64))));
      expect(snaps.map((s) => s.hits.length)).toEqual([1]);

      subject.next(frame(ev("e2", 0, "c".repeat(64))));
      subject.next(frame(ev("e3", 0, "d".repeat(64))));
      subject.next(frame(ev("e4", 0, "e".repeat(64))));
      expect(snaps).toHaveLength(1);
      await vi.advanceTimersToNextFrame();
      expect(snaps.map((s) => s.hits.length)).toEqual([1, 4]);

      subject.next(frame(ev("e5", 0, "f".repeat(64))));
      subject.next(EOSE);
      expect(snaps.at(-1)).toMatchObject({ eose: true });
      expect(snaps.at(-1)!.hits).toHaveLength(5);
      // The frame that was waiting is superseded, not sent again.
      const sent = snaps.length;
      await vi.advanceTimersByTimeAsync(100);
      expect(snaps).toHaveLength(sent);
    } finally {
      vi.useRealTimers();
    }
  });

  it("lands a coalesced snapshot in a hidden tab, where no frame comes", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const raf = vi.spyOn(window, "requestAnimationFrame").mockImplementation(() => 1);
    try {
      const { subject } = controllable();
      const snaps: SearchSnapshot[] = [];
      searchStream("jack", { tab: "people", pov: "nosfabrica" }, (s) => snaps.push(s));
      await vi.advanceTimersByTimeAsync(0);
      subject.next(frame(ev("e1", 0, "b".repeat(64))));
      subject.next(frame(ev("e2", 0, "c".repeat(64))));
      expect(snaps).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(FRAME_FALLBACK_MS);
      expect(snaps.at(-1)!.hits).toHaveLength(2);
    } finally {
      raf.mockRestore();
      vi.useRealTimers();
    }
  });

  it("a cancelled stream drops the snapshot it had waiting for a frame", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "requestAnimationFrame", "cancelAnimationFrame"] });
    try {
      const { subject } = controllable();
      const snaps: SearchSnapshot[] = [];
      const cancel = searchStream("jack", { tab: "people", pov: "nosfabrica" }, (s) => snaps.push(s));
      await vi.advanceTimersByTimeAsync(0);
      subject.next(frame(ev("e1", 0, "b".repeat(64))));
      subject.next(frame(ev("e2", 0, "c".repeat(64))));
      cancel();
      await vi.advanceTimersByTimeAsync(100);
      expect(snaps).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });
});

// One submit on the Everything tab opened eight REQs — and the relay works a
// socket's REQs as a queue, so the slowest section held up the rest (probed
// 2026-09-16: 8 REQs 5,145ms vs one REQ carrying all eight filters 2,514ms,
// same 75 events). Streams that name the same group share one REQ.
// The typeahead guesses who you mean; the People section then asks the search
// the same question. What the search does not return is not a result.
describe("searchStream — a provisional seed", () => {
  const person = (id: string): SearchHit => ({
    event: { id, kind: 0, pubkey: id.padEnd(64, "0"), tags: [], content: "{}", created_at: 5, sig: "s" } as NostrEvent,
    author: null,
    rank: null,
  });

  it("keeps the ones the search returns and drops the ones it does not", async () => {
    const { subject } = controllable();
    const snaps: SearchSnapshot[] = [];
    searchStream(
      "vitor",
      { tab: "people", pov: "nosfabrica", seed: [person("guessed"), person("alsoGuessed")], provisionalSeed: true },
      (s) => snaps.push(s),
    );
    await tick();
    // Both show while the relay is still answering — that is the point of them.
    expect(snaps.at(-1)!.hits.map((h) => h.event.id)).toEqual(["guessed", "alsoGuessed"]);

    subject.next(frame(person("guessed").event));
    subject.next(frame(person("fromRelay").event));
    subject.next(EOSE);
    await tick();
    expect(
      snaps
        .at(-1)!
        .hits.map((h) => h.event.id)
        .sort(),
    ).toEqual(["fromRelay", "guessed"]);
  });

  // Seeded from Top, a tab's best matches would otherwise sit under everything the relay sent after them.
  it("puts a confirmed guess where the search put it, not under what came after it", async () => {
    const { subject } = controllable();
    const snaps: SearchSnapshot[] = [];
    searchStream(
      "vitor",
      { tab: "people", pov: "nosfabrica", seed: [person("b"), person("a")], provisionalSeed: true },
      (s) => snaps.push(s),
    );
    await tick();
    for (const id of ["a", "b", "c"]) subject.next(frame(person(id).event));
    subject.next(EOSE);
    await tick();
    expect(snaps.at(-1)!.hits.map((h) => h.event.id)).toEqual(["a", "b", "c"]);
  });

  // Top's rows can be a year older than the tab's own first page.
  it("turns the next page from the relay's answer, not from the guess", async () => {
    const { subject } = controllable();
    const note = (id: string, created_at: number) =>
      ({ id, kind: 1, pubkey: "a".repeat(64), tags: [], content: id, created_at, sig: "s" }) as NostrEvent;
    const handle = searchStream(
      "shoes sort:recent",
      {
        tab: "notes",
        pov: "nosfabrica",
        limit: 2,
        seed: [{ event: note("old", 100), author: null, rank: null }],
        provisionalSeed: true,
      },
      () => {},
    );
    await tick();
    subject.next(frame(note("a", 9000)));
    subject.next(frame(note("b", 8000)));
    subject.next(EOSE);
    await tick();
    handle.more();
    await tick();
    expect(asked(1)).toMatchObject({ until: 8000 });
  });

  // The first page's own socket gone, it is asked again whole on the search's (sideSocket).
  it("turns the page from the last it asked for, whatever older match a second asking brings", async () => {
    const { subject } = controllable();
    const note = (id: string, created_at: number) =>
      ({ id, kind: 1, pubkey: "a".repeat(64), tags: [], content: id, created_at, sig: "s" }) as NostrEvent;
    const snaps: SearchSnapshot[] = [];
    const handle = searchStream("shoes sort:recent", { tab: "notes", pov: "nosfabrica", limit: 3 }, (s) =>
      snaps.push(s),
    );
    await tick();
    const [a, b, c] = [note("a", 9000), note("b", 8000), note("c", 7000)];
    // Two of them came twice: asked again before the end. They count once.
    for (const event of [a, b, a, b, c]) subject.next(frame(event));
    subject.next(EOSE);
    for (const event of [note("new", 9500), a, b, c, note("months-older", 100)]) subject.next(frame(event));
    subject.next(EOSE);
    await vi.waitFor(() => expect(snaps.at(-1)!.hits.map((h) => h.event.id)).toEqual(["new", "a", "b", "c"]));
    handle.more();
    await tick();
    expect(asked(1)).toMatchObject({ until: 7000 });
  });

  it("leaves out what the relay sends past the limit, and turns the page from the last it asked for", async () => {
    const { subject } = controllable();
    const note = (id: string, created_at: number) =>
      ({ id, kind: 1, pubkey: "a".repeat(64), tags: [], content: id, created_at, sig: "s" }) as NostrEvent;
    const snaps: SearchSnapshot[] = [];
    const handle = searchStream("shoes sort:recent", { tab: "notes", pov: "nosfabrica", limit: 2 }, (s) =>
      snaps.push(s),
    );
    await tick();
    for (const event of [note("a", 9000), note("b", 8000), note("months-older", 100)]) subject.next(frame(event));
    subject.next(EOSE);
    await tick();
    expect(snaps.at(-1)!.hits.map((h) => h.event.id)).toEqual(["a", "b"]);
    handle.more();
    await tick();
    expect(asked(1)).toMatchObject({ until: 8000 });
  });

  it("a page made up of its guesses is not the end", async () => {
    const { subject } = controllable();
    const snaps: SearchSnapshot[] = [];
    const seed = [person("a"), person("b")];
    searchStream("vitor", { tab: "people", pov: "nosfabrica", limit: 2, seed, provisionalSeed: true }, (s) =>
      snaps.push(s),
    );
    await tick();
    for (const h of seed) subject.next(frame(h.event));
    subject.next(EOSE);
    await tick();
    expect(snaps.at(-1)).toMatchObject({ eose: true, exhausted: false });
  });

  it("leaves an ordinary seed alone — a remembered page is an answer, not a guess", async () => {
    const { subject } = controllable();
    const snaps: SearchSnapshot[] = [];
    searchStream("vitor", { tab: "people", pov: "nosfabrica", seed: [person("remembered")] }, (s) => snaps.push(s));
    await tick();
    subject.next(frame(person("fresh").event));
    subject.next(EOSE);
    await tick();
    expect(
      snaps
        .at(-1)!
        .hits.map((h) => h.event.id)
        .sort(),
    ).toEqual(["fresh", "remembered"]);
  });
});

describe("searchStream — a seed that is still the answer", () => {
  const post = (id: string, created_at: number): SearchHit => ({
    event: { id, kind: 1, pubkey: "a".repeat(64), tags: [], content: id, created_at, sig: "s" } as NostrEvent,
    author: null,
    rank: null,
  });

  it("shows it as answered, asks only for what is newer, puts that on top, and still turns the page", async () => {
    const { subject } = controllable();
    const snaps: SearchSnapshot[] = [];
    const handle = searchStream(
      "bitcoin sort:recent",
      { tab: "notes", pov: "nosfabrica", limit: 2, seed: [post("n2", 20), post("n1", 10)], seedIsAnswer: true },
      (s) => snaps.push(s),
    );
    expect(snaps[0]).toMatchObject({ eose: true });
    await tick();
    expect(asked()).toMatchObject({ since: 20 });
    subject.next(frame(post("n3", 30).event));
    subject.next(EOSE);
    await tick();
    expect(snaps.at(-1)).toMatchObject({ eose: true, exhausted: false });
    expect(snaps.at(-1)!.hits.map((h) => h.event.id)).toEqual(["n3", "n2", "n1"]);
    handle.more();
    await tick();
    expect(asked(1)).toMatchObject({ until: 10 });
    expect(asked(1).since).toBeUndefined();
  });

  // Ranked by match, what is newer than the newest held is a weaker match, not a missing one.
  it("leaves a best-match answer standing, asks nothing, and still turns its page", async () => {
    const { subject } = controllable();
    const snaps: SearchSnapshot[] = [];
    const handle = searchStream(
      "bitcoin",
      { tab: "articles", pov: "nosfabrica", limit: 2, seed: [post("best", 10), post("next", 20)], seedIsAnswer: true },
      (s) => snaps.push(s),
    );
    await tick();
    expect(reqMock).not.toHaveBeenCalled();
    expect(snaps.at(-1)).toMatchObject({ eose: true, exhausted: false });
    expect(snaps.at(-1)!.hits.map((h) => h.event.id)).toEqual(["best", "next"]);
    handle.more();
    await tick();
    expect(asked()).toMatchObject({ limit: 4 });
    for (const [id, at] of [
      ["best", 10],
      ["next", 20],
      ["third", 5],
    ] as const)
      subject.next(frame({ ...post(id, at).event, kind: 30023, tags: [["d", id]] }));
    subject.next(EOSE);
    await tick();
    expect(snaps.at(-1)!.hits.map((h) => h.event.id)).toContain("third");
  });

  it("offers no further page where the relay had none", async () => {
    controllable();
    const snaps: SearchSnapshot[] = [];
    const seed = [post("n2", 20)];
    const handle = searchStream(
      "bitcoin",
      { tab: "articles", pov: "nosfabrica", limit: 1, seed, seedIsAnswer: true, seedIsWhole: true },
      (s) => snaps.push(s),
    );
    await tick();
    handle.more();
    await tick();
    expect(snaps.every((s) => s.exhausted)).toBe(true);
    expect(reqMock).not.toHaveBeenCalled();
  });

  it("keeps what matches later out of a best-match page, and lets it into a newest-first one", async () => {
    for (const [query, shown] of [
      ["bitcoin", ["n1"]],
      ["bitcoin sort:recent", ["late", "n1"]],
    ] as const) {
      const { subject } = controllable();
      const snaps: SearchSnapshot[] = [];
      searchStream(query, { tab: "notes", pov: "nosfabrica", limit: 2 }, (s) => snaps.push(s));
      await tick();
      subject.next(frame(post("n1", 10).event));
      subject.next(EOSE);
      subject.next(frame(post("late", 99).event));
      await new Promise((r) => setTimeout(r, 300));
      expect(snaps.at(-1)!.hits.map((h) => h.event.id)).toEqual(shown);
    }
  });

  it("with nothing remembered asks in full", async () => {
    controllable();
    const snaps: SearchSnapshot[] = [];
    searchStream("bitcoin", { tab: "notes", pov: "nosfabrica", seed: [], seedIsAnswer: true }, (s) => snaps.push(s));
    await tick();
    expect(asked().since).toBeUndefined();
    expect(snaps.at(-1)?.eose ?? false).toBe(false);
  });
});

describe("searchStream — grouped", () => {
  const note = (id: string, created_at = 1): NostrEvent =>
    ({ id, kind: 1, pubkey: "a".repeat(64), tags: [], content: id, created_at, sig: "s" }) as NostrEvent;
  /** Microtasks plus the batching window the group waits out. */
  const settle = async () => {
    await tick();
    await new Promise((r) => setTimeout(r, 1));
    await tick();
  };

  it("opens one REQ carrying a filter per member", async () => {
    controllable();
    searchStream("bitcoin sort:recent", { tab: "notes", pov: "nosfabrica", limit: 10, group: "search-top" }, () => {});
    searchStream("bitcoin", { tab: "people", pov: "nosfabrica", limit: 8, group: "search-top" }, () => {});
    await settle();

    expect(reqMock).toHaveBeenCalledTimes(1);
    const filters = reqMock.mock.calls[0][0] as { kinds?: number[]; search: string; limit: number }[];
    expect(filters).toHaveLength(2);
    expect(filters[0].kinds).toEqual(TAB_KINDS.notes);
    expect(filters[0].search).toBe(`bitcoin sort:recent observer:${HOUSE}`);
    expect(filters[0].limit).toBe(10);
    expect(filters[1].kinds).toEqual([0]);
    expect(filters[1].search).toBe(`bitcoin observer:${HOUSE}`);
    expect(filters[1].limit).toBe(8);
  });

  /**
   * Everything is one request with a filter per section, each routed by kind.
   * A typed kind must narrow each section, not replace its kinds — or Latest,
   * Happening and Media all ask for specs and every section fills with them
   * (seen live, 2026-09-22). A section left with no kinds asks nothing and
   * finishes empty.
   */
  it("on Everything, a typed kind narrows each section, and empties the ones it doesn't fit", async () => {
    controllable();
    const notes: SearchSnapshot[] = [];

    searchStream("dvm spec:", { tab: "notes", pov: "nosfabrica", limit: 10, group: "search-top" }, (s) =>
      notes.push(s),
    );
    searchStream("dvm spec:", { tab: "articles", pov: "nosfabrica", limit: 5, group: "search-top" }, () => {});
    await settle();

    const filters = reqMock.mock.calls[0][0] as { kinds?: number[] }[];
    expect(filters.map((f) => f.kinds)).toEqual([[30817]]); // Articles alone asked
    expect(notes.at(-1)).toMatchObject({ hits: [], eose: true });
  });

  it("gives each member only the events its filter asked for, and settles them together", async () => {
    const { subject } = controllable();
    const notes: SearchSnapshot[] = [];
    const people: SearchSnapshot[] = [];
    searchStream("bitcoin sort:recent", { tab: "notes", pov: "nosfabrica", limit: 10, group: "search-top" }, (s) =>
      notes.push(s),
    );
    searchStream("bitcoin", { tab: "people", pov: "nosfabrica", limit: 8, group: "search-top" }, (s) => people.push(s));
    await settle();

    subject.next(frame(ev("p1", 0, "b".repeat(64), JSON.stringify({ name: "jack" }))));
    subject.next(frame(note("n1")));
    await settle();
    expect(notes.at(-1)!.hits.map((h) => h.event.id)).toEqual(["n1"]);
    expect(people.at(-1)!.hits.map((h) => h.event.id)).toEqual(["p1"]);

    subject.next(EOSE);
    await settle();
    expect(notes.at(-1)!.eose).toBe(true);
    expect(people.at(-1)!.eose).toBe(true);
  });

  it("keeps the others streaming when one member goes, and tears the REQ down with the last", async () => {
    const { subject, torndown } = controllable();
    const notes: SearchSnapshot[] = [];
    const people: SearchSnapshot[] = [];
    const stopNotes = searchStream(
      "bitcoin sort:recent",
      { tab: "notes", pov: "nosfabrica", limit: 10, group: "search-top" },
      (s) => notes.push(s),
    );
    const stopPeople = searchStream(
      "bitcoin",
      { tab: "people", pov: "nosfabrica", limit: 8, group: "search-top" },
      (s) => people.push(s),
    );
    await settle();

    stopNotes();
    const seenByNotes = notes.length;
    subject.next(frame(note("n2")));
    subject.next(frame(ev("p2", 0, "c".repeat(64))));
    await settle();
    expect(notes).toHaveLength(seenByNotes);
    expect(people.at(-1)!.hits.map((h) => h.event.id)).toEqual(["p2"]);
    expect(torndown.count).toBe(0);

    stopPeople();
    expect(torndown.count).toBe(1);
  });

  it("tells every member when the shared REQ fails", async () => {
    const { subject } = controllable();
    const notes: SearchSnapshot[] = [];
    const people: SearchSnapshot[] = [];
    searchStream("bitcoin sort:recent", { tab: "notes", pov: "nosfabrica", limit: 10, group: "search-top" }, (s) =>
      notes.push(s),
    );
    searchStream("bitcoin", { tab: "people", pov: "nosfabrica", limit: 8, group: "search-top" }, (s) => people.push(s));
    await settle();

    subject.error(new Error("socket gone"));
    await settle();
    expect(notes.at(-1)!.error).toBeTruthy();
    expect(people.at(-1)!.error).toBeTruthy();
  });

  it("does not let two members of a group ask for the same kind — the second gets its own REQ", async () => {
    controllable();
    searchStream("bitcoin", { tab: "notes", pov: "nosfabrica", group: "search-top" }, () => {});
    searchStream("bitcoin", { tab: "people", pov: "nosfabrica", group: "search-top" }, () => {});
    // A second notes stream would be handed the first one's events by the
    // kind routing, so it is put on a REQ of its own instead.
    searchStream("nostr", { tab: "notes", pov: "nosfabrica", group: "search-top" }, () => {});
    await settle();

    expect(reqMock).toHaveBeenCalledTimes(2);
    const shared = reqMock.mock.calls[0][0] as { kinds?: number[] }[];
    expect(shared.map((f) => f.kinds)).toEqual([TAB_KINDS.notes, [0]]);
    const alone = reqMock.mock.calls[1][0] as { kinds?: number[] }[];
    expect(alone).toHaveLength(1);
    expect(alone[0].kinds).toEqual(TAB_KINDS.notes);
  });

  // The page's people are alone on the search's own socket, so nothing is in front of them.
  it("asks a group on the side socket, a lone stream on the search's own, and gives the lease back", async () => {
    controllable();
    const beside = vi.fn(() => new Observable<ReqFrame>());
    leaseMock.mockImplementationOnce(() => ({
      relay: { count: countMock, req: beside, connected: true, lastMessageAt: Date.now() },
      release: () => leaseReleaseMock(),
    }));
    searchStream("bitcoin", { tab: "people", pov: "nosfabrica" }, () => {});
    const stop = searchStream("bitcoin", { tab: "notes", pov: "nosfabrica", group: "search-top" }, () => {});
    await settle();
    expect(reqMock).toHaveBeenCalledTimes(1);
    expect(asked().kinds).toEqual([0]);
    expect(beside).toHaveBeenCalledTimes(1);
    stop();
    expect(leaseReleaseMock).toHaveBeenCalledTimes(1);
  });

  it("sends a stream that yields after what the same turn asked, and not at all once cancelled", async () => {
    controllable();
    searchStream("#bitcoin", { tab: "notes", pov: "nosfabrica", yields: true }, () => {});
    searchStream("#nostr", { tab: "notes", pov: "nosfabrica", yields: true }, () => {})();
    searchStream("bitcoin", { tab: "people", pov: "nosfabrica" }, () => {});
    await settle();
    expect(reqMock).toHaveBeenCalledTimes(2);
    expect(asked(0).kinds).toEqual([0]);
    expect(asked(1)["#t"]).toContain("bitcoin");
  });

  it("leaves a kindless stream out of the group — it would swallow every event", async () => {
    controllable();
    searchStream("bitcoin", { tab: "notes", pov: "nosfabrica", group: "search-top" }, () => {});
    searchStream("bitcoin", { tab: "top", pov: "nosfabrica", group: "search-top" }, () => {});
    await settle();
    expect(reqMock).toHaveBeenCalledTimes(2);
    expect((reqMock.mock.calls[0][0] as unknown[]).length ?? 1).toBe(1);
  });

  it("leaves an ungrouped stream on its own REQ", async () => {
    controllable();
    searchStream("bitcoin", { tab: "notes", pov: "nosfabrica", group: "search-top" }, () => {});
    searchStream("bitcoin", { tab: "people", pov: "nosfabrica" }, () => {});
    await settle();
    expect(reqMock).toHaveBeenCalledTimes(2);
  });
});

// Benjamin (2026-09-09): "right now search pages are getting capped" — one
// page of a hundred and a wall. Probed the relay the same day: with
// sort:recent a second REQ with `until` at the oldest seen returns the next
// hundred older, no overlap — time is the cursor. The handle's `more` turns
// that page.
describe("searchStream — more", () => {
  /** One controllable subject per REQ, in the order the stream opens them. */
  function pages(n: number) {
    const subjects = Array.from({ length: n }, () => new Subject<ReqFrame>());
    reqMock.mockImplementation(() => {
      const idx = reqMock.mock.calls.length - 1;
      return new Observable<ReqFrame>((subscriber) => {
        const inner = subjects[idx].subscribe(subscriber);
        return () => inner.unsubscribe();
      });
    });
    return subjects;
  }
  const note = (id: string, created_at: number): NostrEvent =>
    ({ id, kind: 1, pubkey: "a".repeat(64), tags: [], content: id, created_at, sig: "s" }) as NostrEvent;

  it("asked for more, a recent-sorted stream requests the page older than what it has and appends it", async () => {
    const [first, second] = pages(2);
    const snaps: SearchSnapshot[] = [];
    const handle = searchStream("sort:recent", { tab: "notes", pov: "nosfabrica", limit: 3 }, (s) => snaps.push(s));
    await tick();
    first.next(frame(note("n1", 3000)));
    first.next(frame(note("n2", 2000)));
    first.next(frame(note("n3", 1000)));
    first.next(EOSE);
    await tick();
    expect(snaps.at(-1)!.eose).toBe(true);

    handle.more();
    await tick();
    expect(reqMock).toHaveBeenCalledTimes(2);
    const page2 = asked(1) as { until?: number; limit: number; search: string; kinds?: number[] };
    expect(page2.until).toBe(1000);
    expect(page2.limit).toBe(3);
    expect(page2.search).toBe((asked() as { search: string }).search);
    expect(page2.kinds).toEqual((asked() as { kinds?: number[] }).kinds);

    second.next(frame(note("n3", 1000))); // the boundary second comes back — once
    second.next(frame(note("n4", 900)));
    second.next(frame(note("n5", 800)));
    second.next(EOSE);
    await tick();
    const last = snaps.at(-1)!;
    expect(last.hits.map((h) => h.event.id)).toEqual(["n1", "n2", "n3", "n4", "n5"]);
    expect(last.eose).toBe(true);
    handle();
  });

  it("a short page is the last: the stream says so, and a further more() opens nothing", async () => {
    const [first, second] = pages(3);
    const snaps: SearchSnapshot[] = [];
    const handle = searchStream("sort:recent", { tab: "notes", pov: "nosfabrica", limit: 3 }, (s) => snaps.push(s));
    await tick();
    first.next(frame(note("n1", 3000)));
    first.next(frame(note("n2", 2000)));
    first.next(frame(note("n3", 1000)));
    first.next(EOSE);
    await tick();
    expect(snaps.at(-1)!.exhausted).toBe(false);
    handle.more();
    await tick();
    expect(snaps.at(-1)!.loadingMore).toBe(true);
    second.next(frame(note("n4", 900)));
    second.next(EOSE);
    await tick();
    expect(snaps.at(-1)!.hits).toHaveLength(4);
    expect(snaps.at(-1)!.loadingMore).toBe(false);
    expect(snaps.at(-1)!.exhausted).toBe(true);
    handle.more();
    await tick();
    expect(reqMock).toHaveBeenCalledTimes(2);
    handle();
  });

  // Best match has no time cursor: the relay's ranking is stable as the
  // limit grows (200 is the 100 plus a tail), so more is a bigger ask and
  // only the tail is new.
  it("a best-match stream asks again with a bigger page and keeps only the tail it had not seen", async () => {
    const [first, second] = pages(2);
    const snaps: SearchSnapshot[] = [];
    const handle = searchStream("bitcoin", { tab: "notes", pov: "nosfabrica", limit: 3 }, (s) => snaps.push(s));
    await tick();
    for (const [id, at] of [
      ["r1", 5],
      ["r2", 9],
      ["r3", 2],
    ] as const)
      first.next(frame(note(id, at)));
    first.next(EOSE);
    await tick();
    handle.more();
    await tick();
    const page2 = asked(1) as { until?: number; limit: number };
    expect(page2.until).toBeUndefined();
    expect(page2.limit).toBe(6);
    for (const [id, at] of [
      ["r1", 5],
      ["r2", 9],
      ["r3", 2],
      ["r4", 7],
      ["r5", 1],
    ] as const)
      second.next(frame(note(id, at)));
    second.next(EOSE);
    await tick();
    expect(snaps.at(-1)!.hits.map((h) => h.event.id)).toEqual(["r1", "r2", "r3", "r4", "r5"]);
    expect(snaps.at(-1)!.exhausted).toBe(true);
    handle();
  });

  // Probed 2026-09-09: the relay sends MORE than `limit` (asked 600, got
  // 1003; asked 2000, got 2469). A bigger ask each page would pull thousands
  // on a long scroll, so best match stops asking past a ceiling — and the
  // page never reads as short, so "nothing new" is the end.
  it("best match stops turning pages past a ceiling, without a request", async () => {
    const [first] = pages(2);
    const snaps: SearchSnapshot[] = [];
    const handle = searchStream("bitcoin", { tab: "notes", pov: "nosfabrica", limit: 350 }, (s) => snaps.push(s));
    await tick();
    for (let i = 0; i < 350; i++) first.next(frame(note(`b${i}`, 10_000 - i)));
    first.next(EOSE);
    await tick();
    expect(snaps.at(-1)!.exhausted).toBe(false);
    handle.more(); // would ask for 700
    await tick();
    expect(reqMock).toHaveBeenCalledTimes(1);
    expect(snaps.at(-1)!.exhausted).toBe(true);
    expect(snaps.at(-1)!.loadingMore).toBe(false);
    handle();
  });

  it("a relay that sends more than asked still ends the paging when nothing new arrives", async () => {
    const [first, second] = pages(2);
    const snaps: SearchSnapshot[] = [];
    const handle = searchStream("bitcoin", { tab: "notes", pov: "nosfabrica", limit: 2 }, (s) => snaps.push(s));
    await tick();
    for (const id of ["a1", "a2", "a3"]) first.next(frame(note(id, 5))); // three for a limit of two
    first.next(EOSE);
    await tick();
    expect(snaps.at(-1)!.exhausted).toBe(false);
    handle.more();
    await tick();
    for (const id of ["a1", "a2", "a3", "a2", "a1"]) second.next(frame(note(id, 5))); // five, nothing new
    second.next(EOSE);
    await tick();
    expect(snaps.at(-1)!.hits).toHaveLength(3);
    expect(snaps.at(-1)!.exhausted).toBe(true);
    handle();
  });
});

// Benjamin (2026-09-09), over mar's scoped Live tab: "this user has
// replays, but when I search by that user I'm not seeing any under Live".
// A NIP-53 stream is published by the streaming platform's key with the
// streamer as its `p` host, so "mar's streams" are the ones she HOSTS —
// probed: 161 ended streams under her own key, none with a recording; 300
// under the platform's, 67 with replays. A person scope on the Live tab
// asks by host.
// Opening a result and coming back used to restart the search at page one
// (2026-09-09): a reader ten pages deep landed at the top with nothing
// below. A stream can be seeded with the pages a previous life had — they
// show at once, the first page refreshes in front of them, and the next
// page turns from the seed's end.
describe("searchStream — seeded from a previous life", () => {
  function pages(n: number) {
    const subjects = Array.from({ length: n }, () => new Subject<ReqFrame>());
    reqMock.mockImplementation(() => {
      const idx = reqMock.mock.calls.length - 1;
      return new Observable<ReqFrame>((subscriber) => {
        const inner = subjects[idx].subscribe(subscriber);
        return () => inner.unsubscribe();
      });
    });
    return subjects;
  }
  const note = (id: string, created_at: number): NostrEvent =>
    ({ id, kind: 1, pubkey: "a".repeat(64), tags: [], content: id, created_at, sig: "s" }) as NostrEvent;
  const hit = (id: string, created_at: number): SearchHit => ({
    event: note(id, created_at),
    author: null,
    rank: null,
  });

  it("shows the seed at once, refreshes the first page in front of it, and turns the next page from its end", async () => {
    const [first, second] = pages(2);
    const snaps: SearchSnapshot[] = [];
    const seed = [hit("n1", 3000), hit("n2", 2000), hit("n3", 1000)];
    const handle = searchStream("sort:recent", { tab: "notes", pov: "nosfabrica", limit: 3, seed }, (s) =>
      snaps.push(s),
    );
    expect(snaps.at(-1)!.hits.map((h) => h.event.id)).toEqual(["n1", "n2", "n3"]);
    expect(snaps.at(-1)!.eose).toBe(false);
    await tick();
    first.next(frame(note("n0", 4000)));
    first.next(frame(note("n1", 3000)));
    first.next(frame(note("n2", 2000)));
    first.next(EOSE);
    await tick();
    expect(snaps.at(-1)!.hits.map((h) => h.event.id)).toEqual(["n0", "n1", "n2", "n3"]);
    expect(snaps.at(-1)!.eose).toBe(true);
    handle.more();
    await tick();
    expect((asked(1) as { until?: number }).until).toBe(1000);
    second.next(frame(note("n4", 900)));
    second.next(EOSE);
    await tick();
    expect(snaps.at(-1)!.hits.map((h) => h.event.id)).toEqual(["n0", "n1", "n2", "n3", "n4"]);
    handle();
  });
});

describe("searchStream — a person's live streams", () => {
  const MAR = "c7acabf1fed201a53185e4dc5e0c6bae2bc5db19d73abf840535f305d8f05180";
  const MAR_NPUB = "npub1c7k2hu076gq62vv9unw9urrt4c4utkce6uatlpq9xhestk8s2xqql8qh4c";

  it("a person scope on the Live tab asks the relay for streams they host, not streams they authored", async () => {
    controllable();
    searchStream(`from:${MAR_NPUB} sort:recent`, { tab: "live", pov: "nosfabrica" }, () => {});
    await tick();
    const filter = asked() as { kinds?: number[]; authors?: string[]; "#p"?: string[] };
    expect(filter.kinds).toEqual([30311, 30312, 30313]);
    expect(filter["#p"]).toEqual([MAR]);
    expect(filter.authors).toBeUndefined();
  });

  // `#p` matches any role. A stream she hosted is hers; one where she was a
  // guest speaker belongs to whoever hosted it.
  it("keeps the streams they host and drops the ones they only spoke on", async () => {
    const { subject } = controllable();
    const snaps: SearchSnapshot[] = [];
    searchStream(`from:${MAR_NPUB} sort:recent`, { tab: "live", pov: "nosfabrica" }, (s) => snaps.push(s));
    await tick();
    const stream = (id: string, role: string | null) =>
      ({
        id,
        kind: 30311,
        pubkey: "d".repeat(64),
        tags: [["d", id], ["status", "ended"], role === null ? ["p", MAR] : ["p", MAR, "", role]],
        content: "",
        created_at: 10,
        sig: "s",
      }) as NostrEvent;
    subject.next(frame(stream("hosted", "host")));
    subject.next(frame(stream("unroled", null)));
    subject.next(frame(stream("guest", "speaker")));
    subject.next(EOSE);
    await tick();
    expect(snaps.at(-1)!.hits.map((h) => h.event.id)).toEqual(["hosted", "unroled"]);
  });
});

// A dead relay used to be an eternal skeleton: the request errored into an
// uncaught rxjs throw, or hung, and the snapshot never changed. Now the
// stream says so, and tells the server-status store when the socket is the
// reason (2026-09-09: the sorry page).
describe("searchStream — when the relay fails", () => {
  beforeEach(() => {
    relayState.connected = true;
    relayState.ready = true;
    relayState.lastMessageAt = Date.now();
  });

  it("a request that errors while the socket is down says so and tells the store; a rate limit is a friendly line and nothing more", async () => {
    const { RelayClosedError } = await import("applesauce-relay");
    const { subject } = controllable();
    const snaps: SearchSnapshot[] = [];
    relayState.connected = false;
    searchStream("bitcoin", { tab: "notes", pov: "nosfabrica" }, (s) => snaps.push(s));
    await tick();
    subject.error(new Event("error"));
    await tick();
    expect(snaps.at(-1)!.error).toMatch(/running behind/i);
    expect(reportSearchFailureMock).toHaveBeenCalledTimes(1);

    reportSearchFailureMock.mockClear();
    relayState.connected = true;
    const second = controllable();
    const snaps2: SearchSnapshot[] = [];
    searchStream("bitcoin", { tab: "notes", pov: "nosfabrica" }, (s) => snaps2.push(s));
    await tick();
    second.subject.error(new RelayClosedError("rate-limited: too many concurrent subscriptions (max 50)"));
    await tick();
    expect(snaps2.at(-1)!.error).toMatch(/too many searches/i);
    expect(reportSearchFailureMock).not.toHaveBeenCalled();
  });

  it("a search the server behind the relay couldn't run says so in plain words, never with the server's own", async () => {
    const { RelayClosedError } = await import("applesauce-relay");
    const broken = 'error: vespa search 503: {"root":{"errors":[{"code":10,"summary":"Backend communication error"}]}}';
    relayState.connected = true;
    for (const fails of [
      (s: Subject<unknown>) => s.error(new RelayClosedError(broken)),
      (s: Subject<unknown>) => s.next({ type: "CLOSED", from: "wss://x", id: "s", reason: broken }),
    ]) {
      const { subject } = controllable();
      const snaps: SearchSnapshot[] = [];
      searchStream("bitcoin", { tab: "notes", pov: "nosfabrica" }, (s) => snaps.push(s));
      await tick();
      fails(subject as unknown as Subject<unknown>);
      await tick();
      expect(snaps.at(-1)).toMatchObject({ error: "Search is running behind.", down: true });
    }
    // The socket is fine, and other things are read through it.
    expect(reportSearchFailureMock).not.toHaveBeenCalled();
  });

  it("a refusal that isn't the server's failure isn't called one", async () => {
    const { RelayClosedError } = await import("applesauce-relay");
    const { subject } = controllable();
    const snaps: SearchSnapshot[] = [];
    relayState.connected = true;
    searchStream("bitcoin", { tab: "notes", pov: "nosfabrica" }, (s) => snaps.push(s));
    await tick();
    subject.error(new RelayClosedError("blocked: not here"));
    await tick();
    expect(snaps.at(-1)!.error).toContain("blocked: not here");
    expect(snaps.at(-1)!.down).toBeFalsy();
  });

  it("a request nothing answers for ten seconds while the socket is down tells the store", async () => {
    vi.useFakeTimers();
    try {
      controllable();
      const snaps: SearchSnapshot[] = [];
      relayState.connected = false;
      relayState.ready = false;
      const handle = searchStream("bitcoin", { tab: "notes", pov: "nosfabrica" }, (s) => snaps.push(s));
      await vi.advanceTimersByTimeAsync(0);
      expect(reportSearchFailureMock).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(10_000);
      expect(reportSearchFailureMock).toHaveBeenCalledTimes(1);
      expect(snaps.at(-1)!.error).toMatch(/running behind/i);
      handle();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("browse mode — no keyword at all", () => {
  // Benjamin's ask: "what if they just want to see all the live events?"
  // A keyword can only NARROW. An empty query with a kinds set is a valid
  // browse — the lens still rides the search field (probed live: 8 streams
  // in 423ms).
  it("streams a vertical with no text — just the lens on the wire", async () => {
    controllable();
    searchStream("", { tab: "live", pov: "nosfabrica" }, () => {});
    await tick();
    const filter = asked() as { kinds?: number[]; search: string };
    expect(filter.kinds).toEqual(TAB_KINDS.live);
    expect(filter.search).toBe(`observer:${HOUSE}`);
  });
});

describe("token lifting", () => {
  // The relay never sees from:/to:/#tag/since:/until:/group:/label:/the NIP-73
  // scopes — they become NIP-01 filter fields (probed: sending them through
  // matches nothing). A tag asks more than one question, so what goes on the
  // wire is a union ORed in one subscription, exactly as the relay's own
  // operator page builds it.
  it("lifts from: into the authors field before the wire", async () => {
    controllable();
    const alice = "a".repeat(64);
    searchStream(`gm from:${alice}`, { tab: "notes", pov: "nosfabrica" }, () => {});
    await tick();
    const filter = asked();
    expect(filter.authors).toEqual([alice]);
    expect(filter.search).toBe(`gm observer:${HOUSE}`);
  });

  it("a #tag asks #t, #l and the NIP-22 comments written on it, every casing", async () => {
    controllable();
    searchStream("gm #Nostr", { tab: "notes", pov: "nosfabrica" }, () => {});
    await tick();
    const union = askedFilters();
    expect(union.map((f) => Object.keys(f).find((k) => k.startsWith("#")))).toEqual(["#t", "#l", "#I", "#i"]);
    // Normalised to lowercase first, then asked in every casing the store may hold.
    expect(union[0]["#t"]).toEqual(["nostr", "Nostr", "NOSTR"]);
    // The words, the lens and the tab ride every filter of the union.
    for (const f of union) expect(f.search).toBe(`gm observer:${HOUSE}`);
  });

  it("a group: asks #h, and does not drag the group's metadata into the results", async () => {
    controllable();
    searchStream("group:abc", { tab: "notes", pov: "nosfabrica" }, () => {});
    await tick();
    const union = askedFilters();
    expect(union).toHaveLength(1);
    expect(union[0]["#h"]).toEqual(["abc"]);
  });

  it("a NIP-73 scope asks the comments written on that thing, in every spelling", async () => {
    controllable();
    searchStream("isbn:978-0593330005", { tab: "notes", pov: "nosfabrica" }, () => {});
    await tick();
    const union = askedFilters();
    expect(union.every((f) => (f.kinds as number[])[0] === 1111)).toBe(true);
    expect(union[0]["#I"]).toEqual(["isbn:9780593330005", "isbn:978-0593330005"]);
  });

  it("a to: pointer becomes the #e question about that event", async () => {
    controllable();
    const note = nip19.noteEncode("b".repeat(64));
    searchStream(`to:${note}`, { tab: "notes", pov: "nosfabrica" }, () => {});
    await tick();
    expect(asked()["#e"]).toEqual(["b".repeat(64)]);
  });
});

// The Media tab's two chips that change the request (lib/mediaFacet). A chosen chip is a token
// in the query, so what is tested here is what the query the chip writes puts on the wire.
describe("the Media tab's Videos and Classic Vines", () => {
  const alice = "a".repeat(64);

  it("Videos asks the four video kinds and nothing else", async () => {
    controllable();
    expect(withMediaFacet("", "videos")).toBe("kind:video");
    searchStream(withMediaFacet("", "videos"), { tab: "media", pov: "nosfabrica" }, () => {});
    await tick();
    expect(askedFilters()).toHaveLength(1);
    expect(asked().kinds).toEqual([21, 22, 34235, 34236]);
    expect(asked().search).toBe(`observer:${HOUSE}`);
    expect(asked().limit).toBe(100);
  });

  it("Videos keeps a text query and from:", async () => {
    controllable();
    searchStream(withMediaFacet(`skate from:${alice}`, "videos"), { tab: "media", pov: "nosfabrica" }, () => {});
    await tick();
    expect(asked()).toMatchObject({
      kinds: [21, 22, 34235, 34236],
      authors: [alice],
      search: `skate observer:${HOUSE}`,
    });
  });

  // `kind:video` is the four numeric kinds said in one token, wherever it is typed: a tab that
  // holds no videos asks nothing for either spelling, and a tab with no kinds of its own asks
  // exactly those four.
  it("off the Media tab, `kind:video` asks what the four numeric kinds ask", async () => {
    const NUMERIC = "kind:21 kind:22 kind:34235 kind:34236";
    for (const tab of ["notes", "articles"] as const) {
      for (const typed of ["kind:video", NUMERIC]) {
        reqMock.mockClear();
        controllable();
        const snaps: SearchSnapshot[] = [];
        searchStream(`dog ${typed}`, { tab, pov: "nosfabrica" }, (s) => snaps.push(s));
        await tick();
        expect(reqMock).not.toHaveBeenCalled();
        expect(snaps.at(-1)).toMatchObject({ hits: [], eose: true, exhausted: true });
      }
    }
    const askedOnAll: Record<string, unknown>[][] = [];
    for (const typed of ["kind:video", NUMERIC]) {
      reqMock.mockClear();
      controllable();
      searchStream(`dog ${typed}`, { tab: "all", pov: "nosfabrica" }, () => {});
      await tick();
      askedOnAll.push(askedFilters());
    }
    expect(askedOnAll[0]).toEqual([{ kinds: [21, 22, 34235, 34236], search: `dog observer:${HOUSE}`, limit: 100 }]);
    expect(askedOnAll[1]).toEqual(askedOnAll[0]);
  });

  it("a sentence with the word video in it is searched as its words, on every kind the tab holds", async () => {
    controllable();
    searchStream("Video: Bitcoin explained", { tab: "notes", pov: "nosfabrica" }, () => {});
    await tick();
    expect(asked().kinds).toEqual(TAB_KINDS.notes);
    expect(asked().search).toBe(`Video: Bitcoin explained observer:${HOUSE}`);
  });

  // Probed on the search relay (2026-10-12): a restored Vine carries `["l","vine-archive",…]`
  // and never a `t` of that word, so the hashtag's own `#t` filter finds none of them and its `#l` filter
  // is a side question at a quarter of the page.
  it("Classic Vines asks kind 34236 by the archive's label, a whole page of them", async () => {
    controllable();
    searchStream(withMediaFacet("", "vines"), { tab: "media", pov: "nosfabrica" }, () => {});
    await tick();
    expect(askedFilters()).toHaveLength(1);
    expect(asked()).toEqual({
      kinds: [34236],
      "#l": ["vine-archive"],
      search: `observer:${HOUSE}`,
      limit: 100,
    });
  });

  it("Classic Vines keeps a text query and from:", async () => {
    controllable();
    searchStream(withMediaFacet(`cats from:${alice}`, "vines"), { tab: "media", pov: "nosfabrica" }, () => {});
    await tick();
    expect(askedFilters()).toHaveLength(1);
    expect(asked()).toEqual({
      kinds: [34236],
      "#l": ["vine-archive"],
      authors: [alice],
      search: `cats observer:${HOUSE}`,
      limit: 100,
    });
  });

  it("with another hashtag beside it, asks for Vines on that topic and nothing that is not a Vine", async () => {
    controllable();
    searchStream("#funny #vine-archive", { tab: "media", pov: "nosfabrica" }, () => {});
    await tick();
    const filters = askedFilters();
    expect(filters).toHaveLength(1);
    expect(filters[0]).toMatchObject({ kinds: [34236], "#l": ["vine-archive"], "#t": ["funny", "Funny", "FUNNY"] });
  });

  it("a typed kind that no Vine is asks nothing", async () => {
    controllable();
    const snaps: SearchSnapshot[] = [];
    searchStream("#vine-archive kind:21", { tab: "media", pov: "nosfabrica" }, (s) => snaps.push(s));
    await tick();
    expect(reqMock).not.toHaveBeenCalled();
    expect(snaps.at(-1)).toMatchObject({ hits: [], eose: true, exhausted: true });
  });

  // Typed kinds are a union. `kind:20` beside the Videos chip's token asks for pictures and
  // videos: the page is not videos alone, so the chip reads unpressed (lib/mediaFacet).
  it("a typed `kind:20` beside `kind:video` asks for pictures and videos", async () => {
    controllable();
    searchStream("dog kind:20 kind:video", { tab: "media", pov: "nosfabrica" }, () => {});
    await tick();
    expect(askedFilters()).toHaveLength(1);
    expect(asked().kinds).toEqual([20, 21, 22, 34235, 34236]);
  });

  // `label:` asks for NIP-32 label events (kind 1985) under its own mark. They are not Vines,
  // so beside the chip there is nothing left to ask.
  it("a `label:` beside Classic Vines asks nothing", async () => {
    controllable();
    const snaps: SearchSnapshot[] = [];
    searchStream("label:review/app #vine-archive", { tab: "media", pov: "nosfabrica" }, (s) => snaps.push(s));
    await tick();
    expect(reqMock).not.toHaveBeenCalled();
    expect(snaps.at(-1)).toMatchObject({ hits: [], eose: true, exhausted: true });
  });

  it("turning the page under Classic Vines asks the older Vines, still by kind and label", async () => {
    const subjects = [new Subject<ReqFrame>(), new Subject<ReqFrame>()];
    reqMock.mockImplementation(() => {
      const idx = reqMock.mock.calls.length - 1;
      return new Observable<ReqFrame>((subscriber) => {
        const inner = subjects[idx].subscribe(subscriber);
        return () => inner.unsubscribe();
      });
    });
    const vine = (id: string, created_at: number): NostrEvent =>
      ({
        id,
        kind: 34236,
        pubkey: alice,
        tags: [
          ["d", id],
          ["l", "vine-archive", "archive.divine.video"],
        ],
        content: id,
        created_at,
        sig: "s",
      }) as NostrEvent;
    const snaps: SearchSnapshot[] = [];
    const handle = searchStream(
      `cats from:${alice} #vine-archive sort:recent`,
      { tab: "media", pov: "nosfabrica", limit: 3 },
      (s) => snaps.push(s),
    );
    await tick();
    for (const [id, at] of [
      ["v1", 3000],
      ["v2", 2000],
      ["v3", 1000],
    ] as const)
      subjects[0].next(frame(vine(id, at)));
    subjects[0].next(EOSE);
    await tick();

    handle.more();
    await tick();
    expect(reqMock).toHaveBeenCalledTimes(2);
    expect(askedFilters(1)).toEqual([
      {
        kinds: [34236],
        "#l": ["vine-archive"],
        authors: [alice],
        search: `cats sort:recent observer:${HOUSE}`,
        until: 1000,
        limit: 3,
      },
    ]);
    subjects[1].next(frame(vine("v4", 900)));
    subjects[1].next(EOSE);
    await tick();
    expect(snaps.at(-1)!.hits.map((h) => h.event.id)).toEqual(["v1", "v2", "v3", "v4"]);
    handle();
  });

  it("anywhere but the Media tab itself, the hashtag is asked as any hashtag is", async () => {
    controllable();
    searchStream("#vine-archive", { tab: "notes", pov: "nosfabrica" }, () => {});
    await tick();
    expect(askedFilters()[0]["#t"]).toEqual(["vine-archive", "Vine-archive", "VINE-ARCHIVE"]);
    expect(askedFilters()[0].kinds).toEqual(TAB_KINDS.notes);

    reqMock.mockClear();
    searchStream("#vine-archive", { tab: "media", pov: "nosfabrica", band: true }, () => {});
    await tick();
    expect(askedFilters()[0]["#t"]).toEqual(["vine-archive", "Vine-archive", "VINE-ARCHIVE"]);
    expect(askedFilters()[0].kinds).toEqual(bandKindsForTab("media"));
  });
});

// A union cannot be paged by walking `until` back. `oldest` is the oldest second ANY filter
// returned, so rewinding them all to it skips whatever a filter held between its own oldest
// and that one — silently, and for good.
describe("paging a union", () => {
  function pages(n: number) {
    const subjects = Array.from({ length: n }, () => new Subject<ReqFrame>());
    reqMock.mockImplementation(() => {
      const idx = reqMock.mock.calls.length - 1;
      return new Observable<ReqFrame>((subscriber) => {
        const inner = subjects[idx].subscribe(subscriber);
        return () => inner.unsubscribe();
      });
    });
    return subjects;
  }
  const note = (id: string, created_at: number, tags: string[][] = []): NostrEvent =>
    ({ id, kind: 1, pubkey: "a".repeat(64), tags, content: id, created_at, sig: "s" }) as NostrEvent;

  it("grows its limits instead of rewinding every filter to the oldest second any of them saw", async () => {
    const [first] = pages(2);
    const handle = searchStream("#nostr sort:recent", { tab: "notes", pov: "nosfabrica", limit: 4 }, () => {});
    await tick();
    const page1 = askedFilters();
    expect(page1.length).toBeGreaterThan(1);
    // `#t` reaches far back; a side filter stops early. The old cursor would have rewound
    // `#t` to 900 and lost everything it had between 900 and its own oldest.
    first.next(frame(note("a", 5000)));
    first.next(frame(note("b", 900)));
    first.next(EOSE);
    await tick();

    handle.more();
    await tick();
    const page2 = askedFilters(1);
    for (const f of page2) expect(f.until).toBeUndefined();
    // Every filter grew in proportion, side questions included.
    expect(page2.map((f) => f.limit)).toEqual(page1.map((f) => (f.limit as number) * 2));
  });

  it("a single filter still walks back — that is what `until` is for", async () => {
    const [first] = pages(2);
    const handle = searchStream("gm sort:recent", { tab: "notes", pov: "nosfabrica", limit: 2 }, () => {});
    await tick();
    expect(askedFilters()).toHaveLength(1);
    first.next(frame(note("a", 5000)));
    first.next(frame(note("b", 900)));
    first.next(EOSE);
    await tick();
    handle.more();
    await tick();
    expect(asked(1).until).toBe(900);
  });

  // Reviews asks two filters of disjoint kinds (ratings + relay reviews; NIP-87 mint reviews
  // by `#k`). By an event's kind the page knows which filter it answered, so each walks back
  // from its own oldest second, stops when it runs short, and the list reads newest-first.
  it("a union of disjoint kinds walks each filter back from its own oldest, and ends when all run short", async () => {
    const [first, second] = pages(3);
    const snaps: SearchSnapshot[] = [];
    const handle = searchStream("sort:recent", { tab: "reviews", pov: "nosfabrica", limit: 2 }, (s) => snaps.push(s));
    await tick();
    expect(askedFilters()).toHaveLength(2);
    // Addressable: each its own `d`, or two by one author would be versions of one review.
    const rating = (id: string, at: number) => ({ ...note(id, at), kind: 34259, tags: [["d", id]] }) as NostrEvent;
    const mint = (id: string, at: number) => ({ ...note(id, at), kind: 38000, tags: [["d", id]] }) as NostrEvent;
    // The relay answers filter by filter; the mint reviews are newer than the second rating.
    first.next(frame(rating("r1", 5000)));
    first.next(frame(rating("r2", 1000)));
    first.next(frame(mint("m1", 4000)));
    first.next(EOSE);
    await tick();
    expect(snaps.at(-1)!.hits.map((h) => h.event.id)).toEqual(["r1", "m1", "r2"]);
    // The mint filter came back short (1 of 2): it is done; ratings walk back from 1000.
    expect(snaps.at(-1)!.exhausted).toBeFalsy();

    handle.more();
    await tick();
    const page2 = askedFilters(1);
    expect(page2).toHaveLength(1);
    expect(page2[0]).toMatchObject({ kinds: [34259, 31987, 31555], until: 1000, limit: 2 });

    second.next(frame(rating("r3", 900)));
    second.next(EOSE);
    await tick();
    expect(snaps.at(-1)!.exhausted).toBe(true);
    expect(snaps.at(-1)!.hits.map((h) => h.event.id)).toEqual(["r1", "m1", "r2", "r3"]);
  });

  it("a union is exhausted when a page brings nothing new, not when its total runs short", async () => {
    const [first] = pages(3);
    const snaps: SearchSnapshot[] = [];
    const handle = searchStream("#nostr sort:recent", { tab: "notes", pov: "nosfabrica", limit: 4 }, (s) =>
      snaps.push(s),
    );
    await tick();
    // Fewer events than the union's limits add up to — one filter simply had nothing. That
    // must not read as "the whole search is done".
    first.next(frame(note("a", 5000)));
    first.next(EOSE);
    await tick();
    handle.more();
    await tick();
    expect(reqMock).toHaveBeenCalledTimes(2);
  });
});

describe("hits reach the event store", () => {
  // The search relay indexes a wider corpus than the general content relays —
  // Benjamin clicked a result and the /e page said "couldn't find this note"
  // because it only asked relays that never had it. We HAVE the event the
  // moment it streams in: store it, and the click renders from the store.
  it("adds every streamed hit to the event store", async () => {
    const { subject } = controllable();
    searchStream("bitcoin", { tab: "notes", pov: "nosfabrica" }, () => {});
    await tick();
    const note = ev("n1", 1, "a".repeat(64), "found only on the search relay");
    subject.next(frame(note));
    await tick();
    expect(storeAddMock).toHaveBeenCalledWith(note);
  });

  // The store verifies: an event it refuses (a bad signature) is not a result either.
  it("shows nothing the store refused", async () => {
    const { subject } = controllable();
    const snaps: SearchSnapshot[] = [];
    searchStream("bitcoin", { tab: "notes", pov: "nosfabrica" }, (s) => snaps.push(s));
    await tick();
    storeAddMock.mockImplementationOnce(() => null);
    subject.next(frame(ev("forged", 1)));
    subject.next(frame(ev("good", 1)));
    subject.next(EOSE);
    await tick();
    expect(snaps.at(-1)!.hits.map((h) => h.event.id)).toEqual(["good"]);
  });

  // ADR 0005: a lagging relay cannot revert a replaceable. The store answers an older copy
  // with the newer winner it holds, and the row shows that.
  it("shows the store's newer version of an addressable, not the relay's older copy", async () => {
    const { subject } = controllable();
    const snaps: SearchSnapshot[] = [];
    searchStream("coffee", { tab: "articles", pov: "nosfabrica" }, (s) => snaps.push(s));
    await tick();
    const old = { ...ev("old", 30023), tags: [["d", "cafe"]], created_at: 100 };
    const newer = { ...ev("new", 30023), tags: [["d", "cafe"]], created_at: 200 };
    storeAddMock.mockImplementationOnce(() => newer);
    subject.next(frame(old));
    subject.next(EOSE);
    await tick();
    expect(snaps.at(-1)!.hits.map((h) => h.event.id)).toEqual(["new"]);
  });

  it("two versions of one address are one row, the newer replacing the older in place", async () => {
    const { subject } = controllable();
    const snaps: SearchSnapshot[] = [];
    searchStream("coffee", { tab: "articles", pov: "nosfabrica" }, (s) => snaps.push(s));
    await tick();
    const a = (id: string, d: string, created_at: number) => ({ ...ev(id, 30023), tags: [["d", d]], created_at });
    subject.next(frame(a("v1", "cafe", 100)));
    subject.next(frame(a("other", "tea", 150)));
    subject.next(frame(a("v2", "cafe", 200)));
    subject.next(frame(a("v0", "cafe", 50)));
    subject.next(EOSE);
    await tick();
    expect(snaps.at(-1)!.hits.map((h) => h.event.id)).toEqual(["v2", "other"]);
  });

  // The first REQ of a recent-sorted stream stays open past EOSE, and what it streams then is
  // the newest of all: it goes on top, not under the page.
  it("on a recent-sorted stream, a live event after EOSE goes in by time, newest first", async () => {
    const { subject } = controllable();
    const snaps: SearchSnapshot[] = [];
    searchStream("bitcoin sort:recent", { tab: "notes", pov: "nosfabrica" }, (s) => snaps.push(s));
    await tick();
    subject.next(frame({ ...ev("n2", 1), created_at: 2000 }));
    subject.next(frame({ ...ev("n1", 1), created_at: 1000 }));
    subject.next(EOSE);
    await tick();
    subject.next(frame({ ...ev("live", 1), created_at: 3000 }));
    await new Promise((r) => setTimeout(r, FRAME_FALLBACK_MS + 10));
    expect(snaps.at(-1)!.hits.map((h) => h.event.id)).toEqual(["live", "n2", "n1"]);
  });

  // An error stays on the snapshot: a profile arriving after it is no reason to drop it.
  it("an error survives the snapshots that follow it", async () => {
    const { subject } = controllable();
    const snaps: SearchSnapshot[] = [];
    searchStream("bitcoin", { tab: "notes", pov: "nosfabrica" }, (s) => snaps.push(s));
    await tick();
    subject.next(frame(ev("n1", 1, "b".repeat(64))));
    subject.next({ type: "CLOSED", from: "wss://x", id: "s", reason: "auth-required: no lens" });
    await tick();
    expect(snaps.at(-1)!.error).toContain("auth-required");
    // The author's profile lands from the device copy a moment later.
    deviceProfiles.set("b".repeat(64), { event: { ...ev("p", 0, "b".repeat(64)), content: '{"name":"b"}' }, at: 1 });
    await new Promise((r) => setTimeout(r, 1500));
    deviceProfiles.clear();
    expect(snaps.at(-1)!.error).toContain("auth-required");
  });
});

describe("cancellation", () => {
  it("tears the REQ down and never calls back after cancel", async () => {
    const { subject, torndown } = controllable();
    const snaps: SearchSnapshot[] = [];

    const cancel = searchStream("jack", { tab: "people", pov: "nosfabrica" }, (s) => snaps.push(s));
    await tick();
    subject.next(frame(ev("e1")));
    await tick();
    const before = snaps.length;

    cancel();
    expect(torndown.count).toBe(1);
    subject.next(frame(ev("e2")));
    subject.next(EOSE);
    await tick();
    expect(snaps.length).toBe(before);
  });

  it("cancelling before the observer resolves opens no REQ at all", async () => {
    controllable();
    const cancel = searchStream("jack", { tab: "people", pov: "nosfabrica" }, () => {});
    cancel(); // synchronously, before the async observer resolution finishes
    await tick();
    expect(reqMock).not.toHaveBeenCalled();
  });
});

describe("the observer lens", () => {
  it("uses the user's own pubkey for mywot", async () => {
    controllable();
    const me = "1".repeat(64);
    searchStream("jack", { tab: "people", pov: "mywot", userPubkey: me }, () => {});
    await tick();
    expect((asked() as { search: string }).search).toBe(`jack observer:${me}`);
  });

  it("never double-tags a query that already names a lens", async () => {
    controllable();
    searchStream("jack observer:" + "2".repeat(64), { tab: "people", pov: "nosfabrica" }, () => {});
    await tick();
    searchStream("jack include:spam", { tab: "people", pov: "nosfabrica" }, () => {});
    await tick();
    expect((asked() as { search: string }).search).toBe("jack observer:" + "2".repeat(64));
    expect((asked(1) as { search: string }).search).toBe("jack include:spam");
  });

  it("says the Perspective is missing instead of searching unranked when no observer can be resolved", async () => {
    // Unranked (`include:spam`) answered a search for a person with every impostor
    // copying their name, ahead of the person — worse than saying the search can't run.
    houseMock.mockResolvedValueOnce(null);
    controllable();
    const snaps: SearchSnapshot[] = [];
    searchStream("jack", { tab: "people", pov: "nosfabrica" }, (s) => snaps.push(s));
    await tick();
    expect(reqMock).not.toHaveBeenCalled();
    expect(snaps.at(-1)?.error).toBe(NO_PERSPECTIVE);
  });

  it("still searches unranked when the query asks for it, Perspective or not", async () => {
    // "Show everyone" puts include:spam in the query: that is the reader's choice, not a fallback.
    houseMock.mockResolvedValueOnce(null);
    controllable();
    searchStream("jack include:spam", { tab: "people", pov: "nosfabrica" }, () => {});
    await tick();
    expect((asked() as { search: string }).search).toBe("jack include:spam");
  });
});

describe("failure surfaces honestly", () => {
  it("a CLOSED reason lands in the snapshot error", async () => {
    const { subject } = controllable();
    const snaps: SearchSnapshot[] = [];
    searchStream("x", { tab: "notes", pov: "nosfabrica" }, (s) => snaps.push(s));
    await tick();
    subject.next({ type: "CLOSED", from: "wss://x", id: "s", reason: "auth-required: no lens" });
    await tick();
    expect(snaps.at(-1)!.error).toContain("auth-required");
  });
});

describe("suggestProfiles", () => {
  it("resolves at EOSE with deduped profiles, capped at the limit", async () => {
    const { subject } = controllable();
    const pending = suggestProfiles("ja", { pov: "nosfabrica" }, { limit: 2 });
    await tick();
    subject.next(frame(ev("p1", 0, "a".repeat(64), JSON.stringify({ name: "jack" }))));
    subject.next(frame(ev("p1b", 0, "a".repeat(64), JSON.stringify({ name: "jack dupe" }))));
    subject.next(frame(ev("p2", 0, "b".repeat(64), JSON.stringify({ name: "jane" }))));
    subject.next(frame(ev("p3", 0, "c".repeat(64), JSON.stringify({ name: "jam" }))));
    subject.next(EOSE);
    const results = await pending;
    expect(results.map((r) => r.name)).toEqual(["jack", "jane"]);
  });

  // Backspace over a letter, or the same name typed again: already answered.
  it("answers the same words from memory for the same reader, and asks for another's", async () => {
    const one = async (user?: string) => {
      const { subject } = controllable();
      const pending = suggestProfiles("memo", { pov: "mywot", userPubkey: user }, { limit: 2 });
      await tick();
      subject.next(frame(ev("p1", 0, "a".repeat(64), JSON.stringify({ name: "memo" }))));
      subject.next(EOSE);
      return pending;
    };
    const [me, other] = ["1".repeat(64), "2".repeat(64)];
    await one(me);
    expect(reqMock).toHaveBeenCalledTimes(1);
    expect((await one(me)).map((r) => r.name)).toEqual(["memo"]);
    expect(reqMock).toHaveBeenCalledTimes(1);
    await one(other);
    expect(reqMock).toHaveBeenCalledTimes(2);
  });

  it("says which words it would answer from memory, for the same reader", async () => {
    const { subject } = controllable();
    const [me, other] = ["1".repeat(64), "2".repeat(64)];
    const held = (user: string) => suggestionsHeld(" heldword ", { pov: "mywot", userPubkey: user });
    const pending = suggestProfileHits("heldword", { pov: "mywot", userPubkey: me });
    expect(held(me)).toBe(false);
    await tick();
    subject.next(frame(ev("p1", 0, "a".repeat(64), JSON.stringify({ name: "heldword" }))));
    subject.next(EOSE);
    await pending;
    expect(held(me)).toBe(true);
    expect(held(other)).toBe(false);
  });

  it("remembers nothing of an answer that was cut short or found nobody", async () => {
    const { subject } = controllable();
    const controller = new AbortController();
    const cut = suggestProfiles("cutshort", { pov: "nosfabrica" }, { signal: controller.signal });
    await tick();
    subject.next(frame(ev("p1", 0, "a".repeat(64), JSON.stringify({ name: "cutshort" }))));
    controller.abort();
    await cut;
    const empty = suggestProfiles("cutshort", { pov: "nosfabrica" });
    await tick();
    expect(reqMock).toHaveBeenCalledTimes(2);
    subject.next(EOSE);
    expect(await empty).toEqual([]);
    void suggestProfiles("cutshort", { pov: "nosfabrica" }, { timeoutMs: 10 });
    await tick();
    expect(reqMock).toHaveBeenCalledTimes(3);
  });

  it("closes its relay subscription as soon as the caller aborts", async () => {
    const { torndown } = controllable();
    const controller = new AbortController();
    const pending = suggestProfiles("vito", { pov: "nosfabrica" }, { signal: controller.signal, timeoutMs: 60_000 });
    await tick();
    expect(torndown.count).toBe(0);
    controller.abort();
    expect(await pending).toEqual([]);
    expect(torndown.count).toBe(1);
  });

  it("opens nothing when the caller already aborted", async () => {
    controllable();
    const controller = new AbortController();
    controller.abort();
    expect(
      await suggestProfiles("vito", { pov: "nosfabrica" }, { signal: controller.signal, timeoutMs: 60_000 }),
    ).toEqual([]);
    expect(reqMock).not.toHaveBeenCalled();
  });
});

// Benjamin (2026-09-24), the Google reflex: type "Satoshi Smiley" and go
// straight to the T-shirt. Product titles ride the same typeahead as people.
describe("suggestListings", () => {
  const listing = (id: string, title: string, tags: string[][] = [], pubkey = "a".repeat(64)): NostrEvent =>
    ({
      id,
      kind: 30402,
      pubkey,
      tags: [["d", id], ["title", title], ["price", "21", "USD"], ...tags],
      content: "",
      created_at: 1,
      sig: "s",
    }) as NostrEvent;

  it("asks the Shop index and resolves at EOSE with sellable listings whose titles hold every typed word", async () => {
    const { subject } = controllable();
    const pending = suggestListings("satoshi smiley", { pov: "nosfabrica" }, { limit: 3 });
    await tick();
    expect(askedFilters(0)[0].kinds).toEqual(TAB_KINDS.shop);
    subject.next(frame(listing("t1", "Satoshi Smiley T-shirt")));
    subject.next(frame(listing("t2", "Satoshi Mug")));
    subject.next(frame(listing("t3", "Smiley Satoshi Hoodie", [["status", "sold"]])));
    subject.next(
      frame({
        ...listing("t4", "Satoshi Smiley Cap"),
        tags: [
          ["d", "t4"],
          ["title", "Satoshi Smiley Cap"],
        ],
      }),
    );
    subject.next(frame(listing("t5", "SATOSHI smiley Sticker")));
    subject.next(EOSE);
    expect((await pending).map((h) => h.event.id)).toEqual(["t1", "t5"]);
  });

  // "hon" is the start of "Honey", not the middle of "Phone": letters found
  // anywhere in a title counted listings that had nothing to do with the words.
  it("matches a typed word at the start of a title word, not in the middle of one", async () => {
    const { subject } = controllable();
    const pending = suggestListings("hon", { pov: "nosfabrica" }, { limit: 9 });
    await tick();
    subject.next(frame(listing("h1", "Honey")));
    subject.next(frame(listing("h2", "Raw wildflower honey, 4oz")));
    subject.next(frame(listing("h3", "Phone case")));
    subject.next(frame(listing("h4", "Hand-made (honeycomb) candle")));
    subject.next(frame(listing("h5", "Saxophone lessons")));
    subject.next(EOSE);
    expect((await pending).map((h) => h.event.id)).toEqual(["h1", "h2", "h4"]);
  });

  // The popup's Shop row counts products: a hoodie in three sizes is one (#158).
  it("counts a product and its sizes once", async () => {
    const { subject } = controllable();
    const pending = suggestListings("hoodie", { pov: "nosfabrica" }, { limit: 9 });
    await tick();
    const seller = "a".repeat(64);
    // The helper's `d` is the listing's id, so the parent below is `h`.
    const P = `30402:${seller}:h`;
    const size = (s: string) =>
      listing(`h-${s}`, `Hoodie - ${s}`, [
        ["type", "variation", "physical"],
        ["a", P],
        ["spec", "Size", s],
      ]);
    subject.next(frame(size("L")));
    subject.next(frame(size("M")));
    subject.next(frame(listing("h", "Hoodie", [["type", "variable", "physical"]])));
    subject.next(frame(listing("other", "Hoodie strings")));
    subject.next(EOSE);
    expect((await pending).map((h) => h.event.id)).toEqual(["h-L", "other"]);
  });

  it("one product is one row, and the limit holds", async () => {
    const { subject } = controllable();
    const pending = suggestListings("soap", { pov: "nosfabrica" }, { limit: 2 });
    await tick();
    subject.next(
      frame(listing("s1", "Tallow Soap", [["client", "Conduit Merchant Portal", "31990:f8ae:conduit-merchant"]])),
    );
    subject.next(frame(listing("s2", "Tallow Soap")));
    subject.next(frame(listing("s3", "Lavender Soap")));
    subject.next(frame(listing("s4", "Rose Soap")));
    subject.next(EOSE);
    expect((await pending).map((h) => h.event.id)).toEqual(["s1", "s3"]);
  });

  it("a query with no plain words asks nothing", async () => {
    controllable();
    expect(await suggestListings("from:npub1abc", { pov: "nosfabrica" })).toEqual([]);
    expect(reqMock).not.toHaveBeenCalled();
  });

  it("closes its subscription when the caller aborts", async () => {
    const { torndown } = controllable();
    const controller = new AbortController();
    const pending = suggestListings("soap", { pov: "nosfabrica" }, { signal: controller.signal, timeoutMs: 60_000 });
    await tick();
    controller.abort();
    expect(await pending).toEqual([]);
    expect(torndown.count).toBe(1);
  });
});

/** Multi-REQ fake: every req() call gets its own subject; filters recorded. */
function multiReq() {
  const calls: { filter: Record<string, unknown>; subject: Subject<ReqFrame>; closed: boolean }[] = [];
  reqMock.mockImplementation((filter: Record<string, unknown>) => {
    const call = { filter, subject: new Subject<ReqFrame>(), closed: false };
    calls.push(call);
    return new Observable<ReqFrame>((subscriber) => {
      const inner = call.subject.subscribe(subscriber);
      return () => {
        call.closed = true;
        inner.unsubscribe();
      };
    });
  });
  return calls;
}

describe("author hydration", () => {
  it("batches unknown authors into one kind-0 REQ and re-emits with profiles", async () => {
    vi.useFakeTimers();
    __resetAuthorProfileQueue();
    try {
      const calls = multiReq();
      const snaps: SearchSnapshot[] = [];
      const alice = "a".repeat(64);
      const bob = "b".repeat(64);
      // Bob's profile is already in the event store — he must NOT be re-fetched.
      getReplaceableMock.mockImplementation((_k, pubkey) =>
        pubkey === bob ? ev("known", 0, bob, JSON.stringify({ name: "bob (cached)" })) : undefined,
      );

      searchStream("bitcoin", { tab: "notes", pov: "nosfabrica" }, (s) => snaps.push(s));
      await tick();
      calls[0].subject.next(frame(ev("n1", 1, alice, "note by alice")));
      calls[0].subject.next(frame(ev("n2", 1, bob, "note by bob")));
      calls[0].subject.next({ type: "EOSE", from: "wss://x", id: "s" });
      await tick();

      // Bob resolved synchronously from the store; alice pending.
      const atEose = snaps.at(-1)!;
      expect(atEose.hits.find((h) => h.event.id === "n2")!.author?.name).toBe("bob (cached)");
      expect(atEose.hits.find((h) => h.event.id === "n1")!.author).toBeNull();

      await vi.advanceTimersByTimeAsync(200); // hydration debounce elapses
      expect(calls).toHaveLength(2);
      expect(calls[1].filter.kinds).toEqual([0]);
      expect(calls[1].filter.authors).toEqual([alice]);
      expect(calls[1].filter.search).toBe("include:spam"); // the relay refuses lens-less reads

      calls[1].subject.next(frame(ev("prof", 0, alice, JSON.stringify({ name: "alice" }))));
      calls[1].subject.next({ type: "EOSE", from: "wss://x", id: "h" });
      await tick();
      expect(snaps.at(-1)!.hits.find((h) => h.event.id === "n1")!.author?.name).toBe("alice");
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("author hydration on a slow relay", () => {
  // A best-match page's unknown authors are asked together: at its end, or 4s after the first.
  const AUTHOR_WAIT = 4200;
  const EOSE_FRAME: ReqFrame = { type: "EOSE", from: "wss://x", id: "h" };
  const author = (i: number) => i.toString(16).padStart(64, "0");
  const profile = (pk: string, name: string) => frame(ev(`p-${name}`, 0, pk, JSON.stringify({ name })));
  const hydrations = (calls: ReturnType<typeof multiReq>) =>
    calls.filter((c) => (c.filter.kinds as number[] | undefined)?.[0] === 0);
  const openLookups = (calls: ReturnType<typeof multiReq>) => hydrations(calls).filter((c) => !c.closed);
  const authorName = (snaps: SearchSnapshot[], id: string) =>
    snaps.at(-1)!.hits.find((h) => h.event.id === id)!.author?.name;

  beforeEach(() => {
    vi.useFakeTimers();
    __resetAuthorProfileQueue();
    getReplaceableMock.mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  async function streamNotes(calls: ReturnType<typeof multiReq>, snaps: SearchSnapshot[]) {
    const handle = searchStream("bitcoin", { tab: "notes", pov: "nosfabrica" }, (s) => snaps.push(s));
    await vi.advanceTimersByTimeAsync(0);
    return { handle, page: calls[0] };
  }

  // Probed 2026-10-07: a best-match page trickling in over seconds sent a kind-0 REQ of
  // one or two authors per arrival. They wait, together, for the page's end or a second.
  it("asks a page's unknown authors together — at EOSE, or a second after the first", async () => {
    const calls = multiReq();
    const { page } = await streamNotes(calls, []);
    for (let i = 1; i <= 3; i++) {
      page.subject.next(frame(ev(`n${i}`, 1, author(i))));
      await vi.advanceTimersByTimeAsync(200);
    }
    expect(hydrations(calls)).toHaveLength(0);
    page.subject.next(EOSE_FRAME);
    await vi.advanceTimersByTimeAsync(200);
    expect(hydrations(calls)).toHaveLength(1);
    expect(hydrations(calls)[0].filter.authors).toHaveLength(3);
  });

  it("a list that streams on (sort:recent) asks its authors every second", async () => {
    const calls = multiReq();
    searchStream("bitcoin sort:recent", { tab: "notes", pov: "nosfabrica" }, () => {});
    await vi.advanceTimersByTimeAsync(0);
    calls[0].subject.next(frame(ev("n1", 1, author(1))));
    await vi.advanceTimersByTimeAsync(1200);
    expect(hydrations(calls)).toHaveLength(1);
  });

  it("gives every author their profile when answers arrive after the next lookup started", async () => {
    const calls = multiReq();
    const snaps: SearchSnapshot[] = [];
    const { page } = await streamNotes(calls, snaps);
    const [alice, bob] = [author(1), author(2)];

    page.subject.next(frame(ev("n1", 1, alice)));
    await vi.advanceTimersByTimeAsync(AUTHOR_WAIT);
    page.subject.next(frame(ev("n2", 1, bob)));
    await vi.advanceTimersByTimeAsync(AUTHOR_WAIT);
    const [first, second] = hydrations(calls);
    expect(first.closed).toBe(false);

    first.subject.next(profile(alice, "alice"));
    first.subject.next(EOSE_FRAME);
    second.subject.next(profile(bob, "bob"));
    second.subject.next(EOSE_FRAME);
    await vi.advanceTimersByTimeAsync(0);

    expect(authorName(snaps, "n1")).toBe("alice");
    expect(authorName(snaps, "n2")).toBe("bob");
  });

  it("closes each profile lookup once the relay has answered it", async () => {
    const calls = multiReq();
    const { page } = await streamNotes(calls, []);
    page.subject.next(frame(ev("n1", 1, author(1))));
    await vi.advanceTimersByTimeAsync(AUTHOR_WAIT);
    const [lookup] = hydrations(calls);
    lookup.subject.next(EOSE_FRAME);
    await vi.advanceTimersByTimeAsync(0);
    expect(lookup.closed).toBe(true);
  });

  it("closes every open profile lookup when the search is cancelled", async () => {
    const calls = multiReq();
    const { handle, page } = await streamNotes(calls, []);
    for (let i = 1; i <= 3; i++) {
      page.subject.next(frame(ev(`n${i}`, 1, author(i))));
      await vi.advanceTimersByTimeAsync(AUTHOR_WAIT);
    }
    expect(hydrations(calls)).toHaveLength(3);
    handle();
    expect(hydrations(calls).every((c) => c.closed)).toBe(true);
  });

  it("looks an author up once for every section that shows them", async () => {
    const calls = multiReq();
    const notes: SearchSnapshot[] = [];
    const media: SearchSnapshot[] = [];
    searchStream("bitcoin", { tab: "notes", pov: "nosfabrica" }, (s) => notes.push(s));
    searchStream("bitcoin", { tab: "media", pov: "nosfabrica" }, (s) => media.push(s));
    await vi.advanceTimersByTimeAsync(0);
    const alice = author(1);
    calls[0].subject.next(frame(ev("n1", 1, alice)));
    calls[1].subject.next(frame(ev("m1", 20, alice)));
    await vi.advanceTimersByTimeAsync(AUTHOR_WAIT);

    const lookups = hydrations(calls);
    expect(lookups).toHaveLength(1);
    lookups[0].subject.next(profile(alice, "alice"));
    lookups[0].subject.next(EOSE_FRAME);
    await vi.advanceTimersByTimeAsync(0);
    expect(authorName(notes, "n1")).toBe("alice");
    expect(authorName(media, "m1")).toBe("alice");
  });

  it("keeps the limit of 4 open lookups across every section", async () => {
    const calls = multiReq();
    const sections: [SearchTab, number][] = [
      ["notes", 1],
      ["media", 20],
      ["articles", 30023],
    ];
    // Streaming lists (sort:recent) ask their authors every second — inside the lookups' deadline.
    for (const [tab] of sections) searchStream("bitcoin sort:recent", { tab, pov: "nosfabrica" }, () => {});
    await vi.advanceTimersByTimeAsync(0);
    // One new author per flush window, rotating through the sections.
    for (let n = 1; n <= 6; n++) {
      const i = (n - 1) % sections.length;
      calls[i].subject.next(frame(ev(`e${n}`, sections[i][1], author(n))));
      await vi.advanceTimersByTimeAsync(1200);
    }
    expect(openLookups(calls)).toHaveLength(4);

    hydrations(calls)[0].subject.next(EOSE_FRAME);
    await vi.advanceTimersByTimeAsync(0);
    expect(openLookups(calls)).toHaveLength(4);
    expect(openLookups(calls).at(-1)!.filter.authors).toEqual([author(5), author(6)]);
  });

  it("doesn't ask again for an author whose lookup is already out", async () => {
    const calls = multiReq();
    const first: SearchSnapshot[] = [];
    const second: SearchSnapshot[] = [];
    searchStream("bitcoin", { tab: "notes", pov: "nosfabrica" }, (s) => first.push(s));
    searchStream("bitcoin", { tab: "media", pov: "nosfabrica" }, (s) => second.push(s));
    await vi.advanceTimersByTimeAsync(0);
    const alice = author(1);
    calls[0].subject.next(frame(ev("n1", 1, alice)));
    await vi.advanceTimersByTimeAsync(AUTHOR_WAIT);
    calls[1].subject.next(frame(ev("m1", 20, alice)));
    await vi.advanceTimersByTimeAsync(AUTHOR_WAIT);

    const lookups = hydrations(calls);
    expect(lookups).toHaveLength(1);
    lookups[0].subject.next(profile(alice, "alice"));
    lookups[0].subject.next(EOSE_FRAME);
    await vi.advanceTimersByTimeAsync(0);
    expect(authorName(second, "m1")).toBe("alice");
  });

  it("still gives the profile to a section that's waiting when another one stops", async () => {
    const calls = multiReq();
    const staying: SearchSnapshot[] = [];
    const leaving = searchStream("bitcoin", { tab: "notes", pov: "nosfabrica" }, () => {});
    searchStream("bitcoin", { tab: "media", pov: "nosfabrica" }, (s) => staying.push(s));
    await vi.advanceTimersByTimeAsync(0);
    const alice = author(1);
    calls[0].subject.next(frame(ev("n1", 1, alice)));
    calls[1].subject.next(frame(ev("m1", 20, alice)));
    await vi.advanceTimersByTimeAsync(AUTHOR_WAIT);

    leaving();
    const [lookup] = hydrations(calls);
    expect(lookup.closed).toBe(false);
    lookup.subject.next(profile(alice, "alice"));
    lookup.subject.next(EOSE_FRAME);
    await vi.advanceTimersByTimeAsync(0);
    expect(authorName(staying, "m1")).toBe("alice");
  });

  it("doesn't retry an author the relay has no profile for — until a few minutes later", async () => {
    const calls = multiReq();
    const alice = author(1);
    const showAlice = async (id: string, tab: SearchTab, kind: number) => {
      searchStream("bitcoin", { tab, pov: "nosfabrica" }, () => {});
      await vi.advanceTimersByTimeAsync(0);
      calls
        .filter((c) => (c.filter.kinds as number[] | undefined)?.[0] !== 0)
        .at(-1)!
        .subject.next(frame(ev(id, kind, alice)));
      await vi.advanceTimersByTimeAsync(AUTHOR_WAIT);
    };

    await showAlice("n1", "notes", 1);
    hydrations(calls)[0].subject.next(EOSE_FRAME);
    await vi.advanceTimersByTimeAsync(0);

    await showAlice("m1", "media", 20);
    expect(hydrations(calls)).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(5 * 60_000);
    await showAlice("a1", "articles", 30023);
    expect(hydrations(calls)).toHaveLength(2);
  });

  it("asks once more for authors whose lookup the relay never finished", async () => {
    const calls = multiReq();
    const { page } = await streamNotes(calls, []);
    page.subject.next(frame(ev("n1", 1, author(1))));
    await vi.advanceTimersByTimeAsync(AUTHOR_WAIT);
    await vi.advanceTimersByTimeAsync(10_000);
    await vi.advanceTimersByTimeAsync(AUTHOR_WAIT);
    expect(hydrations(calls)).toHaveLength(2);
    expect(hydrations(calls)[1].filter.authors).toEqual([author(1)]);

    await vi.advanceTimersByTimeAsync(10_000);
    await vi.advanceTimersByTimeAsync(AUTHOR_WAIT);
    expect(hydrations(calls)).toHaveLength(2);
  });

  it("gives up on a lookup the relay never finishes, freeing its slot", async () => {
    const calls = multiReq();
    const { page } = await streamNotes(calls, []);
    page.subject.next(frame(ev("n1", 1, author(1))));
    await vi.advanceTimersByTimeAsync(AUTHOR_WAIT);
    const [lookup] = hydrations(calls);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(lookup.closed).toBe(true);
  });

  it("keeps at most 4 profile lookups open and sends waiting authors when one finishes", async () => {
    const calls = multiReq();
    searchStream("bitcoin sort:recent", { tab: "notes", pov: "nosfabrica" }, () => {});
    await vi.advanceTimersByTimeAsync(0);
    const page = calls[0];
    for (let i = 1; i <= 6; i++) {
      page.subject.next(frame(ev(`n${i}`, 1, author(i))));
      await vi.advanceTimersByTimeAsync(1200);
    }
    expect(openLookups(calls)).toHaveLength(4);

    hydrations(calls)[0].subject.next(EOSE_FRAME);
    await vi.advanceTimersByTimeAsync(1200);
    const open = openLookups(calls);
    expect(open).toHaveLength(4);
    expect(open.at(-1)!.filter.authors).toEqual([author(5), author(6)]);
  });
});

describe("fetchSpecsForKind", () => {
  // A structural event's page names the spec that defines its kind — the
  // relay narrows specs by the `k` tags they carry (probed 2026-09-23).
  it("asks for the specs whose k tags name the kind, and resolves them", async () => {
    const { subject } = controllable();
    const pending = fetchSpecsForKind(10040);
    await tick();
    const filter = reqMock.mock.calls[0][0] as Record<string, unknown>;
    expect(filter.kinds).toEqual([30817]);
    expect(filter["#k"]).toEqual(["10040"]);
    expect(filter.search).toBe("include:spam");

    subject.next(
      frame({
        id: "s1",
        kind: 30817,
        pubkey: "b".repeat(64),
        tags: [
          ["d", "trusted-assertions"],
          ["title", "Trusted Assertions"],
          ["k", "10040"],
        ],
        content: "# TA",
        created_at: 1,
        sig: "s",
      } as NostrEvent),
    );
    subject.next(EOSE);
    expect((await pending).map((e) => e.id)).toEqual(["s1"]);
  });

  it("resolves empty when no spec covers the kind", async () => {
    const { subject } = controllable();
    const pending = fetchSpecsForKind(99999);
    await tick();
    subject.next(EOSE);
    expect(await pending).toEqual([]);
  });
});

describe("fetchNipPage", () => {
  // Wiki NIP pages are kind 30818 with d = "nip-46". Several authors publish
  // competing versions (probed live: fiatjaf's real 10KB page next to a
  // 7-character stub) — the page with the most substance wins the panel.
  const page = (pk: string, content: string): NostrEvent =>
    ({
      id: pk.slice(0, 8),
      kind: 30818,
      pubkey: pk,
      tags: [
        ["d", "nip-46"],
        ["title", "nip-46"],
      ],
      content,
      created_at: 1,
      sig: "s",
    }) as NostrEvent;

  it("looks the d-tags up and returns the most substantial page", async () => {
    const { subject } = controllable();
    const pending = fetchNipPage(["nip-46"]);
    await tick();
    const filter = reqMock.mock.calls[0][0] as Record<string, unknown>;
    expect(filter.kinds).toEqual([30818]);
    expect(filter["#d"]).toEqual(["nip-46"]);
    expect(filter.search).toBe("include:spam");

    subject.next(frame(page("b".repeat(64), "stub")));
    subject.next(frame(page("c".repeat(64), "# NIP-46\n\nNostr Connect lets a remote signer ".repeat(5))));
    subject.next(EOSE);
    const best = await pending;
    expect(best?.pubkey).toBe("c".repeat(64));
  });

  it("resolves null when nobody wrote the page", async () => {
    const { subject } = controllable();
    const pending = fetchNipPage(["nip-999"]);
    await tick();
    subject.next(EOSE);
    expect(await pending).toBeNull();
  });
});

describe("fetchRepoActivity", () => {
  // NIP-34: issues (1621) and patches (1617) reference the repo by an
  // "a" tag of 30617:<pubkey>:<d> (probed live). One REQ answers the repo
  // page's activity feed, newest first.
  const ADDR = "30617:" + "b".repeat(64) + ":ngit";
  const item = (id: string, kind: number, at: number): NostrEvent =>
    ({
      id,
      kind,
      pubkey: "c".repeat(64),
      tags: [
        ["a", ADDR],
        ["subject", `subject ${id}`],
      ],
      content: "",
      created_at: at,
      sig: "s",
    }) as NostrEvent;

  it("returns the repo's issues and patches newest first", async () => {
    const { subject } = controllable();
    const pending = fetchRepoActivity(ADDR);
    await tick();
    const filter = reqMock.mock.calls[0][0] as Record<string, unknown>;
    expect(filter.kinds).toEqual([1621, 1617, 1618]); // issues, patches, pull requests
    expect(filter["#a"]).toEqual([ADDR]);
    expect(filter.search).toBe("include:spam");

    subject.next(frame(item("old-issue", 1621, 100)));
    subject.next(frame(item("new-patch", 1617, 300)));
    subject.next(frame(item("mid-issue", 1621, 200)));
    subject.next(EOSE);
    const activity = await pending;
    expect(activity.map((e) => e.id)).toEqual(["new-patch", "mid-issue", "old-issue"]);
  });
});

describe("fetchPersonSets", () => {
  // Staging's best idea, our twist: a person's follow-set memberships as
  // social proof — "Verified Human · 3" means THREE exporters' webs of
  // trust vouch for them under that tag.
  const ME = "a".repeat(64);
  const set = (id: string, exporter: string, title: string): NostrEvent =>
    ({
      id,
      kind: 30000,
      pubkey: exporter,
      tags: [
        ["d", `tl-pin-${id}`],
        ["title", title],
        ["p", ME],
      ],
      content: "",
      created_at: 1,
      sig: "s",
    }) as NostrEvent;

  it("groups memberships by title and counts distinct exporters", async () => {
    const { subject } = controllable();
    const pending = fetchPersonSets(ME);
    await tick();
    const filter = reqMock.mock.calls[0][0] as Record<string, unknown>;
    expect(filter.kinds).toEqual([30000]);
    expect(filter["#p"]).toEqual([ME]);
    expect(filter.search).toBe("include:spam");

    subject.next(frame(set("s1", "1".repeat(64), "Verified Human")));
    subject.next(frame(set("s2", "2".repeat(64), "Verified Human")));
    subject.next(frame(set("s3", "3".repeat(64), "Verified Human")));
    subject.next(frame(set("s4", "1".repeat(64), "AOS 2026 Participant")));
    subject.next(
      frame({
        ...set("s5", "4".repeat(64), ""),
        tags: [
          ["d", "x"],
          ["p", ME],
        ],
      } as NostrEvent),
    ); // untitled — out
    subject.next(EOSE);
    // The sets themselves ride along (id + publisher) so a badge can open a
    // specific list's page — the most trusted publisher's — not a search.
    expect(await pending).toEqual([
      {
        title: "Verified Human",
        exporters: 3,
        exporterPubkeys: ["1".repeat(64), "2".repeat(64), "3".repeat(64)],
        sets: [
          { id: "s1", pubkey: "1".repeat(64) },
          { id: "s2", pubkey: "2".repeat(64) },
          { id: "s3", pubkey: "3".repeat(64) },
        ],
      },
      {
        title: "AOS 2026 Participant",
        exporters: 1,
        exporterPubkeys: ["1".repeat(64)],
        sets: [{ id: "s4", pubkey: "1".repeat(64) }],
      },
    ]);
  });
});

describe("fetchRepoCounts", () => {
  // NIP-45 COUNT for the repo's issues (1621) and patches (1617), keyed by the
  // repo address. A count is a number off the wire, not a page of events — the
  // right tool for the "is this repo alive?" card signal.
  it("counts issues and patches for the address, through the lens — and reads who contributed and when it was last touched", async () => {
    const addr = "30617:" + "b".repeat(64) + ":ngit";
    countMock.mockImplementation((filter: { kinds: number[] }) => of({ count: filter.kinds[0] === 1621 ? 3 : 1 }));
    const { subject } = controllable();
    const item = (id: string, kind: number, pk: string, at: number): NostrEvent =>
      ({
        id: id.padEnd(64, "0"),
        kind,
        pubkey: pk,
        tags: [["a", addr]],
        content: "",
        created_at: at,
        sig: "s",
      }) as NostrEvent;
    const pending = fetchRepoCounts(addr);
    await tick();
    const page = reqMock.mock.calls[0][0] as Record<string, unknown>;
    expect(page.kinds).toEqual([1617, 1618, 1621]);
    expect(page["#a"]).toEqual([addr]);
    expect(page.search).toBe("include:spam");
    subject.next(frame(item("p1", 1617, "1".repeat(64), 500)));
    subject.next(frame(item("p2", 1618, "2".repeat(64), 700)));
    subject.next(frame(item("p3", 1617, "1".repeat(64), 300))); // the same contributor again
    subject.next(frame(item("i1", 1621, "3".repeat(64), 900))); // an issue: activity, not a contribution
    subject.next(EOSE);
    const res = await pending;
    expect(res.issues).toBe(3);
    expect(res.patches).toBe(1);
    expect(res.contributors).toEqual(["1".repeat(64), "2".repeat(64)]);
    expect(res.lastAt).toBe(900);
    const filters = countMock.mock.calls.map((c) => c[0] as Record<string, unknown>);
    expect(filters.every((f) => (f["#a"] as string[])[0] === addr && f.search === "include:spam")).toBe(true);
    expect(filters.map((f) => (f.kinds as number[])[0]).sort()).toEqual([1617, 1621]);
    expect(leaseReleaseMock).toHaveBeenCalledTimes(1);
  });
});

describe("fetchAppReviews", () => {
  // Zap Store reviews are NIP-22 comments (kind 1111, plus a few legacy kind-1
  // notes) whose #a is the listing address. Probed 2026-09-03: 845 of them
  // corpus-wide, none with a rating tag — but each carries `v`, the version the
  // reviewer was running. Fetched through include:spam on purpose: the observer
  // lens is a set FILTER (jack's perspective drops 14 → 0), not a ranker, and
  // trust order is decided on-device where it can be labeled.
  it("returns the listing's comments with the version reviewed", async () => {
    const { subject } = controllable();
    const addr = "32267:" + "b".repeat(64) + ":com.vitorpamplona.amethyst";
    const pending = fetchAppReviews(addr);
    await tick();
    const filter = reqMock.mock.calls[0][0] as Record<string, unknown>;
    expect(filter.kinds).toEqual([1111, 1]);
    expect(filter["#a"]).toEqual([addr]);
    expect(filter.search).toBe("include:spam");
    expect(filter.limit).toBe(50);

    subject.next(
      frame({
        id: "r1",
        kind: 1111,
        pubkey: "c".repeat(64),
        created_at: 200,
        sig: "s",
        content: "love Amethyst. is my daily driver",
        tags: [
          ["a", addr],
          ["k", "32267"],
          ["v", "1.13.1"],
        ],
      } as NostrEvent),
    );
    subject.next(
      frame({
        id: "r2",
        kind: 1,
        pubkey: "d".repeat(64),
        created_at: 100,
        sig: "s",
        content: "Perfect APP!",
        tags: [["a", addr]],
      } as NostrEvent),
    );
    subject.next(EOSE);

    expect(await pending).toEqual([
      {
        id: "r1",
        pubkey: "c".repeat(64),
        text: "love Amethyst. is my daily driver",
        at: 200,
        version: "1.13.1",
        k: "32267",
        kind: 1111,
      },
      { id: "r2", pubkey: "d".repeat(64), text: "Perfect APP!", at: 100, version: null, k: null, kind: 1 },
    ]);
  });

  it("resolves empty at EOSE when nobody has commented", async () => {
    const { subject } = controllable();
    const pending = fetchAppReviews("32267:" + "b".repeat(64) + ":x");
    await tick();
    subject.next(EOSE);
    expect(await pending).toEqual([]);
  });
});

describe("fetchPersonVouches", () => {
  // Trust reviews of a person: Relay Outpost's kind-31871 vouches — addressable
  // on the subject (d = p = subject), t = vouch | identity, s = vouched, prose
  // content. Probed 2026-09-03: the same kind carries ~131 WalletScrutiny
  // attestations with a different schema, so only events that say s=vouched
  // (or a vouch/identity t) count. One voice per author: the event is
  // addressable per author+subject, so the newest wins.
  it("reads the vouches about a person, dropping foreign kind-31871 events", async () => {
    const { subject } = controllable();
    const SUBJECT = "0461".padEnd(64, "0");
    const AUTHOR = "dabe".padEnd(64, "0");
    const pending = fetchPersonVouches(SUBJECT);
    await tick();
    const filter = reqMock.mock.calls[0][0] as Record<string, unknown>;
    expect(filter.kinds).toEqual([31871]);
    expect(filter["#p"]).toEqual([SUBJECT]);
    expect(filter.search).toBe("include:spam");

    const vouch = (id: string, pubkey: string, tags: string[][], content: string, at: number): NostrEvent =>
      ({ id, kind: 31871, pubkey, tags, content, created_at: at, sig: "s" }) as NostrEvent;
    subject.next(
      frame(
        vouch(
          "v-old",
          AUTHOR,
          [
            ["d", SUBJECT],
            ["p", SUBJECT],
            ["t", "vouch"],
            ["s", "vouched"],
          ],
          "early words",
          100,
        ),
      ),
    );
    subject.next(
      frame(
        vouch(
          "v-new",
          AUTHOR,
          [
            ["d", SUBJECT],
            ["p", SUBJECT],
            ["t", "identity"],
            ["s", "vouched"],
          ],
          "✅ This account is the real Alex Gleason.",
          200,
        ),
      ),
    );
    subject.next(
      frame(
        vouch(
          "ws",
          "9".repeat(64),
          [
            ["d", `npub1x:${"e".repeat(64)}`],
            ["p", SUBJECT],
            ["validity", "valid"],
            ["c", "walletscrutiny"],
          ],
          "",
          300,
        ),
      ),
    );
    subject.next(
      frame(
        vouch(
          "untyped",
          "8".repeat(64),
          [
            ["d", SUBJECT],
            ["p", SUBJECT],
            ["s", "vouched"],
          ],
          "solid dev",
          150,
        ),
      ),
    );
    subject.next(EOSE);

    expect(await pending).toEqual([
      { id: "v-new", pubkey: AUTHOR, type: "identity", text: "✅ This account is the real Alex Gleason.", at: 200 },
      { id: "untyped", pubkey: "8".repeat(64), type: "vouch", text: "solid dev", at: 150 },
    ]);
  });
});

describe("fetchVouchReplies", () => {
  // The reviewed person may answer a vouch publicly: a NIP-22 comment (kind
  // 1111) pointing at the vouch with K=31871. Latest reply per vouch.
  it("returns the newest reply per vouch id", async () => {
    const { subject } = controllable();
    const pending = fetchVouchReplies(["v1", "v2"]);
    await tick();
    const filter = reqMock.mock.calls[0][0] as Record<string, unknown>;
    expect(filter.kinds).toEqual([1111]);
    expect(filter["#e"]).toEqual(["v1", "v2"]);
    expect(filter["#K"]).toEqual(["31871"]);
    const reply = (id: string, e: string, content: string, at: number): NostrEvent =>
      ({
        id,
        kind: 1111,
        pubkey: "c".repeat(64),
        tags: [
          ["E", e],
          ["e", e],
          ["K", "31871"],
          ["k", "31871"],
        ],
        content,
        created_at: at,
        sig: "s",
      }) as NostrEvent;
    subject.next(frame(reply("r1", "v1", "thanks!", 10)));
    subject.next(frame(reply("r2", "v1", "thanks again!", 20)));
    subject.next(EOSE);
    const replies = await pending;
    expect(replies.get("v1")).toEqual({ id: "r2", pubkey: "c".repeat(64), text: "thanks again!", at: 20 });
    expect(replies.has("v2")).toBe(false);
  });

  it("asks nothing for no vouches", async () => {
    expect((await fetchVouchReplies([])).size).toBe(0);
    expect(reqMock).not.toHaveBeenCalled();
  });
});

describe("bolt11Msats — an invoice's amount from its human-readable part", () => {
  it("reads each multiplier, and no amount as none", () => {
    expect(bolt11Msats("lnbc2500u1pvjluez")).toBe(250_000_000); // 2500 µBTC = 250k sats
    expect(bolt11Msats("lnbc10n1pjx")).toBe(1_000); // 1 sat
    expect(bolt11Msats("lnbc1m1pjx")).toBe(100_000_000);
    expect(bolt11Msats("lnbc1pvjluez")).toBeNull(); // no amount
    expect(bolt11Msats("not an invoice")).toBeNull();
    expect(bolt11Msats(undefined)).toBeNull();
  });
});

describe("parseZapReceipt", () => {
  const receipt = (tags: string[][], content = "") =>
    ({ id: "r", kind: 9735, pubkey: "e".repeat(64), created_at: 1, sig: "s", content, tags }) as NostrEvent;
  const request = (amount?: string, pubkey = "c".repeat(64)) =>
    JSON.stringify({ kind: 9734, pubkey, content: "gm", tags: amount ? [["amount", amount]] : [] });

  it("counts what the invoice was for, not what the request asked", () => {
    expect(
      parseZapReceipt(
        receipt([
          ["bolt11", "lnbc10n1pjx"],
          ["description", request("1000")],
        ]),
      ).msats,
    ).toBe(1_000);
    // Asked for 100M sats, invoiced 1 sat: the two must match, so it counts nothing.
    expect(
      parseZapReceipt(
        receipt([
          ["bolt11", "lnbc10n1pjx"],
          ["description", request("100000000000")],
        ]),
      ).msats,
    ).toBeNull();
    // A request amount with no invoice is only a claim.
    expect(parseZapReceipt(receipt([["description", request("5000")]])).msats).toBeNull();
  });

  it("reads the memo from the request when it carries one, never the receipt's own content", () => {
    expect(parseZapReceipt(receipt([["description", request()]], "I endorse scam.example")).memo).toBe("gm");
    expect(parseZapReceipt(receipt([], "thanks")).memo).toBe("thanks");
  });

  it("names the zapper only by a 64-hex key", () => {
    expect(parseZapReceipt(receipt([["P", "abc"]])).pubkey).toBeNull();
    expect(parseZapReceipt(receipt([["description", request(undefined, "C".repeat(64))]])).pubkey).toBe("c".repeat(64));
  });
});

describe("fetchGoalProgress", () => {
  const goal = "9".repeat(64);
  const receipt = (id: string, zapper: string, invoice: string) =>
    ({
      id,
      kind: 9735,
      pubkey: "e".repeat(64),
      created_at: 1,
      sig: "s",
      content: "",
      tags: [
        ["e", goal],
        ["P", zapper],
        ["bolt11", invoice],
      ],
    }) as NostrEvent;

  it("sums each goal's receipts, and a finished answer is complete", async () => {
    const { subject } = controllable();
    const pending = fetchGoalProgress([goal, "8".repeat(64)]);
    await tick();
    expect((reqMock.mock.calls[0][0] as Record<string, unknown>)["#e"]).toEqual([goal, "8".repeat(64)]);
    subject.next(frame(receipt("r1", "a".repeat(64), "lnbc10u1pjx")));
    subject.next(frame(receipt("r2", "b".repeat(64), "lnbc20u1pjx")));
    subject.next(frame(receipt("r2", "b".repeat(64), "lnbc20u1pjx"))); // the same receipt twice counts once
    subject.next(EOSE);
    const { byGoal, complete } = await pending;
    expect(complete).toBe(true);
    expect(byGoal.get(goal)).toEqual({ sats: 3_000, zappers: ["a".repeat(64), "b".repeat(64)] });
    expect(byGoal.has("8".repeat(64))).toBe(false);
  });

  it("leaves out receipts after the goal's closed_at (NIP-75)", async () => {
    const { subject } = controllable();
    const pending = fetchGoalProgress([goal], 5000, new Map([[goal, 1]]));
    await tick();
    subject.next(frame(receipt("r1", "a".repeat(64), "lnbc10u1pjx")));
    subject.next(frame({ ...receipt("r2", "b".repeat(64), "lnbc20u1pjx"), created_at: 2 }));
    subject.next(EOSE);
    expect((await pending).byGoal.get(goal)).toEqual({ sats: 1_000, zappers: ["a".repeat(64)] });
  });

  it("an answer cut short by the deadline is not complete", async () => {
    vi.useFakeTimers();
    try {
      controllable();
      const pending = fetchGoalProgress([goal], 100);
      await vi.advanceTimersByTimeAsync(150);
      expect((await pending).complete).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("fetchFromSearch", () => {
  it("merges its filters, newest first, and a failing stream settles at once instead of at the deadline", async () => {
    const { subject } = controllable();
    const good = reqMock.getMockImplementation()!;
    let call = 0;
    reqMock.mockImplementation((...args: unknown[]) =>
      call++ === 0 ? throwError(() => new Error("closed")) : (good as (...a: unknown[]) => unknown)(...args),
    );
    const started = Date.now();
    const pending = fetchFromSearch([{ kinds: [1] }, { kinds: [7] }], { timeoutMs: 60_000 });
    await tick();
    // Kind 7, which the second filter asks for: an event that answers neither is no answer.
    subject.next(frame({ ...ev("old", 7), created_at: 1 }));
    subject.next(frame({ ...ev("new", 7), created_at: 2 }));
    subject.next(EOSE);
    expect((await pending).map((e) => e.id)).toEqual(["new", "old"]);
    expect(Date.now() - started).toBeLessThan(5_000);
  });
});

describe("fetchByAddress", () => {
  it("asks one cross-product filter and returns only the coordinates asked, newest version of each", async () => {
    const { subject } = controllable();
    const a = "a".repeat(64);
    const b = "b".repeat(64);
    const pending = fetchByAddress([`31923:${a}:x`, `36787:${b}:y`, "not:a:coord"]);
    await tick();
    const filter = reqMock.mock.calls[0][0] as Record<string, unknown>;
    expect(filter.kinds).toEqual([31923, 36787]);
    expect(filter.authors).toEqual([a, b]);
    expect(filter["#d"]).toEqual(["x", "y"]);
    const at = (id: string, kind: number, pubkey: string, d: string, created_at: number) =>
      ({ id, kind, pubkey, created_at, sig: "s", content: "", tags: [["d", d]] }) as NostrEvent;
    subject.next(frame(at("old", 31923, a, "x", 1)));
    subject.next(frame(at("new", 31923, a, "x", 2)));
    subject.next(frame(at("stray", 31923, b, "y", 3))); // matches the cross-product, asked by nobody
    subject.next(EOSE);
    const found = await pending;
    expect([...found.keys()]).toEqual([`31923:${a}:x`]);
    expect(found.get(`31923:${a}:x`)?.id).toBe("new");
  });
});

describe("fetchAppZaps", () => {
  // Zaps to an app (kind 9735, #a = listing address; Amethyst has 101). The
  // zapper is the receipt's `P` tag — older receipts only carry it inside the
  // embedded zap request (`description`). Many carry a memo ("love amethyst")
  // in the request content, which makes a zap a micro-review. The receipt's
  // `e` points at the APK's file-metadata event, not the release — ignored.
  it("parses zapper and memo, falling back to the embedded zap request", async () => {
    const { subject } = controllable();
    const addr = "32267:" + "b".repeat(64) + ":com.vitorpamplona.amethyst";
    const pending = fetchAppZaps(addr);
    await tick();
    const filter = reqMock.mock.calls[0][0] as Record<string, unknown>;
    expect(filter.kinds).toEqual([9735]);
    expect(filter["#a"]).toEqual([addr]);
    expect(filter.search).toBe("include:spam");

    const zapper = "c".repeat(64);
    const other = "d".repeat(64);
    const request = (pubkey: string, content: string) => JSON.stringify({ kind: 9734, pubkey, content, tags: [] });
    subject.next(
      frame({
        id: "z1",
        kind: 9735,
        pubkey: "e".repeat(64),
        created_at: 300,
        sig: "s",
        content: "",
        tags: [
          ["a", addr],
          ["P", zapper],
          ["description", request(other, "love amethyst how it is")],
        ],
      } as NostrEvent),
    );
    subject.next(
      frame({
        id: "z2",
        kind: 9735,
        pubkey: "e".repeat(64),
        created_at: 200,
        sig: "s",
        content: "",
        tags: [
          ["a", addr],
          ["description", request(other, "")],
        ],
      } as NostrEvent),
    );
    subject.next(
      frame({
        id: "z3",
        kind: 9735,
        pubkey: "e".repeat(64),
        created_at: 100,
        sig: "s",
        content: "",
        tags: [
          ["a", addr],
          ["description", "not json"],
        ],
      } as NostrEvent),
    );
    subject.next(EOSE);

    expect(await pending).toEqual([
      { id: "z1", pubkey: zapper, memo: "love amethyst how it is", at: 300 },
      { id: "z2", pubkey: other, memo: "", at: 200 },
      { id: "z3", pubkey: null, memo: "", at: 100 },
    ]);
  });
});

describe("fetchAppEndorsementCounts", () => {
  // The numbers on an app card — reviews, zaps, and how many curated app
  // collections (kind 30267) feature it — as three NIP-45 COUNTs keyed by the
  // listing address. Counts, not pages: a card must not pay for events.
  it("counts reviews, zaps and collections for the address", async () => {
    const addr = "32267:" + "b".repeat(64) + ":com.vitorpamplona.amethyst";
    const byKind: Record<number, number> = { 1111: 14, 9735: 101, 30267: 46 };
    countMock.mockImplementation((filter: { kinds: number[] }) => of({ count: byKind[filter.kinds[0]] ?? 0 }));
    const res = await fetchAppEndorsementCounts(addr);
    expect(res).toEqual({ reviews: 14, zaps: 101, collections: 46 });
    const filters = countMock.mock.calls.map((c) => c[0] as Record<string, unknown>);
    expect(filters).toHaveLength(3);
    expect(filters.every((f) => (f["#a"] as string[])[0] === addr && f.search === "include:spam")).toBe(true);
    expect(filters.map((f) => f.kinds as number[])).toEqual(expect.arrayContaining([[1111, 1], [9735], [30267]]));
    expect(leaseMock).toHaveBeenCalledTimes(1);
    expect(leaseReleaseMock).toHaveBeenCalledTimes(1);
  });
});

// The home feed: "what's happening now" means the last 24 hours, to the
// second — not the day-precision since:YYYY-MM-DD the query grammar offers.
describe("searchStream since", () => {
  it("passes an epoch `since` straight into the NIP-01 filter", async () => {
    searchStream("", { tab: "notes", pov: "nosfabrica", since: 1_760_000_000 }, () => {});
    await vi.waitFor(() => expect(reqMock).toHaveBeenCalledTimes(1));
    const filter = asked() as { since?: number; search: string };
    expect(filter.since).toBe(1_760_000_000);
    expect(filter.search).toBe("observer:" + "f".repeat(64));
  });
});

// Engagement the relay can count today (probed 2026-09-03): zaps (kind 9735)
// and replies (kinds 1 / 1111) that `e`-tag the note. Reactions and reposts
// aren't indexed — RELAY-ASKS. Two COUNTs per note, never a page of events.
describe("fetchNoteEngagement", () => {
  it("counts zaps and replies for a note", async () => {
    const id = "e".repeat(64);
    countMock.mockImplementation((filter: { kinds: number[] }) => of({ count: filter.kinds[0] === 9735 ? 12 : 4 }));
    const res = await fetchNoteEngagement(id);
    expect(res).toEqual({ zaps: 12, replies: 4 });
    const filters = countMock.mock.calls.map((c) => c[0] as Record<string, unknown>);
    expect(filters).toHaveLength(2);
    expect(filters.every((f) => (f["#e"] as string[])[0] === id && f.search === "include:spam")).toBe(true);
    expect(filters.map((f) => f.kinds as number[])).toEqual(expect.arrayContaining([[9735], [1, 1111]]));
  });

  it("a failed COUNT reads as zero, never a rejection", async () => {
    countMock.mockImplementation(() => throwError(() => new Error("relay closed")));
    await expect(fetchNoteEngagement("e".repeat(64))).resolves.toEqual({ zaps: 0, replies: 0 });
    expect(leaseReleaseMock).toHaveBeenCalledTimes(1);
  });

  // The relay works a socket's requests as a queue: a page of notes' COUNTs on the search's own
  // socket stood in front of the next REQ and every suggestion.
  it("asks on the shared side socket, not the search's own, and gives it back once answered", async () => {
    const sideCount = vi.fn(() => of({ count: 2 }));
    leaseMock.mockReturnValueOnce({
      relay: { count: sideCount, req: (...args: unknown[]) => reqMock(...args), connected: true, lastMessageAt: 0 },
      release: () => leaseReleaseMock(),
    });
    await expect(fetchNoteEngagement("e".repeat(64))).resolves.toEqual({ zaps: 2, replies: 2 });
    expect(sideCount).toHaveBeenCalledTimes(2);
    expect(countMock).not.toHaveBeenCalled();
    expect(leaseReleaseMock).toHaveBeenCalledTimes(1);
  });
});

// The home feed's New releases band: one REQ for the listings behind the
// week's releases, keyed by address, newest version of each listing kept.
describe("fetchAppsByAddress", () => {
  it("asks for the listings by author + d in one REQ and keys them by address", async () => {
    const pk = "b".repeat(64);
    const listing = {
      id: "L1",
      kind: 32267,
      pubkey: pk,
      created_at: 5,
      content: "",
      sig: "s",
      tags: [
        ["d", "net.primal.android"],
        ["name", "Primal"],
      ],
    } as NostrEvent;
    const older = { ...listing, id: "L0", created_at: 1 } as NostrEvent;
    reqMock.mockImplementation(() =>
      of(frame(older), frame(listing), { type: "EOSE", from: "wss://x", id: "s" } as ReqFrame),
    );
    const map = await fetchAppsByAddress([`32267:${pk}:net.primal.android`, "junk"]);
    expect([...map.keys()]).toEqual([`32267:${pk}:net.primal.android`]);
    expect(map.get(`32267:${pk}:net.primal.android`)?.id).toBe("L1");
    const filter = reqMock.mock.calls[0][0] as Record<string, unknown>;
    expect(filter).toMatchObject({
      kinds: [32267],
      authors: [pk],
      "#d": ["net.primal.android"],
      search: "include:spam",
    });
  });

  // Every answer is one the filter asked for: a listing by someone else under the same d,
  // sent back by a lax relay, is not that author's app.
  it("keeps only listings that answer what was asked", async () => {
    const pk = "b".repeat(64);
    const stranger = "c".repeat(64);
    const listing = (id: string, pubkey: string, kind = 32267) =>
      ({ id, kind, pubkey, created_at: 5, content: "", sig: "s", tags: [["d", "net.primal.android"]] }) as NostrEvent;
    reqMock.mockImplementation(() =>
      of(frame(listing("S1", stranger)), frame(listing("N1", pk, 1)), frame(listing("L1", pk)), {
        type: "EOSE",
        from: "wss://x",
        id: "s",
      } as ReqFrame),
    );
    const map = await fetchAppsByAddress([`32267:${pk}:net.primal.android`]);
    expect([...map.values()].map((e) => e.id)).toEqual(["L1"]);
  });
});

describe("zapStoreUrl", () => {
  // Where you actually GET an app: Zap Store's page for the listing, keyed by
  // its naddr (probed: zapstore.dev/apps/<naddr> → 200). Zap Store verifies
  // the APK signature against the developer's Nostr key — the trust story.
  it("builds the Zap Store page for a listing", () => {
    const listing = { kind: 32267, pubkey: "b".repeat(64), tags: [["d", "net.primal.android"]] } as NostrEvent;
    const url = zapStoreUrl(listing)!;
    expect(url.startsWith("https://zapstore.dev/apps/naddr1")).toBe(true);
    const decoded = nip19.decode(url.slice("https://zapstore.dev/apps/".length));
    expect(decoded.type).toBe("naddr");
    expect((decoded.data as { identifier: string; kind: number }).identifier).toBe("net.primal.android");
    expect((decoded.data as { kind: number }).kind).toBe(32267);
  });

  it("is null for a listing without a d identifier", () => {
    expect(zapStoreUrl({ kind: 32267, pubkey: "b".repeat(64), tags: [] })).toBeNull();
  });
});

describe("fetchReleaseAsset", () => {
  // The APK lives in a kind-3063 asset event on the Zap Store relay (probed
  // live: Primal's carried url, m, size 160171130, version, x). One REQ by
  // the release's e-tag ids, parsed into the download link the page shows.
  it("resolves the release's asset — url, mime, size, version, hash", async () => {
    const subject = new Subject<ReqFrame>();
    zapReqMock.mockImplementation(() => subject.asObservable());
    const pending = fetchReleaseAsset(["asset-1"]);
    await tick();
    expect(zapReqMock).toHaveBeenCalledTimes(1);
    expect((zapReqMock.mock.calls[0][0] as { ids: string[] }).ids).toEqual(["asset-1"]);

    subject.next(
      frame({
        id: "asset-1",
        kind: 3063,
        pubkey: "b".repeat(64),
        created_at: 1,
        sig: "s",
        content: "",
        tags: [
          ["url", "https://github.com/PrimalHQ/primal-android-app/releases/download/3.5.25/primal-3.5.25.apk"],
          ["m", "application/vnd.android.package-archive"],
          ["size", "160171130"],
          ["version", "3.5.25"],
          ["x", "6f5b89be7abb"],
        ],
      } as NostrEvent),
    );
    subject.next(EOSE);
    expect(await pending).toEqual({
      url: "https://github.com/PrimalHQ/primal-android-app/releases/download/3.5.25/primal-3.5.25.apk",
      mime: "application/vnd.android.package-archive",
      size: 160171130,
      version: "3.5.25",
      hash: "6f5b89be7abb",
    });
  });

  it("is null when the relay has no asset for those ids", async () => {
    const subject = new Subject<ReqFrame>();
    zapReqMock.mockImplementation(() => subject.asObservable());
    const pending = fetchReleaseAsset(["nope"]);
    await tick();
    subject.next(EOSE);
    expect(await pending).toBeNull();
  });

  it("asks for nothing when the release has no assets", async () => {
    expect(await fetchReleaseAsset([])).toBeNull();
    expect(zapReqMock).not.toHaveBeenCalled();
  });
});

describe("fetchSimilarApps", () => {
  // Category t-tags → sibling listings. Self excluded, replaceable dupes
  // collapsed by address, best tag-overlap first.
  const app = (pk: string, d: string, tags: string[], at = 1): NostrEvent =>
    ({
      id: d,
      kind: 32267,
      pubkey: pk,
      tags: [["d", d], ["name", d], ...tags.map((t) => ["t", t])],
      content: "",
      created_at: at,
      sig: "s",
    }) as NostrEvent;

  it("returns tag-mates, deduped by address, without the app itself", async () => {
    const { subject } = controllable();
    const self = app("a".repeat(64), "net.primal.android", ["nostr-client"]);
    const pending = fetchSimilarApps(["nostr-client", "android"], appAddress(self));
    await tick();
    const filter = reqMock.mock.calls[0][0] as Record<string, unknown>;
    expect(filter.kinds).toEqual([32267]);
    expect(filter["#t"]).toEqual(["nostr-client", "android"]);
    expect(filter.search).toBe("include:spam");

    subject.next(frame(self)); // the app's own listing — dropped
    subject.next(frame(app("c".repeat(64), "com.amethyst", ["nostr-client", "android"])));
    subject.next(frame(app("d".repeat(64), "com.wisp", ["android"])));
    subject.next(frame(app("c".repeat(64), "com.amethyst", ["nostr-client", "android"], 2))); // dupe addr
    subject.next(EOSE);
    const similar = await pending;
    // Two shared tags beat one; self and the duplicate are gone.
    expect(similar.map((e) => e.tags.find((t) => t[0] === "d")?.[1])).toEqual(["com.amethyst", "com.wisp"]);
  });
});

describe("fetchSimilarListings", () => {
  // A listing's categories → other sellers' listings in them. The seller's
  // own items have their own row on the page, so they stay out; edits of
  // one listing collapse to the newest; best category overlap first.
  const listing = (pk: string, d: string, tags: string[], at = 1): NostrEvent =>
    ({
      id: `${d}-${at}`,
      kind: 30402,
      pubkey: pk,
      tags: [["d", d], ["title", d], ["price", "10", "USD"], ...tags.map((t) => ["t", t])],
      content: "",
      created_at: at,
      sig: "s",
    }) as NostrEvent;

  it("returns other sellers' listings sharing a category, best overlap first — never the listing itself or its seller's", async () => {
    const { subject } = controllable();
    const me = "a".repeat(64);
    const pending = fetchSimilarListings(["mugs", "bitcoin"], `30402:${me}:mug-1`, { excludePubkey: me });
    await tick();
    const filter = reqMock.mock.calls[0][0] as Record<string, unknown>;
    expect(filter.kinds).toEqual([30402]);
    expect(filter["#t"]).toEqual(["mugs", "bitcoin"]);
    expect(filter.search).toBe("include:spam");

    subject.next(frame(listing(me, "mug-1", ["mugs", "bitcoin"]))); // the listing itself
    subject.next(frame(listing(me, "mug-2", ["mugs", "bitcoin"]))); // same seller — has its own row
    subject.next(frame(listing("c".repeat(64), "cup", ["mugs"])));
    subject.next(frame(listing("d".repeat(64), "stein", ["mugs", "bitcoin"])));
    subject.next(frame(listing("d".repeat(64), "stein", ["mugs", "bitcoin"], 2))); // a newer edit of the same listing
    subject.next(EOSE);
    const similar = await pending;
    expect(similar.map((e) => e.tags.find((t) => t[0] === "d")?.[1])).toEqual(["stein", "cup"]);
    expect(similar[0].created_at).toBe(2);
  });
  // Staci's soap (2026-09-24): the relay's first 40 in "Health & Beauty" were
  // all hers, so dropping the seller left nothing similar — while the relay
  // held 53 from other sellers just past that window.
  it("asks deep enough that one prolific seller cannot fill the window and leave nothing similar", async () => {
    const { subject } = controllable();
    const me = "a".repeat(64);
    const pending = fetchSimilarListings(["soap"], `30402:${me}:soap-1`, { excludePubkey: me });
    await tick();
    const filter = reqMock.mock.calls[0][0] as { limit: number };
    expect(filter.limit).toBeGreaterThanOrEqual(150);
    for (let i = 0; i < 40; i++) subject.next(frame(listing(me, `mine-${i}`, ["soap"], i)));
    subject.next(frame(listing("c".repeat(64), "bar", ["soap"], 50)));
    subject.next(EOSE);
    expect((await pending).map((e) => e.pubkey)).toEqual(["c".repeat(64)]);
  });
});

describe("fetchCommentsByAddress", () => {
  // NIP-22 comments name their root by coordinate (#A / #a) or id (#E / #e).
  // The search relay indexes them but refuses a filter without a lens, so
  // every request rides include:spam. One comment, however many ways it was
  // tagged, is one comment.
  const comment = (id: string, tags: string[][]): NostrEvent =>
    ({
      id: id.padEnd(64, "0"),
      kind: 1111,
      pubkey: "c".repeat(64),
      tags,
      content: `c-${id}`,
      created_at: 1,
      sig: "s",
    }) as NostrEvent;

  it("asks by coordinate and by id, under the lens, and dedupes", async () => {
    const { subject } = controllable();
    const addr = "30402:" + "b".repeat(64) + ":obscura-vpn";
    const rootId = "e".repeat(64);
    const pending = fetchCommentsByAddress(addr, rootId);
    await tick();
    const filters = reqMock.mock.calls.map((c) => c[0] as Record<string, unknown>);
    expect(filters).toHaveLength(4);
    expect(filters.every((f) => f.search === "include:spam")).toBe(true);
    expect(filters.find((f) => f["#A"])?.["#A"]).toEqual([addr]);
    expect(filters.find((f) => f["#a"])?.["#a"]).toEqual([addr]);
    expect(filters.find((f) => f["#E"])?.["#E"]).toEqual([rootId]);
    expect(filters.find((f) => f["#e"])?.["#e"]).toEqual([rootId]);

    subject.next(
      frame(
        comment("q1", [
          ["A", addr],
          ["K", "30402"],
        ]),
      ),
    );
    subject.next(
      frame(
        comment("q1", [
          ["A", addr],
          ["K", "30402"],
        ]),
      ),
    ); // the same comment, arriving again
    subject.next(
      frame(
        comment("q2", [
          ["E", rootId],
          ["e", rootId],
        ]),
      ),
    );
    subject.next(EOSE);
    const comments = await pending;
    expect(comments.map((c) => c.content).sort()).toEqual(["c-q1", "c-q2"]);
  });
});

describe("fetchGitStatuses", () => {
  // One request for a page of issues and patches: status events reference
  // their item by a root e-tag; the newest per item wins.
  const status = (id: string, kind: number, target: string, at: number): NostrEvent =>
    ({
      id: id.padEnd(64, "0"),
      kind,
      pubkey: "m".repeat(64),
      tags: [
        ["e", target, "wss://x", "root"],
        ["a", "30617:" + "a".repeat(64) + ":repo"],
      ],
      content: "",
      created_at: at,
      sig: "s",
    }) as NostrEvent;

  it("asks for every status kind by the items' ids, under the lens, and keeps the newest per item", async () => {
    const { subject } = controllable();
    const issue = "1".repeat(64),
      patch = "2".repeat(64),
      quiet = "3".repeat(64);
    // Held items, by the status author: whose status counts is the next block's question.
    const pending = fetchGitStatuses([issue, patch, quiet].map((id) => ev(id, 1621, "m".repeat(64))));
    await tick();
    const filter = reqMock.mock.calls[0][0] as Record<string, unknown>;
    expect(filter.kinds).toEqual([1630, 1631, 1632, 1633]);
    expect(filter["#e"]).toEqual([issue, patch, quiet]);
    expect(filter.search).toBe("include:spam");

    subject.next(frame(status("s1", 1630, issue, 100)));
    subject.next(frame(status("s2", 1632, issue, 200))); // closed later — wins
    subject.next(frame(status("s3", 1631, patch, 150)));
    subject.next(frame(status("s0", 1630, issue, 50))); // an older reopen, ignored
    subject.next(EOSE);
    const statuses = await pending;
    expect(statuses.get(issue)).toEqual({ kind: 1632, at: 200 });
    expect(statuses.get(patch)).toEqual({ kind: 1631, at: 150 });
    expect(statuses.has(quiet)).toBe(false);
  });

  it("reads the item from the e marked root, and a 1631's reply-marked revision, never another e (NIP-34)", async () => {
    const { subject } = controllable();
    const issue = "1".repeat(64),
      revision = "2".repeat(64),
      mentioned = "3".repeat(64);
    const pending = fetchGitStatuses([issue, revision, mentioned].map((id) => ev(id, 1621, "m".repeat(64))));
    await tick();
    const merged = status("s1", 1631, issue, 100);
    merged.tags.push(["e", revision, "", "reply"], ["e", mentioned]);
    const closed = status("s2", 1632, issue, 90);
    closed.tags.push(["e", mentioned, "", "reply"]);
    subject.next(frame(merged));
    subject.next(frame(closed));
    subject.next(EOSE);
    const statuses = await pending;
    expect(statuses.get(issue)).toEqual({ kind: 1631, at: 100 });
    expect(statuses.get(revision)).toEqual({ kind: 1631, at: 100 });
    // Unmarked, or a revision of a status that is not 1631: names nothing.
    expect(statuses.has(mentioned)).toBe(false);
  });

  // NIP-34: "the most recent Status event from either the issue/patch author or a maintainer is
  // considered valid". The maintainers are the repo announcement's author and its `maintainers`.
  describe("whose status counts", () => {
    const AUTHOR = "1".repeat(64);
    const OWNER = "a".repeat(64);
    const MAINTAINER = "b".repeat(64);
    const STRANGER = "c".repeat(64);
    const REPO = `30617:${OWNER}:repo`;
    const issue = { ...ev("9".repeat(64), 1621, AUTHOR), tags: [["a", REPO]] } as NostrEvent;
    const by = (id: string, kind: number, pubkey: string, at: number) =>
      ({ ...status(id, kind, issue.id, at), pubkey }) as NostrEvent;

    it("a stranger's newer status does not count; the author's and the repo owner's do", async () => {
      const { subject } = controllable();
      const pending = fetchGitStatuses([issue]);
      await tick();
      subject.next(frame(by("s1", 1632, AUTHOR, 100)));
      subject.next(frame(by("s2", 1631, OWNER, 200)));
      subject.next(frame(by("s3", 1630, STRANGER, 300)));
      subject.next(EOSE);
      expect((await pending).get(issue.id)).toEqual({ kind: 1631, at: 200 });
    });

    it("a maintainer the announcement names counts, read from the relay when the store has no announcement", async () => {
      const { subject } = controllable();
      const pending = fetchGitStatuses([issue]);
      await tick();
      expect(askedFilters(1)[0]).toMatchObject({ kinds: [30617], authors: [OWNER], "#d": ["repo"] });
      subject.next(frame(by("s1", 1630, AUTHOR, 100)));
      subject.next(frame(by("s2", 1632, MAINTAINER, 200)));
      subject.next(
        frame({
          ...ev("r".repeat(64), 30617, OWNER),
          tags: [
            ["d", "repo"],
            ["maintainers", MAINTAINER],
          ],
        } as NostrEvent),
      );
      subject.next(EOSE);
      expect((await pending).get(issue.id)).toEqual({ kind: 1632, at: 200 });
    });

    it("an item given by id that the store doesn't hold is asked for, and a stranger's status still doesn't count", async () => {
      const { subject } = controllable();
      const pending = fetchGitStatuses([issue.id]);
      await tick();
      expect(reqMock.mock.calls.map((c) => (Array.isArray(c[0]) ? c[0][0] : c[0]))).toContainEqual(
        expect.objectContaining({ ids: [issue.id], search: "include:spam" }),
      );
      subject.next(frame(issue));
      subject.next(frame(by("s1", 1632, AUTHOR, 100)));
      subject.next(frame(by("s2", 1630, STRANGER, 300)));
      subject.next(EOSE);
      await tick();
      subject.next(EOSE); // the repo's announcement, asked once the item named it
      expect((await pending).get(issue.id)).toEqual({ kind: 1632, at: 100 });
    });

    it("an item nobody has: no status counts, since whose it is can't be told", async () => {
      const { subject } = controllable();
      const pending = fetchGitStatuses([issue.id]);
      await tick();
      subject.next(frame(by("s1", 1632, STRANGER, 300)));
      subject.next(EOSE);
      expect((await pending).has(issue.id)).toBe(false);
    });
  });

  it("asks nothing for an empty page", async () => {
    controllable();
    expect((await fetchGitStatuses([])).size).toBe(0);
    expect(reqMock).not.toHaveBeenCalled();
  });
});

describe("fetchGitCommentCounts", () => {
  // NIP-22 comments on an issue name it in an uppercase E (root) tag; one
  // request per page tallies them per issue.
  const comment = (id: string, root: string): NostrEvent =>
    ({
      id: id.padEnd(64, "0"),
      kind: 1111,
      pubkey: "c".repeat(64),
      tags: [
        ["E", root, "", "root"],
        ["K", "1621"],
        ["e", root],
        ["k", "1621"],
      ],
      content: "…",
      created_at: 1,
      sig: "s",
    }) as NostrEvent;

  it("asks by the issues' ids under the lens and counts comments per issue, once each", async () => {
    const { subject } = controllable();
    const a = "1".repeat(64),
      b = "2".repeat(64),
      quiet = "3".repeat(64);
    const pending = fetchGitCommentCounts([a, b, quiet]);
    await tick();
    const filter = reqMock.mock.calls[0][0] as Record<string, unknown>;
    expect(filter.kinds).toEqual([1111]);
    expect(filter["#E"]).toEqual([a, b, quiet]);
    expect(filter.search).toBe("include:spam");
    subject.next(frame(comment("c1", a)));
    subject.next(frame(comment("c2", a)));
    subject.next(frame(comment("c2", a))); // the same comment again
    subject.next(frame(comment("c3", b)));
    subject.next(EOSE);
    const counts = await pending;
    expect(counts.get(a)).toBe(2);
    expect(counts.get(b)).toBe(1);
    expect(counts.get(quiet)).toBeUndefined();
  });
});

describe("fetchRepoForks", () => {
  // Announcements sharing an earliest unique commit are one codebase. The
  // relay answers a #r filter on the commit; the repo itself is left out and
  // one announcement per maintainer counts once.
  const repo = (pk: string, d: string, euc: string, at = 1): NostrEvent =>
    ({
      id: `${d}-${at}`.padEnd(64, "0"),
      kind: 30617,
      pubkey: pk,
      tags: [
        ["d", d],
        ["name", d],
        ["r", euc, "euc"],
      ],
      content: "",
      created_at: at,
      sig: "s",
    }) as NostrEvent;

  it("returns the other announcements of the same codebase, deduped by maintainer", async () => {
    const { subject } = controllable();
    const euc = "2cfca0e64c2270bf7f1086c66db810c453fea187";
    const me = "a".repeat(64);
    const pending = fetchRepoForks(euc, `30617:${me}:gitnostr`);
    await tick();
    const filter = reqMock.mock.calls[0][0] as Record<string, unknown>;
    expect(filter.kinds).toEqual([30617]);
    expect(filter["#r"]).toEqual([euc]);
    expect(filter.search).toBe("include:spam");
    subject.next(frame(repo(me, "gitnostr", euc))); // itself
    subject.next(frame(repo("b".repeat(64), "gitnostr", euc, 1)));
    subject.next(frame(repo("b".repeat(64), "gitnostr", euc, 2))); // a newer edit by the same maintainer
    subject.next(frame(repo("c".repeat(64), "gitnostr-fork", euc)));
    subject.next(EOSE);
    const forks = await pending;
    expect(forks.map((f) => f.pubkey.slice(0, 1))).toEqual(["b", "c"]);
    expect(forks[0].created_at).toBe(2);
  });
});

describe("fetchRepoByAddress", () => {
  it("resolves a 30617 coordinate to its newest announcement, or null", async () => {
    const { subject } = controllable();
    const pk = "b".repeat(64);
    const pending = fetchRepoByAddress(`30617:${pk}:ngit`);
    await tick();
    const filter = reqMock.mock.calls[0][0] as Record<string, unknown>;
    expect(filter.kinds).toEqual([30617]);
    expect(filter.authors).toEqual([pk]);
    expect(filter["#d"]).toEqual(["ngit"]);
    expect(filter.search).toBe("include:spam");
    subject.next(
      frame({
        id: "1".repeat(64),
        kind: 30617,
        pubkey: pk,
        tags: [["d", "ngit"]],
        content: "",
        created_at: 1,
        sig: "s",
      } as NostrEvent),
    );
    subject.next(
      frame({
        id: "2".repeat(64),
        kind: 30617,
        pubkey: pk,
        tags: [["d", "ngit"]],
        content: "",
        created_at: 5,
        sig: "s",
      } as NostrEvent),
    );
    subject.next(EOSE);
    expect((await pending)?.id).toBe("2".repeat(64));
    expect(await fetchRepoByAddress("not-a-coordinate")).toBeNull();
  });
});

describe("fetchEventRsvps", () => {
  // NIP-52 RSVPs (kind 31925) name their event by coordinate and carry a
  // status. One request per page; a person's newest answer is the one that
  // counts; "going" is the accepted ones, faces newest first.
  const rsvp = (id: string, addr: string, pk: string, status: string, at: number): NostrEvent =>
    ({
      id: id.padEnd(64, "0"),
      kind: 31925,
      pubkey: pk,
      tags: [
        ["a", addr],
        ["status", status],
        ["d", id],
      ],
      content: "",
      created_at: at,
      sig: "s",
    }) as NostrEvent;

  it("counts who is going per event, a person's latest answer winning", async () => {
    const { subject } = controllable();
    const A = "31923:" + "a".repeat(64) + ":meetup",
      B = "31923:" + "b".repeat(64) + ":talk";
    const pending = fetchEventRsvps([A, B]);
    await tick();
    const filter = reqMock.mock.calls[0][0] as Record<string, unknown>;
    expect(filter.kinds).toEqual([31925]);
    expect(filter["#a"]).toEqual([A, B]);
    expect(filter.search).toBe("include:spam");
    subject.next(frame(rsvp("r1", A, "1".repeat(64), "accepted", 100)));
    subject.next(frame(rsvp("r2", A, "2".repeat(64), "accepted", 110)));
    subject.next(frame(rsvp("r3", A, "2".repeat(64), "declined", 120))); // changed their mind
    subject.next(frame(rsvp("r4", A, "3".repeat(64), "tentative", 130)));
    subject.next(frame(rsvp("r5", B, "4".repeat(64), "accepted", 140)));
    subject.next(EOSE);
    const byEvent = await pending;
    expect(byEvent.get(A)).toEqual({ going: 1, faces: ["1".repeat(64)], people: ["1".repeat(64)] });
    expect(byEvent.get(B)).toEqual({ going: 1, faces: ["4".repeat(64)], people: ["4".repeat(64)] });
  });

  it("ignores an RSVP dated more than a day ahead: a future date would pin its answer", async () => {
    const { subject } = controllable();
    const A = "31923:" + "a".repeat(64) + ":later";
    const pending = fetchEventRsvps([A]);
    await tick();
    const now = Math.floor(Date.now() / 1000);
    subject.next(frame(rsvp("f1", A, "1".repeat(64), "accepted", now + 3 * 86_400)));
    subject.next(frame(rsvp("f2", A, "2".repeat(64), "accepted", now)));
    subject.next(EOSE);
    expect((await pending).get(A)).toEqual({ going: 1, faces: ["2".repeat(64)], people: ["2".repeat(64)] });
  });

  it("asks nothing for an empty page", async () => {
    controllable();
    expect((await fetchEventRsvps([])).size).toBe(0);
    expect(reqMock).not.toHaveBeenCalled();
  });
});

describe("fetchReleases", () => {
  // The app page's release story: Zap Store releases are kind 30063 whose
  // d-tag is "<app-d>@<version>" — the same publisher's releases for this
  // app, newest first. [0] is the "What's new" release; the rest are the
  // version history.
  it("returns the app's releases newest-first, ignoring other apps", async () => {
    const { subject } = controllable();
    const publisher = "b".repeat(64);
    // An `e` names an event: a hex id (the asset's), one per release here.
    const assetOf = (d: string) =>
      d.endsWith("2133") ? "3".repeat(64) : d.endsWith("2132") ? "2".repeat(64) : "9".repeat(64);
    const release = (d: string, at: number): NostrEvent =>
      ({
        id: d,
        kind: 30063,
        pubkey: publisher,
        tags: [
          ["d", d],
          ["e", assetOf(d)],
        ],
        content: `notes for ${d}`,
        created_at: at,
        sig: "s",
      }) as NostrEvent;

    const pending = fetchReleases("place.poster.app", publisher);
    await tick();
    const filter = reqMock.mock.calls[0][0] as { kinds: number[]; authors: string[]; search: string };
    expect(filter.kinds).toEqual([30063]);
    expect(filter.authors).toEqual([publisher]);
    expect(filter.search).toBe("include:spam"); // lens required, rank irrelevant

    subject.next(frame(release("place.poster.app@1.0.2132", 100)));
    subject.next(frame(release("other.app@9.9.9", 300))); // different app — ignored
    subject.next(frame(release("place.poster.app@1.0.2133", 200)));
    subject.next(EOSE);

    const releases = await pending;
    // Newest first; the release's content IS the "What's new" text, and its
    // e-tags are the asset events (the APK) the app page can resolve.
    expect(releases).toEqual([
      {
        version: "1.0.2133",
        at: 200,
        notes: "notes for place.poster.app@1.0.2133",
        assetIds: ["3".repeat(64)],
      },
      {
        version: "1.0.2132",
        at: 100,
        notes: "notes for place.poster.app@1.0.2132",
        assetIds: ["2".repeat(64)],
      },
    ]);
  });

  it("reads a NIP-82 release's version from its version tag, and a NIP-51 one by its app's a", async () => {
    const { subject } = controllable();
    const publisher = "b".repeat(64);
    const pending = fetchReleases("com.example.app", publisher);
    await tick();
    const ev = (id: string, tags: string[][], at: number) =>
      ({ id, kind: 30063, pubkey: publisher, tags, content: "", created_at: at, sig: "s" }) as NostrEvent;
    subject.next(
      frame(
        ev(
          "n82",
          [
            ["i", "com.example.app"],
            ["version", "2.0.0-rc1"],
            ["d", "com.example.app@2.0.0-rc1"],
          ],
          300,
        ),
      ),
    );
    subject.next(
      frame(
        ev(
          "n51",
          [
            ["d", "set-1"],
            ["a", `32267:${publisher}:com.example.app`],
          ],
          200,
        ),
      ),
    );
    subject.next(EOSE);
    expect((await pending).map((r) => r.version)).toEqual(["2.0.0-rc1", "set-1"]);
  });

  it("resolves empty when the app has no releases", async () => {
    const { subject } = controllable();
    const pending = fetchReleases("no.releases.app", "c".repeat(64));
    await tick();
    subject.next(EOSE);
    expect(await pending).toEqual([]);
  });
});

describe("kindsForTab", () => {
  it("maps every vertical and leaves Everything unconstrained", () => {
    expect(kindsForTab("people")).toEqual([0]);
    expect(kindsForTab("notes")).toEqual(TAB_KINDS.notes);
    expect(kindsForTab("top")).toBeUndefined();
    expect(kindsForTab("all")).toBeUndefined();
  });

  // Option A for NIPs in search: a spec (kind 30817, Markdown, addressable —
  // what the search relay already indexes) is read like an article.
  it("Articles asks for specs too", () => {
    expect(kindsForTab("articles")).toContain(30817);
  });

  // Benjamin (2026-09-23): for adoption, NIPs get their own entry under More
  // — the word people actually search — while staying labelled inside Articles.
  it("NIPs is a vertical of its own: specs alone", () => {
    expect(kindsForTab("nips")).toEqual([30817]);
  });

  // Vitor's split: "Code & git" mixed content types (and probing showed its
  // snippet kind was ~90% JSON junk). Apps = Zap Store listings; Repos = the
  // genuinely git-shaped kinds. Kind 1337 leaves the tabs entirely.
  it("splits the old code tab into Apps, Repos, Issues and PRs, junk kind dropped", () => {
    // Zap Store listings lead Apps; NIP-89 handlers, Nostr sites and mini apps sit beside them.
    expect(kindsForTab("apps")).toEqual([32267, 31990, 35128, 15128, 35129, 15129]);
    expect(kindsForTab("repos")).toEqual([30617]);
    expect(kindsForTab("issues")).toEqual([1621]);
    expect(kindsForTab("prs")).toEqual([1617, 1618]);
    expect("code" in TAB_KINDS).toBe(false);
    expect(Object.values(TAB_KINDS).flat()).not.toContain(1337);
  });

  // Benjamin: "we should be able to filter by events also". NIP-52 calendar
  // events get their own vertical; Live keeps the NIP-53 streams. Kind 31924
  // (a calendar — a container of events) rides along in Events, below the
  // dated events.
  it("splits calendar events out of Live into their own Events vertical", () => {
    expect(kindsForTab("events")).toEqual([31922, 31923, 31924]);
    expect(kindsForTab("live")).toEqual([30311, 30312, 30313]);
  });
});

// A band (an Everything section, a home-feed band, a panel rail) has a few
// slots and drops what it cannot show — so it never asks for it.
describe("bandKindsForTab", () => {
  const settle = async () => {
    await tick();
    await new Promise((r) => setTimeout(r, 1));
    await tick();
  };

  it("leaves out the kinds only the tab itself shows", () => {
    expect(bandKindsForTab("events")).toEqual([31922, 31923]); // no undated calendars
    expect(bandKindsForTab("shop")).toEqual([30402, 30018, 30020]); // no priceless stalls or marketplaces
    expect(bandKindsForTab("media")).not.toContain(2003); // nothing to see in a torrent
    expect(bandKindsForTab("apps")).toEqual([32267]); // the rail draws Zap Store listings
  });

  it("is the tab's own kinds everywhere else", () => {
    for (const tab of ["people", "notes", "articles", "live", "music", "lists"] as const) {
      expect(bandKindsForTab(tab)).toEqual(TAB_KINDS[tab]);
    }
  });

  it("is what a band stream asks, while the tab still asks for everything", async () => {
    controllable();
    searchStream("meetup", { tab: "events", pov: "nosfabrica", limit: 12, band: true }, () => {});
    searchStream("meetup", { tab: "events", pov: "nosfabrica", limit: 12 }, () => {});
    await settle();
    expect(askedFilters(0)[0].kinds).toEqual([31922, 31923]);
    expect(askedFilters(1)[0].kinds).toEqual([31922, 31923, 31924]);
  });

  it("a typed kind the band does not show asks nothing of it", async () => {
    controllable();
    let snap: SearchSnapshot | null = null;
    searchStream("kind:31924", { tab: "events", pov: "nosfabrica", limit: 12, band: true }, (s) => (snap = s));
    await settle();
    expect(reqMock).not.toHaveBeenCalled();
    expect(snap).toMatchObject({ hits: [], eose: true });
  });
});

// All's question is asked by index.html while the bundle loads; its first page follows
// that request instead of asking the relay the same question again (lib/headStart).
describe("a first page already on its way", () => {
  it("is followed in place of a REQ — its hits and its end are the page's", async () => {
    const calls = multiReq();
    const snaps: SearchSnapshot[] = [];
    let observer: { next: (m: { type: string; event?: NostrEvent }) => void } | null = null;
    searchStream(
      "bitcoin",
      {
        tab: "all",
        pov: "nosfabrica",
        firstPage: Object.assign(
          (o: Parameters<NonNullable<SearchParams["firstPage"]>>[0]) => ((observer = o), { unsubscribe: () => {} }),
          { release: () => {} },
        ),
      },
      (s) => snaps.push(s),
    );
    await tick();
    observer!.next({ type: "EVENT", event: ev("h1", 1) });
    observer!.next({ type: "EOSE" });
    await tick();
    expect(calls.filter((c) => !(c.filter.kinds as number[] | undefined)?.includes(0))).toHaveLength(0);
    expect(snaps.at(-1)!.hits.map((h) => h.event.id)).toEqual(["h1"]);
    expect(snaps.at(-1)!.eose).toBe(true);
  });

  it("asks the relay after all when it ends without an answer", async () => {
    const calls = multiReq();
    let observer: { error: (e: unknown) => void } | null = null;
    searchStream(
      "bitcoin",
      {
        tab: "all",
        pov: "nosfabrica",
        firstPage: Object.assign(
          (o: Parameters<NonNullable<SearchParams["firstPage"]>>[0]) => ((observer = o), { unsubscribe: () => {} }),
          { release: () => {} },
        ),
      },
      () => {},
    );
    await tick();
    expect(calls).toHaveLength(0);
    observer!.error(new Error("closed"));
    await tick();
    expect(calls).toHaveLength(1);
    const asked = calls[0].filter as unknown;
    const filter = (Array.isArray(asked) ? asked[0] : asked) as { search?: string; kinds?: number[] };
    expect(filter.search).toMatch(/^bitcoin observer:/);
    expect(filter.kinds).toBeUndefined();
  });

  it.each([true, false])("asks for what is new when it goes after its end (newest first: %s)", async (recent) => {
    const calls = multiReq();
    const snaps: SearchSnapshot[] = [];
    let observer: { next: (m: { type: string; event?: NostrEvent }) => void; error: (e: unknown) => void } | null =
      null;
    searchStream(
      recent ? "bitcoin sort:recent" : "bitcoin",
      {
        tab: "notes",
        pov: "nosfabrica",
        limit: 2,
        firstPage: Object.assign(
          (o: Parameters<NonNullable<SearchParams["firstPage"]>>[0]) => ((observer = o), { unsubscribe: () => {} }),
          { release: () => {} },
        ),
      },
      (s) => snaps.push(s),
    );
    await tick();
    const mine = () => calls.filter((c) => !(c.filter.kinds as number[] | undefined)?.includes(0));
    observer!.next({ type: "EVENT", event: { ...ev("h1", 1), created_at: 500 } });
    observer!.next({ type: "EOSE" });
    observer!.error(new Error("socket closed"));
    observer!.error(new Error("socket closed"));
    await tick();
    expect(mine()).toHaveLength(recent ? 1 : 0);
    if (!recent) return;
    expect([mine()[0].filter].flat()[0]).toMatchObject({ since: 500 });
    mine()[0].subject.next(frame({ ...ev("h2", 1), created_at: 600 }));
    mine()[0].subject.next(EOSE);
    await vi.waitFor(() => expect(snaps.at(-1)!.hits.map((h) => h.event.id)).toEqual(["h2", "h1"]));
    expect(snaps.at(-1)!).toMatchObject({ eose: true, error: null });
  });
});

// The relay's batch waits for the page's end; the device's own copies do not.
describe("authors this device already knows", () => {
  it("are named as they arrive, before the page ends", async () => {
    vi.useFakeTimers();
    __resetAuthorProfileQueue();
    try {
      const calls = multiReq();
      const snaps: SearchSnapshot[] = [];
      const alice = "a".repeat(64);
      deviceProfiles.set(alice, { event: ev("p-alice", 0, alice, JSON.stringify({ name: "alice" })), at: Date.now() });
      searchStream("bitcoin", { tab: "notes", pov: "nosfabrica" }, (s) => snaps.push(s));
      await vi.advanceTimersByTimeAsync(0);
      calls[0].subject.next(frame(ev("n1", 1, alice)));
      await vi.advanceTimersByTimeAsync(300);
      expect(snaps.at(-1)!.hits[0].author?.name).toBe("alice");
      // …and no relay lookup yet: that waits for the page's end.
      expect(calls.filter((c) => (c.filter.kinds as number[] | undefined)?.[0] === 0)).toHaveLength(0);
    } finally {
      deviceProfiles.clear();
      vi.useRealTimers();
    }
  });
});

describe("countTabs", () => {
  const settle = () => new Promise((r) => setTimeout(r, 0));
  const POINTER_KINDS = [1985, 30382, 30383, 30384, 30392, 30393, 30394, 30000, 39089, 39092];
  type Filter = { kinds?: number[]; search?: string; limit?: number };
  const isPointers = (filters: Filter[]) => String(filters[0].kinds) === String(POINTER_KINDS);
  /** Answer each COUNT by its first filter's kinds; the pointers question answers `pointers`. */
  const answerBy = (byKinds: Record<string, unknown>, pointers: unknown = of({ count: 0 })) =>
    sideCountMock.mockImplementation((filters: Filter[]) =>
      isPointers(filters) ? pointers : (byKinds[String(filters[0].kinds)] ?? new Subject()),
    );
  const tabAsks = () => sideCountMock.mock.calls.map(([f]) => f as Filter[]).filter((f) => !isPointers(f));

  it("asks each tab's own filters and one pointers question on a socket of its own, and answers once all are in", async () => {
    const people = new Subject<{ count?: number }>();
    const pointers = new Subject<{ count?: number }>();
    answerBy({ "0": people, [String(TAB_KINDS.events)]: of({ count: 3 }) }, pointers);
    const got: [string, number | null][] = [];
    countTabs("bars in funchal", ["people", "events"], { pov: "nosfabrica" }, (tab, n) => got.push([tab, n]));
    await settle();
    expect(sideOpenMock).toHaveBeenCalledTimes(1);
    expect(sideCountMock).toHaveBeenCalledTimes(3);
    // Newest first, and a single filter's count drops its page size.
    expect(tabAsks()[0]).toEqual([{ kinds: [0], search: `bars in funchal sort:recent observer:${HOUSE}` }]);
    expect(reqMock).not.toHaveBeenCalled();
    expect(countMock).not.toHaveBeenCalled();
    people.next({ count: 0 });
    expect(got).toEqual([]);
    pointers.next({ count: 0 });
    expect(got).toEqual([
      ["people", 0],
      ["events", 3],
    ]);
    expect(sideCloseMock).toHaveBeenCalledTimes(1);
  });

  it("answers every count unknown, asking nothing, when the house can't be found", async () => {
    // Counting the unranked corpus would put numbers on tabs the search itself refuses to fill.
    houseMock.mockResolvedValueOnce(null);
    answerBy({}, of({ count: 0 }));
    const got: [string, number | null][] = [];
    countTabs("jack", ["people", "events"], { pov: "nosfabrica" }, (tab, n) => got.push([tab, n]));
    await settle();
    expect(sideCountMock).not.toHaveBeenCalled();
    expect(got).toEqual([
      ["people", null],
      ["events", null],
    ]);
  });

  it("asks the pointer kinds from anyone, with the same words, whether any could add rows a COUNT can't see", async () => {
    answerBy({}, of({ count: 0 }));
    countTabs("jack", ["notes"], { pov: "nosfabrica" }, () => {});
    await settle();
    const [pointers] = sideCountMock.mock.calls.map(([f]) => f as Filter[]).filter(isPointers);
    expect(pointers).toEqual([{ kinds: POINTER_KINDS, search: "jack sort:recent include:spam" }]);
  });

  it("a pointer that matches the words makes every zero unknown, but not a tab that asked nothing", async () => {
    answerBy({ "0": of({ count: 0 }), [String(TAB_KINDS.events)]: of({ count: 3 }) }, of({ count: 2 }));
    const got: [string, number | null][] = [];
    // A typed kind none of Music's kinds fit: Music asks nothing, so nothing can add to it.
    countTabs("kind:0 jazz", ["people", "music"], { pov: "nosfabrica" }, (tab, n) => got.push([tab, n]));
    await settle();
    expect(got).toEqual([
      ["people", null],
      ["music", 0],
    ]);
  });

  it("a pointers question that fails leaves every zero unknown", async () => {
    answerBy(
      { "0": of({ count: 0 }) },
      throwError(() => new Error("closed")),
    );
    const got: [string, number | null][] = [];
    countTabs("jack", ["people"], { pov: "nosfabrica" }, (tab, n) => got.push([tab, n]));
    await settle();
    expect(got).toEqual([["people", null]]);
  });

  it("a union keeps each filter's page size: unbounded, the relay recalls every matching id per filter", async () => {
    answerBy({}, of({ count: 0 }));
    countTabs("bitcoin #nostr", ["notes"], { pov: "nosfabrica" }, () => {});
    await settle();
    const [notes] = tabAsks();
    expect(notes.length).toBeGreaterThan(1);
    expect(notes.every((f) => typeof f.limit === "number")).toBe(true);
  });

  it("sort:text rides along, since it drops the trust floor; any other sort gives way to newest-first", async () => {
    answerBy({}, of({ count: 0 }));
    countTabs("jack sort:text", ["notes"], { pov: "nosfabrica" }, () => {});
    countTabs("jack sort:zaps", ["people"], { pov: "nosfabrica" }, () => {});
    await settle();
    const [notes, people] = tabAsks();
    expect(notes[0].search).toBe(`jack sort:text observer:${HOUSE}`);
    expect(people[0].search).toBe(`jack sort:recent observer:${HOUSE}`);
  });

  it("reads through the viewer's own lens when they asked for it", async () => {
    answerBy({}, of({ count: 0 }));
    countTabs("jack", ["notes"], { pov: "mywot", userPubkey: "a".repeat(64) }, () => {});
    await settle();
    expect(tabAsks()[0][0].search).toBe(`jack sort:recent observer:${"a".repeat(64)}`);
  });

  it("cancelled while the lens is still being looked up, it opens no socket and asks nothing", async () => {
    let resolveHouse!: (pk: string) => void;
    houseMock.mockImplementationOnce(() => new Promise((r) => (resolveHouse = r)));
    const got: unknown[] = [];
    const cancel = countTabs("jack", ["notes"], { pov: "nosfabrica" }, (...a) => got.push(a));
    cancel();
    resolveHouse(HOUSE);
    await settle();
    expect(sideOpenMock).not.toHaveBeenCalled();
    expect(sideCountMock).not.toHaveBeenCalled();
    expect(got).toEqual([]);
  });

  it("cancelling while counts are out stops their answers and closes the socket", async () => {
    const pending = new Subject<{ count?: number }>();
    sideCountMock.mockImplementation(() => pending);
    const got: [string, number | null][] = [];
    const cancel = countTabs("jack", ["notes", "shop"], { pov: "nosfabrica" }, (tab, n) => got.push([tab, n]));
    await settle();
    expect(sideCountMock).toHaveBeenCalledTimes(3);
    cancel();
    expect(sideCloseMock).toHaveBeenCalledTimes(1);
    pending.next({ count: 4 });
    expect(got).toEqual([]);
  });

  it("a count that is CLOSED, ends without a number, or never comes is unknown; the socket closes after all", async () => {
    vi.useFakeTimers();
    try {
      answerBy({ "0": throwError(() => new Error("closed: rate-limited")), [String(TAB_KINDS.notes)]: EMPTY });
      const got: [string, number | null][] = [];
      countTabs("jack", ["people", "notes", "shop"], { pov: "nosfabrica" }, (tab, n) => got.push([tab, n]));
      await vi.advanceTimersByTimeAsync(0);
      expect(got).toEqual([]);
      await vi.advanceTimersByTimeAsync(8000);
      expect(got).toEqual([
        ["people", null],
        ["notes", null],
        ["shop", null],
      ]);
      expect(sideCloseMock).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("each tab's COUNT asks exactly what its REQ asks, a single filter's page size aside", async () => {
    const tabs: SearchTab[] = [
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
    for (const tab of tabs) {
      vi.clearAllMocks();
      controllable();
      searchStream("jack sort:recent", { tab, pov: "nosfabrica" }, () => {});
      await tick();
      // A single filter's count drops its page size; a union (Reviews' mint split, Events' list items) keeps each one's.
      const sent = askedFilters();
      const req = sent.length > 1 ? sent : sent.map(({ limit: _limit, ...rest }) => rest);
      answerBy({}, of({ count: 0 }));
      countTabs("jack", [tab], { pov: "nosfabrica" }, () => {});
      await settle();
      expect([tab, tabAsks()[0]]).toEqual([tab, req]);
    }
  });
});

describe("countCategories", () => {
  const settle = () => new Promise((r) => setTimeout(r, 0));
  const PLACES = `39998:${"b".repeat(64)}:food-and-drink-places`;

  it("counts a list the words name without the words: all its items", async () => {
    sideCountMock.mockImplementation(() => of({ count: 6 }));
    countCategories(
      "github accounts",
      [{ key: PLACES, kinds: [39999, 9999], tags: { "#z": [PLACES] }, whole: true }],
      { pov: "nosfabrica" },
      () => {},
    );
    await settle();
    expect(sideCountMock.mock.calls.map(([f]) => f)).toEqual([
      [{ kinds: [39999, 9999], "#z": [PLACES], search: `observer:${HOUSE}` }],
    ]);
  });

  it("counts each of All's categories as its page asks it — its kinds, a list's headers, in the page's own order", async () => {
    sideCountMock.mockImplementation((filters: { kinds?: number[] }[]) =>
      of({ count: String(filters[0].kinds) === "21,22" ? 212 : 701 }),
    );
    let got: Map<string, number | null> | null = null;
    countCategories(
      "burger",
      [
        { key: "kind:Video", kinds: [21, 22] },
        { key: PLACES, kinds: [39999, 9999], tags: { "#z": [PLACES] } },
      ],
      { pov: "nosfabrica" },
      (counts) => (got = counts),
    );
    await settle();
    // Best match, as All asks with words: no newest-first rewrite.
    expect(sideCountMock.mock.calls.map(([f]) => f)).toEqual([
      [{ kinds: [21, 22], search: `burger observer:${HOUSE}` }],
      [{ kinds: [39999, 9999], "#z": [PLACES], search: `burger observer:${HOUSE}` }],
    ]);
    expect(got).toEqual(
      new Map([
        ["kind:Video", 212],
        [PLACES, 701],
      ]),
    );
  });

  it("deals its counts among the lanes asked, never more sockets than counts, and closes them all", async () => {
    const lane = () => {
      const kinds: string[] = [];
      const close = vi.fn();
      return {
        kinds,
        close,
        relay: {
          count: (filters: { kinds?: number[] }[]) => (kinds.push(String(filters[0].kinds)), of({ count: 1 })),
          close,
        },
      };
    };
    const lanes = [lane(), lane(), lane()];
    lanes.forEach((l) => sideOpenMock.mockImplementationOnce(() => l.relay as never));
    let got: Map<string, number | null> | null = null;
    countCategories(
      "burger",
      [
        { key: "kind:Note", kinds: [1] },
        { key: "kind:Video", kinds: [21, 22] },
        { key: "kind:Repo", kinds: [30617] },
      ],
      { pov: "nosfabrica" },
      (counts) => (got = counts),
      { lanes: 2 },
    );
    await settle();
    expect(sideOpenMock).toHaveBeenCalledTimes(2);
    expect(lanes.map((l) => l.kinds)).toEqual([["1", "30617"], ["21,22"], []]);
    expect(lanes.map((l) => l.close.mock.calls.length)).toEqual([1, 1, 0]);
    expect(got).toEqual(
      new Map([
        ["kind:Note", 1],
        ["kind:Video", 1],
        ["kind:Repo", 1],
      ]),
    );
  });
});

// Every side ask's answer goes through the store (ADR 0005): what it refuses — a forged
// signature — counts for nothing, and a replaceable reads as the newest version it holds.
describe("side asks keep what the store keeps", () => {
  const PK = "a".repeat(64);
  const forged = (over: Partial<NostrEvent>): NostrEvent =>
    ({
      id: "f".repeat(64),
      kind: 1,
      pubkey: PK,
      created_at: 100,
      sig: "s",
      content: "forged",
      tags: [],
      ...over,
    }) as NostrEvent;
  const ADDR = `31923:${PK}:meetup`;
  const GOAL = "9".repeat(64);
  const ITEM = "1".repeat(64);
  const cases: [string, () => Promise<unknown>, Partial<NostrEvent>, (out: unknown) => void][] = [
    ["fetchFromSearch", () => fetchFromSearch([{ kinds: [1] }]), {}, (o) => expect(o).toEqual([])],
    [
      "fetchEventRsvps",
      () => fetchEventRsvps([ADDR]),
      {
        kind: 31925,
        tags: [
          ["a", ADDR],
          ["status", "accepted"],
          ["d", "x"],
        ],
      },
      (o) => expect((o as Map<string, unknown>).size).toBe(0),
    ],
    [
      "fetchGitStatuses",
      () => fetchGitStatuses([ITEM]),
      { kind: 1632, tags: [["e", ITEM, "", "root"]] },
      (o) => expect((o as Map<string, unknown>).size).toBe(0),
    ],
    [
      "fetchGoalProgress",
      () => fetchGoalProgress([GOAL]),
      {
        kind: 9735,
        tags: [
          ["e", GOAL],
          ["P", PK],
          ["bolt11", "lnbc10u1pjx"],
        ],
      },
      (o) => expect((o as { byGoal: Map<string, unknown> }).byGoal.size).toBe(0),
    ],
    ["fetchAppReviews", () => fetchAppReviews("32267:x:y"), { kind: 1111 }, (o) => expect(o).toEqual([])],
    ["fetchAppZaps", () => fetchAppZaps("32267:x:y"), { kind: 9735 }, (o) => expect(o).toEqual([])],
    [
      "fetchPersonVouches",
      () => fetchPersonVouches(PK),
      { kind: 31871, tags: [["s", "vouched"]] },
      (o) => expect(o).toEqual([]),
    ],
    ["fetchRepoActivity", () => fetchRepoActivity("30617:x:y"), { kind: 1621 }, (o) => expect(o).toEqual([])],
    ["fetchSpecsForKind", () => fetchSpecsForKind(1), { kind: 30817 }, (o) => expect(o).toEqual([])],
    ["fetchNipPage", () => fetchNipPage(["nip-01"]), { kind: 30818 }, (o) => expect(o).toBeNull()],
    [
      "fetchCommentsByAddress",
      () => fetchCommentsByAddress(null, ITEM),
      { kind: 1111, tags: [["E", ITEM]] },
      (o) => expect(o).toEqual([]),
    ],
    [
      "fetchGitCommentCounts",
      () => fetchGitCommentCounts([ITEM]),
      { kind: 1111, tags: [["E", ITEM]] },
      (o) => expect((o as Map<string, unknown>).size).toBe(0),
    ],
  ];
  for (const [name, call, shape, check] of cases) {
    it(`${name} counts nothing the store refused`, async () => {
      const { subject } = controllable();
      storeAddMock.mockImplementation(() => null);
      try {
        const pending = call();
        await tick();
        subject.next(frame(forged(shape)));
        subject.next(EOSE);
        check(await pending);
      } finally {
        storeAddMock.mockImplementation((e: unknown) => e);
      }
    });
  }

  it("fetchReleaseAsset counts nothing the store refused", async () => {
    const subject = new Subject<ReqFrame>();
    zapReqMock.mockImplementation(() => subject.asObservable());
    storeAddMock.mockImplementation(() => null);
    try {
      const pending = fetchReleaseAsset(["asset-1"]);
      await tick();
      subject.next(frame(forged({ kind: 3063, tags: [["url", "https://x/app.apk"]] })));
      subject.next(EOSE);
      expect(await pending).toBeNull();
    } finally {
      storeAddMock.mockImplementation((e: unknown) => e);
    }
  });

  it("an addressable reads as the store's newer version, not the relay's older copy", async () => {
    const { subject } = controllable();
    const older = { ...forged({ kind: 31923, tags: [["d", "meetup"]] }), id: "1".repeat(64), content: "old" };
    const newer = { ...older, id: "2".repeat(64), created_at: 200, content: "new" };
    storeAddMock.mockImplementation((e: unknown) => ((e as NostrEvent).id === older.id ? newer : e));
    try {
      const pending = fetchByAddress([ADDR]);
      await tick();
      subject.next(frame(older));
      subject.next(EOSE);
      expect((await pending).get(ADDR)?.content).toBe("new");
    } finally {
      storeAddMock.mockImplementation((e: unknown) => e);
    }
  });
});
