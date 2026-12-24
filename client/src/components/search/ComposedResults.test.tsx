// @vitest-environment jsdom
/**
 * The composed Everything page — Google's anatomy for real: parallel
 * sections, each ranked by what matters for that section. The seam is
 * mocked per-stream so tests drive sections independently.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { setTechnicalView } from "@/lib/technicalView";
// The technical view is a signed-in reader's — the device row the accounts module keeps says so here.
beforeEach(() => localStorage.setItem("brainstorm_active_account", "acct-1"));
import { Suspense } from "react";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { SearchEmptyAddOnContext } from "@/hooks/useSearchEmptyAddOn";
import type { NostrEvent } from "nostr-tools";
import type { SearchHit, SearchSnapshot, SearchParams } from "@/services/search";
import { __resetHeadStart } from "@/lib/headStart";

// The store verifies signatures; these events are fixtures, not signed ones.
vi.mock("@/lib/eventStore", async () => ({
  // lib/eventStore's verified-deletion seam (useStoreEvents reads it): nothing deleted here.
  isDeleted: () => false,
  deletions$: { subscribe: () => ({ unsubscribe: () => {} }) },
  eventStore: {
    ...(await import("@/test/fakeEventStore")).eventStoreDefaults,
    add: (e: unknown) => e,
    getReplaceable: () => undefined,
  },
}));

interface StreamCall {
  query: string;
  params: SearchParams;
  emit: (s: Partial<SearchSnapshot>) => void;
  cancelled: boolean;
}
let calls: StreamCall[] = [];

vi.mock("@/services/search", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/services/search")>();
  return {
    ...actual,
    fetchEventRsvps: (addresses: string[]) => eventRsvpsMock(addresses),
    fetchSpecsForKind: (kind: number) => specsForKindMock(kind),
    searchStream: (query: string, params: SearchParams, onSnapshot: (s: SearchSnapshot) => void) => {
      const call: StreamCall = {
        query,
        params,
        emit: (partial) => onSnapshot({ hits: [], eose: false, timeMs: null, error: null, ...partial }),
        cancelled: false,
      };
      calls.push(call);
      return () => {
        call.cancelled = true;
      };
    },
    suggestProfiles: () => Promise.resolve([]),
  };
});
const specsForKindMock = vi.fn<(kind: number) => Promise<NostrEvent[]>>(() => Promise.resolve([]));
const scoreOfMock = vi.fn<(pk: string) => number | null | undefined>(() => 0.8);
const eventRsvpsMock = vi.fn<(addresses: string[]) => Promise<Map<string, { going: number; faces: string[] }>>>(() =>
  Promise.resolve(new Map()),
);
/** The authors the page asked scores for, per render. */
const scoresAskedMock = vi.fn<(pubkeys: string[]) => void>();
vi.mock("@/hooks/useAuthorScores", () => ({
  useAuthorScores: (pubkeys: string[]) => {
    scoresAskedMock(pubkeys);
    return (pk: string) => scoreOfMock(pk);
  },
}));
// Tags the words match, and the people on them — the People strip leads with those people.
const tagMatchesMock = vi.fn((_q: string): unknown[] => []);
const carriersMock = vi.fn((_tags: unknown[]) => ({
  byPubkey: new Map<string, unknown[]>(),
  people: [] as unknown[],
  settled: true,
}));
// List items have their own tests (ListItemResults.test); here, only where they sit.
vi.mock("@/components/search/ListItemResults", () => ({
  ListItemResults: ({ query }: { query: string }) => <div data-testid="list-item-results-slot">{query}</div>,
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
const reachMock = vi.fn<(pk?: string | null) => { direct: Set<string>; ready: boolean }>(() => ({
  direct: new Set(),
  ready: true,
}));
vi.mock("@/hooks/useNetworkReach", () => ({ useNetworkReach: (pk?: string | null) => reachMock(pk) }));
// The media lightbox — faked so tiles can prove a tap opens the MEDIA, not the post.
const openLightboxMock = vi.fn();
vi.mock("@/components/share/Lightbox", () => ({ useLightbox: () => openLightboxMock }));
// People a headline mentions resolve through the profile fetch; seeded per test.
const knownNames = new Map<string, { name: string }>();
vi.mock("@/services/nostr", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/services/nostr")>()),
  fetchProfileMap: async (pks: string[]) =>
    new Map(pks.filter((pk) => knownNames.has(pk)).map((pk) => [pk, knownNames.get(pk)!])),
}));

import { ListKindsContext } from "@/hooks/useListKinds";
import { ComposedResults } from "./ComposedResults";
import { nip19 } from "nostr-tools";

function ev(
  id: string,
  kind: number,
  pubkey: string,
  content = "",
  tags: string[][] = [],
  created_at = 1_760_000_000,
): NostrEvent {
  return { id, kind, pubkey, tags, content, created_at, sig: "s" } as NostrEvent;
}
const author = (pubkey: string, name: string) => ({
  pubkey,
  npub: `npub1${name}`,
  name,
  wotRank: null,
  wotFollowers: null,
});
// Wavlake as the second music source: nothing unless a test says otherwise.
const wavlakeSearchMock = vi.fn<(term: string) => Promise<import("@/lib/wavlake").WavlakeSong[]>>(() =>
  Promise.resolve([]),
);
// The V4V lists from Podcast Index (the team, 2026-09-24): the Listen row's third source, with words.
const podcastIndexMock = vi.fn(async () => ({ songs: [] as unknown[], musicians: [] as unknown[] }));
vi.mock("@/services/dlists", () => ({ fetchPodcastIndexMusic: () => podcastIndexMock() }));

vi.mock("@/lib/wavlake", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/wavlake")>()),
  searchWavlakeTracks: (term: string) => wavlakeSearchMock(term),
}));

/** `name` null: a hit whose author is not known yet. */
const hitOf = (event: NostrEvent, name: string | null = "someone"): SearchHit => ({
  event,
  author: name === null ? null : author(event.pubkey, name),
  rank: null,
});

// The link-metadata proxy (RELAY-ASKS #7): unpictured stories ask it for
// the article's image. Silent (null) unless a test says otherwise.
const unfurlMock = vi.fn<
  (url: string) => Promise<{
    title: string | null;
    description: string | null;
    image: string | null;
    siteName: string | null;
  } | null>
>(() => Promise.resolve(null));
vi.mock("@/services/unfurl", () => ({ fetchUnfurl: (url: string) => unfurlMock(url) }));

const sectionCall = (tab: string) => calls.find((c) => c.params.tab === tab)!;

beforeEach(() => {
  // clearAllMocks keeps implementations; Wavlake must fall silent between tests.
  wavlakeSearchMock.mockResolvedValue([]);
  calls = [];
  vi.clearAllMocks();
  // clearAllMocks keeps implementations: a test's scores must not leak into the next.
  scoreOfMock.mockImplementation(() => 0.8);
  localStorage.clear();
  window.history.replaceState({}, "", "/?q=liverpool");
});

// Google's front page leads its news with a Top stories strip — image on
// top, source, headline, age — and its Videos and Images with tiles, not
// text rows. Latest and Media earn the same: news-shaped notes with a
// picture become the strip, media hits become a tile grid.
describe("ComposedResults — media-rich sections", () => {
  const NEWS = (n: number) =>
    `Liverpool complete the record signing of Bradley Barcola ${n}\nhttps://www.liverpoolecho.co.uk/story-${n}\nSummary ${n}. https://cdn.example/photo-${n}.jpg`;

  // Apple's surfaces hold their shape: the sections that nearly always
  // answer reserve their space and fade in, instead of popping the page
  // around under the reader. Sections further down appear as they arrive.
  // The skeletons are the loading state. A second "Searching…" row above them
  // only took 88px of space back when the first section landed, jumping the
  // page up under the reader.
  // The head start asked the relay the same eight questions; asking them again
  // in full made the relay answer the page twice (measured on staging).
  // Taking the head start closes its socket and empties the global, so it must
  // happen once — not inside a memo React may re-run or discard.
  it("keeps the head start across a re-render", async () => {
    const NOW = Math.floor(Date.now() / 1000);
    (window as unknown as { __headStart?: unknown }).__headStart = {
      query: "liverpool",
      events: [
        {
          id: "kept",
          kind: 1,
          pubkey: "e".repeat(64),
          tags: [],
          content: "kept",
          created_at: NOW,
          sig: "s",
        } as NostrEvent,
      ],
      eose: true,
      complete: true,
      socket: { close: () => {} },
    };
    __resetHeadStart();

    const view = render(<ComposedResults query="liverpool" pov="nosfabrica" onTabChange={vi.fn()} />);
    expect(calls.find((c) => c.params.tab === "notes")?.params.seed?.map((h) => h.event.id)).toEqual(["kept"]);

    // A re-render for an unrelated reason must not lose it.
    calls = [];
    view.rerender(<ComposedResults query="liverpool" pov="nosfabrica" onTabChange={vi.fn()} personMedia={[]} />);
    const after = calls.find((c) => c.params.tab === "notes");
    if (after) expect(after.params.seed?.map((h) => h.event.id)).toEqual(["kept"]);
  });

  it("asks only for what came since, when the head start finished", () => {
    const NOW = Math.floor(Date.now() / 1000);
    const note = (id: string, at: number) =>
      ({ id, kind: 1, pubkey: "e".repeat(64), tags: [], content: id, created_at: at, sig: "s" }) as NostrEvent;
    const park = (complete: boolean) => {
      (window as unknown as { __headStart?: unknown }).__headStart = {
        query: "liverpool",
        events: [note("older", NOW - 600), note("newest", NOW - 60)],
        eose: true,
        complete,
        socket: { close: () => {} },
      };
      __resetHeadStart();
    };

    park(true);
    const done = render(<ComposedResults query="liverpool" pov="nosfabrica" onTabChange={vi.fn()} />);
    const asked = calls.find((c) => c.params.tab === "notes");
    expect(asked?.params.seed?.map((h) => h.event.id)).toEqual(["older", "newest"]);
    expect(asked?.params.since).toBe(NOW - 60);
    // A section the head start found nothing for has nothing to count from.
    expect(calls.find((c) => c.params.tab === "shop")?.params.since).toBeUndefined();
    done.unmount();
    calls = [];

    // Cut short — the page may be missing events, so it asks in full.
    park(false);
    render(<ComposedResults query="liverpool" pov="nosfabrica" onTabChange={vi.fn()} />);
    expect(calls.find((c) => c.params.tab === "notes")?.params.since).toBeUndefined();
  });

  // The page suspends as it first mounts: React throws that render away, its refs with it.
  it("keeps the head start when its first render is thrown away", async () => {
    (window as unknown as { __headStart?: unknown }).__headStart = {
      query: "liverpool",
      // More than Latest asks for, as the relay sends it.
      events: ["kept", ...Array.from({ length: 14 }, (_, i) => `n${i}`)].map((id) => ev(id, 1, "e".repeat(64))),
      eose: true,
      complete: true,
      socket: { close: () => {} },
    };
    __resetHeadStart();
    let ready = false;
    const loading = Promise.resolve().then(() => void (ready = true));
    const Late = () => {
      if (!ready) throw loading;
      return null;
    };
    render(
      <Suspense>
        <ComposedResults query="liverpool" pov="nosfabrica" onTabChange={vi.fn()} />
        <Late />
      </Suspense>,
    );
    await vi.waitFor(() => expect(calls.length).toBeGreaterThan(0));
    expect(sectionCall("notes").params.seed?.[0].event.id).toBe("kept");
    expect(sectionCall("notes").params.seed).toHaveLength(sectionCall("notes").params.limit!);
  });

  it("follows a head start still answering rather than asking its question again", () => {
    const close = vi.fn();
    (window as unknown as { __headStart?: unknown }).__headStart = {
      query: "liverpool",
      events: [ev("early", 1, "e".repeat(64))],
      eose: false,
      complete: false,
      listeners: [],
      socket: { close },
    };
    __resetHeadStart();
    const page = render(<ComposedResults query="liverpool" pov="nosfabrica" onTabChange={vi.fn()} />);
    for (const tab of ["people", "notes", "shop"]) expect(sectionCall(tab).params.firstPage).toBeTypeOf("function");
    expect(sectionCall("notes").params.seed?.map((h) => h.event.id)).toEqual(["early"]);
    expect(close).not.toHaveBeenCalled();
    page.unmount();
    expect(close).toHaveBeenCalled();
  });

  it("lets a finished best-match section stand, and asks since only of a newest-first one", () => {
    const held = (id: string, kind: number) => [hitOf(ev(id, kind, "9".repeat(64), "still here"), "sam")];
    const seeds = { people: held("p", 0), notes: held("n", 1), articles: held("a", 30023), shop: held("s", 30402) };
    const page = (query: string) =>
      render(
        <ComposedResults query={query} pov="nosfabrica" onTabChange={vi.fn()} seeds={seeds} answeredAt={Date.now()} />,
      );
    page("liverpool").unmount();
    for (const tab of ["people", "articles", "shop"]) {
      expect(sectionCall(tab).params).toMatchObject({ seedIsAnswer: true });
      expect(sectionCall(tab).params.since).toBeUndefined();
    }
    expect(sectionCall("notes").params.since).toBe(seeds.notes[0].event.created_at);

    // Without words Articles are read newest first.
    calls = [];
    page("");
    expect(sectionCall("articles").params.since).toBe(seeds.articles[0].event.created_at);
  });

  it("seeds its sections from the head start, but only through the house Perspective", () => {
    const note = {
      id: "h1",
      kind: 1,
      pubkey: "e".repeat(64),
      tags: [],
      content: "from the head start",
      created_at: Math.floor(Date.now() / 1000),
      sig: "s",
    } as NostrEvent;
    const park = () => {
      (window as unknown as { __headStart?: unknown }).__headStart = {
        query: "liverpool",
        events: [note],
        eose: true,
        socket: { close: () => {} },
      };
      __resetHeadStart();
    };

    park();
    render(<ComposedResults query="liverpool" pov="nosfabrica" onTabChange={vi.fn()} />);
    expect(calls.find((c) => c.params.tab === "notes")?.params.seed?.map((h) => h.event.id)).toEqual(["h1"]);
    calls = [];

    // Their own Perspective ranks differently — the house's answer is not theirs.
    park();
    render(<ComposedResults query="liverpool" pov="mywot" userPubkey={"9".repeat(64)} onTabChange={vi.fn()} />);
    expect(calls.find((c) => c.params.tab === "notes")?.params.seed ?? []).toEqual([]);
    calls = [];

    // And a signed-in reader on the house Perspective is not seeded either:
    // theirs settles a beat after the first render, so it is not yet certain.
    park();
    render(<ComposedResults query="liverpool" pov="nosfabrica" userPubkey={"9".repeat(64)} onTabChange={vi.fn()} />);
    expect(calls.find((c) => c.params.tab === "notes")?.params.seed ?? []).toEqual([]);
  });

  // Coming back from a result restarted every section from empty; the
  // single-list tabs have restored from memory for a while.
  it("comes back showing what it was showing, without asking again", async () => {
    const note = hitOf(ev("kept", 1, "9".repeat(64), "still here"), "sam");
    let handed: Record<string, SearchHit[]> = {};
    const first = render(
      <ComposedResults
        query="liverpool"
        pov="nosfabrica"
        onTabChange={vi.fn()}
        onSectionHits={(h) => {
          handed = h;
        }}
      />,
    );
    sectionCall("notes").emit({ hits: [note], eose: true, timeMs: 40 });
    await screen.findByTestId("serp-row-kept");
    first.unmount();
    expect(handed.notes?.map((h) => h.event.id)).toEqual(["kept"]);

    calls = [];
    render(<ComposedResults query="liverpool" pov="nosfabrica" onTabChange={vi.fn()} seeds={handed} />);
    // Handed straight back to the section as its seed, so searchStream shows it
    // before the relay answers (the seed's own behaviour is covered in
    // services/search.test.ts).
    expect(calls.find((c) => c.params.tab === "notes")?.params.seed?.map((h) => h.event.id)).toEqual(["kept"]);
  });

  it("coming back within the minute asks only for what is new, and says when the page was answered", () => {
    const note = hitOf(ev("kept", 1, "9".repeat(64), "still here"), "sam");
    const page = (answeredAt?: number, onSectionHits = vi.fn()) =>
      render(
        <ComposedResults
          query="liverpool"
          pov="nosfabrica"
          onTabChange={vi.fn()}
          seeds={{ notes: [note] }}
          answeredAt={answeredAt}
          onSectionHits={onSectionHits}
        />,
      );
    const at = Date.now() - 5000;
    const kept = vi.fn();
    const fresh = page(at, kept);
    expect(sectionCall("notes").params.since).toBe(note.event.created_at);
    // Nothing was held for Music, so it is asked in full.
    expect(sectionCall("music").params.since).toBeUndefined();
    fresh.unmount();
    expect(kept).toHaveBeenCalledWith(expect.anything(), at);

    calls = [];
    const later = vi.fn();
    const old = page(undefined, later);
    expect(sectionCall("notes").params.since).toBeUndefined();
    old.unmount();
    // Left before every section had answered: not an answer to stand on.
    expect(later).toHaveBeenCalledWith(expect.anything(), undefined);
  });

  it("doesn't take the last words' answers for the new words'", () => {
    const kept = vi.fn();
    const page = (query: string) => (
      <ComposedResults query={query} pov="nosfabrica" onTabChange={vi.fn()} onSectionHits={kept} />
    );
    const view = render(page("liverpool"));
    act(() => calls.forEach((c) => c.emit({ hits: [], eose: true, timeMs: 5 })));
    view.rerender(page("everton"));
    view.unmount();
    expect(kept).toHaveBeenLastCalledWith(expect.anything(), undefined);

    calls = [];
    const whole = render(page("chelsea"));
    act(() => calls.forEach((c) => c.emit({ hits: [], eose: true, timeMs: 5 })));
    whole.unmount();
    expect(kept).toHaveBeenLastCalledWith(expect.anything(), expect.any(Number));
  });

  it("starts loading a person's profile while the pointer is on their face", async () => {
    const [enter, leave] = [vi.fn(), vi.fn()];
    render(
      <ComposedResults
        query="kop"
        pov="nosfabrica"
        onTabChange={vi.fn()}
        onPrefetchEnter={enter}
        onPrefetchLeave={leave}
      />,
    );
    const pk = "a".repeat(64);
    sectionCall("people").emit({ hits: [hitOf(ev("p1", 0, pk, "{}"), "kop")], eose: true, timeMs: 5 });
    const face = await screen.findByTestId(`serp-person-${pk.slice(0, 8)}`);
    fireEvent.mouseEnter(face);
    expect(enter).toHaveBeenCalledWith(expect.objectContaining({ pubkey: pk }));
    fireEvent.mouseLeave(face);
    expect(leave).toHaveBeenCalledTimes(1);
  });

  // A shared REQ answers only when nearly all of it is ready, so the people go on their own.
  it("asks for the people on their own, first, and every other section on one shared subscription", () => {
    render(<ComposedResults query="liverpool" pov="nosfabrica" onTabChange={vi.fn()} />);
    expect(calls.length).toBeGreaterThan(1);
    expect(calls[0].params).toMatchObject({ tab: "people" });
    expect(calls[0].params.group).toBeUndefined();
    expect(calls.slice(1).every((c) => c.params.group === "search-top")).toBe(true);
  });

  it("says it is loading once, through the skeletons", () => {
    render(<ComposedResults query="liverpool" pov="nosfabrica" onTabChange={vi.fn()} />);
    expect(screen.getByTestId("serp-skeleton-people")).toBeInTheDocument();
    expect(screen.queryByTestId("composed-loading")).toBeNull();
  });

  // The sections follow the evidence (lib/topOrder): a topic leads with what
  // the words asked for and the latest, People beneath; a handle leads with People.
  it("puts People after Latest for a topic, and first for a handle", async () => {
    const before = (a: HTMLElement, b: HTMLElement) =>
      Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    const person = hitOf(ev("p1", 0, "a".repeat(64), JSON.stringify({ name: "kop" })), "kop");
    const note = hitOf(ev("n1", 1, "b".repeat(64), "liverpool won again"), "liverpool won again");

    const topic = render(<ComposedResults query="liverpool" pov="nosfabrica" onTabChange={vi.fn()} />);
    sectionCall("people").emit({ hits: [person], eose: true, timeMs: 50 });
    sectionCall("notes").emit({ hits: [note], eose: true, timeMs: 60 });
    const people = await screen.findByTestId("serp-section-people");
    const latest = await screen.findByTestId("serp-section-latest");
    expect(before(latest, people)).toBe(true);
    topic.unmount();
    calls.length = 0;

    render(<ComposedResults query="@kop" pov="nosfabrica" onTabChange={vi.fn()} />);
    sectionCall("people").emit({ hits: [person], eose: true, timeMs: 50 });
    sectionCall("notes").emit({ hits: [note], eose: true, timeMs: 60 });
    const people2 = await screen.findByTestId("serp-section-people");
    const latest2 = await screen.findByTestId("serp-section-latest");
    expect(before(people2, latest2)).toBe(true);
  });

  it("People, Latest and Articles hold their place while loading, then fill or collapse", async () => {
    render(<ComposedResults query="liverpool" pov="nosfabrica" onTabChange={vi.fn()} />);
    expect(screen.getByTestId("serp-skeleton-people")).toBeInTheDocument();
    expect(screen.getByTestId("serp-skeleton-latest")).toBeInTheDocument();
    expect(screen.getByTestId("serp-skeleton-articles")).toBeInTheDocument();
    expect(screen.queryByTestId("serp-skeleton-shop")).toBeNull();
    expect(screen.queryByTestId("serp-skeleton-happening")).toBeNull();

    sectionCall("people").emit({
      hits: [hitOf(ev("p1", 0, "a".repeat(64), JSON.stringify({ name: "kop" })), "kop")],
      eose: false,
      timeMs: 50,
    });
    const people = await screen.findByTestId("serp-section-people");
    expect(screen.queryByTestId("serp-skeleton-people")).toBeNull();
    expect(people.className).toMatch(/fadeIn/);

    // Nothing at all → the placeholder collapses rather than sit empty.
    sectionCall("notes").emit({ hits: [], eose: true, timeMs: 80 });
    await vi.waitFor(() => expect(screen.queryByTestId("serp-skeleton-latest")).toBeNull());
    expect(screen.queryByTestId("serp-section-latest")).toBeNull();

    // Still waiting → still holding its place.
    expect(screen.getByTestId("serp-skeleton-articles")).toBeInTheDocument();
  });

  // The same floor the tabs hold (probed 2026-09-05: two aéPiot accounts
  // scoring 0 and 0.0198 filled 38 of the 40 newest "Ainsley Costello"
  // notes): known-low authors stay off every section, the page says how many
  // once, and "Show everyone" lifts it.
  it("holds the verified line across the sections, says how many it held back, and Show everyone lifts it", async () => {
    const SPAM = "3".repeat(64);
    scoreOfMock.mockImplementation((pk) => (pk === SPAM ? 0.0198 : 0.8));
    const rewrite = vi.fn();
    render(<ComposedResults query="ainsley" pov="nosfabrica" onTabChange={vi.fn()} onQueryRewrite={rewrite} />);
    sectionCall("notes").emit({
      hits: [
        hitOf(ev("n1", 1, SPAM, "#STRANGE #OCCASION https://aepiot.com/?q=strange"), "aéPiot"),
        hitOf(ev("n2", 1, SPAM, "#RIGHT #HERE https://aepiot.ro/"), "aéPiot"),
        hitOf(ev("n3", 1, "5".repeat(64), "Share Your Bitcoin Journey Ep 15 is live."), "David"),
      ],
      eose: true,
      timeMs: 100,
    });
    await screen.findByTestId("serp-row-n3");
    expect(screen.queryByTestId("serp-row-n1")).toBeNull();
    expect(screen.queryByTestId("serp-row-n2")).toBeNull();
    const notice = screen.getByTestId("search-floor-notice");
    expect(notice).toHaveTextContent(/2 results hidden/);
    fireEvent.click(within(notice).getByTestId("search-floor-show-all"));
    expect(rewrite).toHaveBeenCalledWith("ainsley include:spam");
    scoreOfMock.mockImplementation(() => 0.8);
  });

  // A Top story read "Livestream with nostr:npub19r9qrxmckj2…is Live!" — the
  // raw key in the headline, where the plain rows already say the name
  // (Benjamin, 2026-09-09). A story tile names the person it mentions too.
  it("a story tile names the person its headline mentions, never the raw key", async () => {
    const JOE = "7".repeat(64);
    knownNames.set(JOE, { name: "Joe Martin" });
    render(<ComposedResults query="joe martin" pov="nosfabrica" onTabChange={vi.fn()} />);
    sectionCall("notes").emit({
      // Three or nothing — the strip needs company (7f6971ab).
      hits: [
        hitOf(
          ev(
            "s1",
            1,
            "8".repeat(64),
            `Livestream with nostr:${nip19.npubEncode(JOE)} is Live! https://shosho.live/joemartin`,
          ),
          "shosho.live",
        ),
        hitOf(ev("s2", 1, "2".repeat(64), NEWS(2)), "Echo"),
        hitOf(ev("s3", 1, "3".repeat(64), NEWS(3)), "Guardian"),
      ],
      eose: true,
      timeMs: 100,
    });
    const card = await screen.findByTestId("top-story-s1");
    await vi.waitFor(() => expect(card).toHaveTextContent("Livestream with @Joe Martin is Live!"));
    expect(card).not.toHaveTextContent("nostr:npub");
  });

  it("captions a Top story with its site, not the person who posted it", async () => {
    render(<ComposedResults query="liverpool" pov="nosfabrica" onTabChange={vi.fn()} />);
    sectionCall("notes").emit({
      // Three or nothing — the strip needs company.
      hits: [
        hitOf(ev("s1", 1, "a".repeat(64), NEWS(1)), "Liverpool"),
        hitOf(ev("s2", 1, "2".repeat(64), NEWS(2)), "Echo"),
        hitOf(ev("s3", 1, "3".repeat(64), NEWS(3)), "Guardian"),
      ],
      eose: true,
      timeMs: 50,
    });
    const tile = await screen.findByTestId("top-story-s1");
    expect(tile).toHaveTextContent("liverpoolecho.co.uk");
    expect(tile).not.toHaveTextContent("Unknown");
    expect(screen.queryByTestId("story-poster")).toBeNull();
  });

  it("leads Latest with a Top stories strip of news-shaped notes, the rest as rows", async () => {
    render(<ComposedResults query="liverpool" pov="nosfabrica" onTabChange={vi.fn()} />);
    sectionCall("notes").emit({
      hits: [
        hitOf(ev("n1", 1, "1".repeat(64), NEWS(1)), "Echo"),
        hitOf(ev("n2", 1, "2".repeat(64), "Just a plain note about Liverpool"), "fan"),
        hitOf(ev("n3", 1, "3".repeat(64), NEWS(3)), "Guardian"),
        hitOf(ev("n6", 1, "6".repeat(64), NEWS(6)), "Times"),
      ],
      eose: true,
      timeMs: 100,
    });
    const strip = await screen.findByTestId("serp-top-stories");
    const cards = [...strip.querySelectorAll('[data-testid^="top-story-"]')].map((c) => c.getAttribute("data-testid"));
    expect(cards).toEqual(["top-story-n1", "top-story-n3", "top-story-n6"]);
    const card = screen.getByTestId("top-story-n1");
    expect(card).toHaveTextContent("Liverpool complete the record signing of Bradley Barcola 1");
    expect(card).toHaveTextContent("liverpoolecho.co.uk");
    expect(card.querySelector("img")?.getAttribute("src")).toBe("https://cdn.example/photo-1.jpg");
    // The headline goes to the article; the card sits in the Latest section.
    const headline = card.querySelector('a[href="https://www.liverpoolecho.co.uk/story-1"]');
    expect(headline).not.toBeNull();
    // Outlets should see Brainstorm in their analytics: noopener, no noreferrer.
    expect(headline?.getAttribute("rel")).toBe("noopener");
    // Strip items don't repeat as rows; the plain note still does.
    expect(screen.queryByTestId("serp-row-n1")).toBeNull();
    expect(screen.getByTestId("serp-row-n2")).toBeInTheDocument();
    // Latest is only notes: saying "· Note" on every row says nothing.
    expect(within(screen.getByTestId("serp-row-n2")).queryByTestId("kind-pill")).toBeNull();
  });

  // People first, feeds after: nothing hidden, but a network of people leads.
  it("sorts feed accounts after people in Latest and marks them, and lets a person's article lead the bento", async () => {
    render(<ComposedResults query="bitcoin" pov="nosfabrica" onTabChange={vi.fn()} />);
    const feedHit = (id: string, pk: string, name: string, bot?: boolean) => ({
      event: ev(id, 1, pk, `Price update ${id}`),
      author: { ...author(pk, name), ...(bot ? { bot: true } : {}) },
      rank: null,
    });
    sectionCall("notes").emit({
      hits: [
        feedHit("f1", "1".repeat(64), "Bitcoin Magazine (News Bot)"),
        hitOf(ev("h1", 1, "2".repeat(64), "Bought my first sats today"), "alice"),
        feedHit("f2", "3".repeat(64), "quietwire", true),
        hitOf(ev("h2", 1, "4".repeat(64), "Running a node is easier than it looks"), "bob"),
      ],
      eose: true,
      timeMs: 100,
    });
    const latest = await screen.findByTestId("serp-section-latest");
    const rows = [...latest.querySelectorAll('[data-testid^="serp-row-"]')].map((r) => r.getAttribute("data-testid"));
    expect(rows).toEqual(["serp-row-h1", "serp-row-h2", "serp-row-f1", "serp-row-f2"]);
    expect(within(screen.getByTestId("serp-row-f1")).getByTestId("serp-feed")).toBeInTheDocument();
    expect(within(screen.getByTestId("serp-row-f2")).getByTestId("serp-feed")).toBeInTheDocument();
    expect(within(screen.getByTestId("serp-row-h1")).queryByTestId("serp-feed")).toBeNull();

    const article = (id: string, pk: string, name: string, bot?: boolean) => ({
      event: ev(id, 30023, pk, "Body", [
        ["d", id],
        ["title", `Article ${id}`],
        ["image", `https://cdn.example/${id}.jpg`],
      ]),
      author: { ...author(pk, name), ...(bot ? { bot: true } : {}) },
      rank: null,
    });
    sectionCall("articles").emit({
      hits: [article("fa", "5".repeat(64), "TFTC (News Bot)"), article("pa", "6".repeat(64), "carol")],
      eose: true,
      timeMs: 100,
    });
    const articles = await screen.findByTestId("serp-section-articles");
    expect(within(articles).getByTestId("article-lead-pa")).toBeInTheDocument();
    expect(within(articles).getByTestId("article-tile-fa")).toBeInTheDocument();
  });

  // A spec (kind 30817) rides in the Articles section and must not pass for an
  // essay — it has no NIP number to say so. The essay says nothing by default
  // (Benjamin, 2026-09-24: labels on every card wait for the switch).
  it("a spec in the Articles section says Spec; an essay says nothing by default", async () => {
    render(<ComposedResults query="scheduler dvm" pov="nosfabrica" onTabChange={vi.fn()} />);
    const pk = "7".repeat(64);
    sectionCall("articles").emit({
      hits: [
        {
          event: ev("s1", 30817, pk, "# Scheduler DVM", [
            ["d", "s1"],
            ["title", "Scheduler DVM"],
            ["k", "5905"],
          ]),
          author: author(pk, "russell"),
          rank: null,
        },
        {
          event: ev("e1", 30023, pk, "Body", [
            ["d", "e1"],
            ["title", "Building a DVM"],
          ]),
          author: author(pk, "russell"),
          rank: null,
        },
      ],
      eose: true,
      timeMs: 100,
    });
    const section = await screen.findByTestId("serp-section-articles");
    expect(within(within(section).getByTestId("serp-row-s1")).getByTestId("kind-pill")).toHaveTextContent("Spec");
    expect(within(within(section).getByTestId("serp-row-e1")).queryByTestId("kind-pill")).toBeNull();
  });

  // Benjamin: "when Latest is showing there should always be 3" — a strip of
  // two reads as an accident. Pictured news leads; when that runs short the
  // strip fills to three with unpictured news, then with pictured notes.
  it("fills the strip to three: pictured news, then unpictured news, then pictured notes", async () => {
    render(<ComposedResults query="liverpool" pov="nosfabrica" onTabChange={vi.fn()} />);
    const NO_PIC = "Liverpool confirm the Barcola fee\nhttps://www.theguardian.com/story-4\nSummary 4.";
    sectionCall("notes").emit({
      hits: [
        hitOf(ev("n1", 1, "1".repeat(64), NEWS(1)), "Echo"),
        hitOf(ev("n2", 1, "2".repeat(64), "Just a plain note about Liverpool"), "fan"),
        hitOf(ev("n4", 1, "4".repeat(64), NO_PIC), "Guardian"),
        hitOf(ev("n5", 1, "5".repeat(64), "Anfield tonight https://cdn.example/anfield.jpg"), "fan2"),
      ],
      eose: true,
      timeMs: 100,
    });
    const strip = await screen.findByTestId("serp-top-stories");
    const cards = [...strip.querySelectorAll('[data-testid^="top-story-"]')].map((c) => c.getAttribute("data-testid"));
    expect(cards).toEqual(["top-story-n1", "top-story-n4", "top-story-n5"]);
    // The unpictured story still names its source; the pictured note's first line is its headline.
    expect(screen.getByTestId("top-story-n4")).toHaveTextContent("theguardian.com");
    expect(screen.getByTestId("top-story-n4").querySelector('[data-testid="story-image"]')).toBeNull();
    expect(screen.getByTestId("top-story-n5")).toHaveTextContent("Anfield tonight");
    expect(screen.getByTestId("top-story-n5").querySelector('[data-testid="story-image"]')?.getAttribute("src")).toBe(
      "https://cdn.example/anfield.jpg",
    );
    // Strip items don't repeat as rows.
    expect(screen.queryByTestId("serp-row-n5")).toBeNull();
    expect(screen.getByTestId("serp-row-n2")).toBeInTheDocument();
  });

  // Benjamin, over a strip led by a whisperme.org card with nothing but a big
  // grey globe: a story without a picture reads as words — the source and the
  // headline, Google's text-only top-story card — never a placeholder tile.
  it("an unpictured story is a text card: source and headline, no placeholder tile", async () => {
    render(<ComposedResults query="liverpool" pov="nosfabrica" onTabChange={vi.fn()} />);
    const NO_PIC = "Deplatformed by your payment processor?\nhttps://whisperme.org/story-9\nSummary 9.";
    sectionCall("notes").emit({
      hits: [
        hitOf(ev("n1", 1, "1".repeat(64), NEWS(1)), "Echo"),
        hitOf(ev("n9", 1, "9".repeat(64), NO_PIC), "WhisperMe"),
        hitOf(ev("n3", 1, "3".repeat(64), NEWS(3)), "Times"),
      ],
      eose: true,
      timeMs: 100,
    });
    const card = await screen.findByTestId("top-story-n9");
    expect(card.querySelector('[data-testid="story-placeholder"]')).toBeNull();
    expect(card.querySelector('[data-testid="story-text"]')).not.toBeNull();
    expect(card).toHaveTextContent("whisperme.org");
    expect(card).toHaveTextContent("Deplatformed by your payment processor?");
  });

  // Benjamin, over a placeholder card: "make sure the images are showing
  // correctly for these". News bots post headline + link, no picture — the
  // article has one. An unpictured story asks the link-metadata proxy and
  // shows the article's image when it answers.
  it("an unpictured story takes its image from the link's metadata", async () => {
    unfurlMock.mockImplementation((url) =>
      Promise.resolve(
        url.includes("theguardian")
          ? { title: null, description: null, image: "https://i.guim.co.uk/barcola.jpg", siteName: null }
          : null,
      ),
    );
    render(<ComposedResults query="liverpool" pov="nosfabrica" onTabChange={vi.fn()} />);
    const NO_PIC = "Liverpool confirm the Barcola fee\nhttps://www.theguardian.com/story-4\nSummary 4.";
    sectionCall("notes").emit({
      hits: [
        hitOf(ev("n1", 1, "1".repeat(64), NEWS(1)), "Echo"),
        hitOf(ev("n4", 1, "4".repeat(64), NO_PIC), "Guardian"),
        hitOf(ev("n3", 1, "3".repeat(64), NEWS(3)), "Times"),
      ],
      eose: true,
      timeMs: 100,
    });
    const card = await screen.findByTestId("top-story-n4");
    await vi.waitFor(() =>
      expect(card.querySelector('[data-testid="story-image"]')?.getAttribute("src")).toBe(
        "https://i.guim.co.uk/barcola.jpg",
      ),
    );
    expect(unfurlMock).toHaveBeenCalledWith("https://www.theguardian.com/story-4");
    // A pictured story never asks.
    expect(unfurlMock).not.toHaveBeenCalledWith("https://www.liverpoolecho.co.uk/story-1");
  });

  // Benjamin, over three placeholder cards: "can we show the thumbnails for
  // those videos and articles in Latest?" Two of the three need no proxy at
  // all: a YouTube link has a thumbnail at a known address, and a link that
  // IS a video file can show its own first frame.
  it("YouTube links wear YouTube's thumbnail; video-file links show their first frame", async () => {
    render(<ComposedResults query="liverpool" pov="nosfabrica" onTabChange={vi.fn()} />);
    const YT =
      "US Downplays Iran Attacks on Bases in Kuwait and the UAE\nhttps://www.youtube.com/watch?v=dQw4w9WgXcQ\nRicemoon covers the week.";
    const MP4 =
      "NEW - Minister says teams of professionals worked for a year\nhttps://blossom.primal.net/9714.mp4\nFLASH";
    sectionCall("notes").emit({
      hits: [
        hitOf(ev("y1", 1, "1".repeat(64), YT), "Ricemoon"),
        hitOf(ev("v1", 1, "2".repeat(64), MP4), "FLASH"),
        hitOf(ev("n3", 1, "3".repeat(64), NEWS(3)), "Echo"),
      ],
      eose: true,
      timeMs: 100,
    });
    const yt = await screen.findByTestId("top-story-y1");
    expect(yt.querySelector('[data-testid="story-image"]')?.getAttribute("src")).toBe(
      "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg",
    );
    const vid = screen.getByTestId("top-story-v1");
    expect(vid.querySelector('[data-testid="story-video"]')?.getAttribute("src")).toBe(
      "https://blossom.primal.net/9714.mp4#t=0.1",
    );
    expect(vid.querySelector('[data-testid="story-placeholder"]')).toBeNull();
  });

  it("one or two eligible stories make no strip — three or nothing", async () => {
    render(<ComposedResults query="liverpool" pov="nosfabrica" onTabChange={vi.fn()} />);
    sectionCall("notes").emit({
      hits: [
        hitOf(ev("n1", 1, "1".repeat(64), NEWS(1)), "Echo"),
        hitOf(ev("n3", 1, "3".repeat(64), NEWS(3)), "Guardian"),
      ],
      eose: true,
      timeMs: 100,
    });
    await screen.findByTestId("serp-row-n1");
    expect(screen.queryByTestId("serp-top-stories")).toBeNull();
    expect(screen.getByTestId("serp-row-n3")).toBeInTheDocument();
  });

  // Benjamin: "for the Articles section make the images bigger, like bento
  // style, so it feels like a nice break-up within the feed." One lead
  // article with a big picture, compact picture tiles beside it, then any
  // overflow as rows. Articles without a picture get the outlet-style
  // placeholder rather than a broken frame.
  it("lays Articles out as a bento of covered pieces — lead, tiles — with coverless ones as rows beneath", async () => {
    render(<ComposedResults query="liverpool" pov="nosfabrica" onTabChange={vi.fn()} />);
    const article = (id: string, pk: string, title: string, image?: string) =>
      hitOf(
        ev(id, 30023, pk, "Long-form body", [
          ["d", id],
          ["title", title],
          ["summary", `Summary of ${title}`],
          ...(image ? [["image", image]] : []),
        ]),
        `author-${id}`,
      );
    sectionCall("articles").emit({
      hits: [
        article("a1", "1".repeat(64), "Anfield through the ages", "https://cdn.example/anfield.jpg"),
        article("a2", "2".repeat(64), "The Kop's songbook", "https://cdn.example/kop.jpg"),
        article("a3", "3".repeat(64), "Scouse cuisine, ranked"),
        article("a4", "4".repeat(64), "Ferry across the Mersey", "https://cdn.example/ferry.jpg"),
        article("a5", "5".repeat(64), "Fifth piece, no room in the grid", "https://cdn.example/five.jpg"),
      ],
      eose: true,
      timeMs: 100,
    });
    const section = await screen.findByTestId("serp-section-articles");
    const lead = within(section).getByTestId("article-lead-a1");
    // An essay with a cover says nothing by default; only a spec would.
    expect(within(lead).queryByTestId("kind-pill")).toBeNull();
    expect(lead).toHaveTextContent("Anfield through the ages");
    expect(lead).toHaveTextContent("Summary of Anfield through the ages");
    expect(lead).toHaveTextContent("author-a1");
    expect(lead.querySelector('[data-testid="article-image"]')?.getAttribute("src")).toBe(
      "https://cdn.example/anfield.jpg",
    );
    // Covered articles fill the grid; the one without a cover is not an empty
    // tile but a text row beneath — nothing dropped, no tile left blank.
    const tiles = [...section.querySelectorAll('[data-testid^="article-tile-"]')].map((t) =>
      t.getAttribute("data-testid"),
    );
    for (const tile of section.querySelectorAll('[data-testid^="article-tile-"]'))
      expect(within(tile as HTMLElement).queryByTestId("kind-pill")).toBeNull();
    expect(tiles).toEqual(["article-tile-a2", "article-tile-a4", "article-tile-a5"]);
    expect(within(section).queryByTestId("article-placeholder")).toBeNull();
    expect(within(section).getByTestId("serp-row-a3")).toBeInTheDocument();
    // The rows beneath the bento keep their breathing room: the list is
    // spaced like every other run of rows and stands off the grid.
    const rows = within(section).getByTestId("articles-rows");
    expect(rows.className).toMatch(/\bspace-y-/);
    expect(rows.className).toMatch(/\bmt-\d/);
    expect(within(section).getByTestId("serp-row-a3")).toHaveTextContent("Scouse cuisine, ranked");
    expect(within(section).queryByTestId("serp-row-a1")).toBeNull();
    expect(within(section).queryByTestId("serp-row-a5")).toBeNull();
    // The lead opens the article on the reader, addressed by kind, author and name.
    fireEvent.click(lead);
    expect(window.location.pathname).toMatch(/^\/e\/naddr1/);
  });

  it("no pictured news, no strip — Latest stays rows", async () => {
    render(<ComposedResults query="liverpool" pov="nosfabrica" onTabChange={vi.fn()} />);
    sectionCall("notes").emit({
      hits: [hitOf(ev("n2", 1, "2".repeat(64), "Just a plain note about Liverpool"))],
      eose: true,
      timeMs: 100,
    });
    await screen.findByTestId("serp-row-n2");
    expect(screen.queryByTestId("serp-top-stories")).toBeNull();
  });

  // Amethyst's Media read as eight grey tiles named "com.vitorpamplona.amethyst@1.05.1"
  // (2026-09-07): Zap Store's per-release installers ride kind 1063 too. The
  // Media TAB already keeps a 1063 only for a media mime; the section follows.
  it("an installer riding kind 1063 is not media — no tile, no row; a picture riding it stays", async () => {
    render(<ComposedResults query="amethyst" pov="nosfabrica" onTabChange={vi.fn()} />);
    sectionCall("media").emit({
      hits: [
        hitOf(
          ev("3".repeat(64), 1063, "3".repeat(64), "com.vitorpamplona.amethyst@1.05.1", [
            ["m", "application/vnd.android.package-archive"],
            ["url", "https://github.com/x/amethyst.apk"],
            ["size", "45839275"],
          ]),
          "Amethyst",
        ),
        hitOf(
          ev("4".repeat(64), 1063, "4".repeat(64), "", [
            ["m", "image/jpeg"],
            ["url", "https://cdn.example/pic.jpg"],
          ]),
          "Pic",
        ),
      ],
      eose: true,
      timeMs: 100,
    });
    await screen.findByTestId(`media-tile-${"4".repeat(64)}`);
    expect(screen.queryByTestId(`media-tile-${"3".repeat(64)}`)).toBeNull();
    expect(screen.queryByTestId(`serp-row-${"3".repeat(64)}`)).toBeNull();
    expect(screen.queryByText(/amethyst@1\.05\.1/)).toBeNull();
  });

  it("renders Media as a tile grid: photos as images, videos with a play badge, captions with author and age", async () => {
    render(<ComposedResults query="liverpool" pov="nosfabrica" onTabChange={vi.fn()} />);
    sectionCall("media").emit({
      hits: [
        hitOf(
          ev("1".repeat(64), 20, "1".repeat(64), "Anfield at night", [
            ["imeta", "url https://cdn.example/anfield.jpg", "m image/jpeg"],
          ]),
          "Sports Central",
        ),
        hitOf(
          ev("2".repeat(64), 21, "2".repeat(64), "Goal!", [
            ["imeta", "url https://cdn.example/goal.mp4", "m video/mp4", "image https://cdn.example/goal-poster.jpg"],
          ]),
          "AFP",
        ),
      ],
      eose: true,
      timeMs: 100,
    });
    const grid = await screen.findByTestId("serp-media-grid");
    expect(grid.className).toMatch(/grid/);
    const photo = screen.getByTestId(`media-tile-${"1".repeat(64)}`);
    expect(within(photo).queryByTestId("kind-pill")).toBeNull(); // the picture says what it is
    expect(photo.querySelector("img")?.getAttribute("src")).toBe("https://cdn.example/anfield.jpg");
    expect(photo).toHaveTextContent("Sports Central");
    expect(photo.querySelector('[data-testid="media-tile-play"]')).toBeNull();
    const video = screen.getByTestId(`media-tile-${"2".repeat(64)}`);
    expect(within(video).queryByTestId("kind-pill")).toBeNull();
    expect(video.querySelector("img")?.getAttribute("src")).toBe("https://cdn.example/goal-poster.jpg");
    expect(video.querySelector('[data-testid="media-tile-play"]')).not.toBeNull();
    // Benjamin: a tap on the picture or the play badge opens THE MEDIA, full
    // view, playing — X / Instagram / TikTok — never the post. The caption
    // beneath is the way to the post.
    fireEvent.click(photo.querySelector('[data-testid="media-tile-media"]')!);
    // …and the full view knows whose it is and where the post lives.
    expect(openLightboxMock).toHaveBeenLastCalledWith(
      [{ url: "https://cdn.example/anfield.jpg", kind: "image" }],
      0,
      expect.objectContaining({
        author: expect.objectContaining({ name: "Sports Central", npub: "npub1Sports Central" }),
        postHref: expect.stringMatching(/^\/e\/nevent1/),
      }),
    );
    expect(window.location.pathname).toBe("/");
    fireEvent.click(video.querySelector('[data-testid="media-tile-play"]')!);
    expect(openLightboxMock).toHaveBeenLastCalledWith(
      [
        {
          url: "https://cdn.example/goal.mp4",
          kind: "video",
          poster: "https://cdn.example/goal-poster.jpg",
          loop: false,
        },
      ],
      0,
      expect.objectContaining({ author: expect.objectContaining({ name: "AFP" }) }),
    );
    expect(window.location.pathname).toBe("/");
    fireEvent.click(photo.querySelector('[data-testid="media-tile-caption"]')!);
    expect(window.location.pathname).toMatch(/^\/e\/nevent1/);
    // No text rows for media any more.
    expect(screen.queryByTestId(`serp-row-${"1".repeat(64)}`)).toBeNull();
  });
});

// Benjamin, over five grey squares in TheGrinder's Media: "how can we show
// thumbnails for this media". There is nothing to show — the Satellite CDN
// answers 502 and Flare's bucket no longer exists — so, as Google does with a
// dead image, the tile leaves the grid. The note stays reachable as text.
describe("Media tiles whose media is gone", () => {
  it("a video that fails to load, or a picture that does, leaves the grid; the rest stay", async () => {
    render(<ComposedResults query="thegrinder" pov="nosfabrica" onTabChange={vi.fn()} />);
    sectionCall("media").emit({
      hits: [
        hitOf(
          ev(
            "a".repeat(64),
            1,
            "1".repeat(64),
            "Detroit: Become Human https://flare-pub.s3.amazonaws.com/u/x/video/1z",
            [["imeta", "url https://flare-pub.s3.amazonaws.com/u/x/video/1z", "m video/mp4"]],
          ),
          "TheGrinder",
        ),
        hitOf(
          ev("b".repeat(64), 20, "1".repeat(64), "Old photo", [
            ["imeta", "url https://cdn.satellite.earth/gone.jpg", "m image/jpeg"],
          ]),
          "TheGrinder",
        ),
        hitOf(
          ev("c".repeat(64), 20, "1".repeat(64), "GM coffeechain", [
            ["imeta", "url https://i.nostr.build/fine.png", "m image/jpeg"],
          ]),
          "TheGrinder",
        ),
      ],
      eose: true,
      timeMs: 100,
    });
    const dead = await screen.findByTestId(`media-tile-${"a".repeat(64)}`);
    const frame = dead.querySelector("video")!;
    expect(frame).not.toBeNull();
    fireEvent.error(frame);
    expect(screen.queryByTestId(`media-tile-${"a".repeat(64)}`)).toBeNull();

    const photo = screen.getByTestId(`media-tile-${"b".repeat(64)}`);
    fireEvent.error(photo.querySelector("img")!);
    expect(screen.queryByTestId(`media-tile-${"b".repeat(64)}`)).toBeNull();

    expect(screen.getByTestId(`media-tile-${"c".repeat(64)}`)).toBeInTheDocument();
    expect(
      screen
        .getByTestId("serp-media-grid")
        .querySelectorAll(
          '[data-testid^="media-tile-"]:not([data-testid$="-media"]):not([data-testid$="-caption"]):not([data-testid$="-play"])',
        ),
    ).toHaveLength(1);
  });
});

describe("ComposedResults", () => {
  it("fires the five purpose-ranked section streams in parallel", () => {
    render(<ComposedResults query="liverpool" pov="nosfabrica" onTabChange={vi.fn()} />);
    const tabs = calls.map((c) => c.params.tab);
    // Happening draws from BOTH calendar events and live streams now that
    // they are separate verticals.
    expect(tabs).toEqual(expect.arrayContaining(["people", "notes", "articles", "events", "live", "media"]));
    // Benjamin's call: the CONTENT sections lead with what's fresh —
    // scattered timestamps read as random. People stays trust-ranked (no
    // timestamps there to scatter); Articles are evergreen and go by match.
    for (const tab of ["events", "live", "media"]) {
      expect(sectionCall(tab).query).toBe("liverpool sort:recent");
    }
    // Latest is the raw newest posts, so it alone reads above a trust floor (lib/searchSyntax latestFloor).
    expect(sectionCall("notes").query).toBe("liverpool sort:recent filter:rank:gte:10");
    expect(sectionCall("articles").query).toBe("liverpool");
    expect(sectionCall("people").query).toBe("liverpool");
    expect(sectionCall("people").params.limit).toBeLessThanOrEqual(10);
  });

  // Everything is its sections, each routed by kind — so `kind:32267` typed
  // by an agent, or reached from a spec's chip, was dealt to eight sections
  // none of which carry it, and every one finished empty: "Nothing found",
  // with two thousand apps on the relay (Benjamin, 2026-09-23, from the
  // AI Agent Communication spec). A typed kind no section carries gets a
  // section of its own, asking for exactly that.
  it("a typed kind no section carries gets a section of its own", async () => {
    window.history.replaceState({}, "", "/?q=kind%3A32267");
    render(<ComposedResults query="kind:32267" pov="nosfabrica" onTabChange={vi.fn()} />);

    const byKind = sectionCall("top");
    expect(byKind.params.kinds).toEqual([32267]);
    for (const c of calls) if (c !== byKind) c.emit({ hits: [], eose: true, timeMs: 1 });
    byKind.emit({
      hits: [hitOf(ev("a1", 32267, "a".repeat(64), "", [["name", "Primal"]]), "zapstore")],
      eose: true,
      timeMs: 200,
    });

    const section = await screen.findByTestId("serp-section-kind");
    expect(section).toHaveTextContent("App · kind 32267");
    expect(section).toHaveTextContent("zapstore");
    expect(screen.queryByTestId("composed-empty")).toBeNull();
  });

  // The floor and Verified only read each author's score. The kind section's authors
  // were never asked for one: the floor let anyone through there, and Verified only
  // (reading no score as unverified) emptied it.
  it("asks scores for the kind section's authors, and the floor holds there", async () => {
    const low = "1".repeat(64);
    const high = "2".repeat(64);
    scoreOfMock.mockImplementation((pk) => (pk === low ? 0.0198 : 0.8));
    window.history.replaceState({}, "", "/?q=kind%3A32267");
    render(<ComposedResults query="kind:32267" pov="nosfabrica" onTabChange={vi.fn()} />);

    const byKind = sectionCall("top");
    for (const c of calls) if (c !== byKind) c.emit({ hits: [], eose: true, timeMs: 1 });
    byKind.emit({
      hits: [
        hitOf(ev("a1", 32267, high, "", [["name", "Primal"]]), "zapstore"),
        hitOf(ev("a2", 32267, low, "", [["name", "Spamapp"]]), "spammer"),
      ],
      eose: true,
      timeMs: 200,
    });

    const section = await screen.findByTestId("serp-section-kind");
    expect(scoresAskedMock.mock.calls.at(-1)![0]).toEqual(expect.arrayContaining([high, low]));
    expect(section).toHaveTextContent("Primal");
    expect(section).not.toHaveTextContent("Spamapp");
  });

  // A calendar is in the Events tab but no section shows it — Happening keeps
  // the upcoming window, and a calendar has no date — so a typed kind:31924
  // is not dealt to Happening to be dropped there: it gets its own section.
  it("a typed kind only its tab shows (a calendar) gets a section of its own", async () => {
    window.history.replaceState({}, "", "/?q=kind%3A31924");
    render(<ComposedResults query="kind:31924" pov="nosfabrica" onTabChange={vi.fn()} />);

    const byKind = sectionCall("top");
    expect(byKind.params.kinds).toEqual([31924]);
    for (const c of calls) if (c !== byKind) c.emit({ hits: [], eose: true, timeMs: 1 });
    byKind.emit({
      hits: [
        hitOf(
          ev("cal1", 31924, "a".repeat(64), "", [
            ["d", "m"],
            ["title", "Jednadvacet"],
          ]),
          "einundzwanzig",
        ),
      ],
      eose: true,
      timeMs: 200,
    });

    const section = await screen.findByTestId("serp-section-kind");
    expect(section).toHaveTextContent("Jednadvacet");
    expect(screen.queryByTestId("composed-empty")).toBeNull();
  });

  // Several specs cover most kinds — a capability profile lists forty — so
  // "defined in <the first one back>" was a guess ("Nostr mail settings" for
  // kind 30078). The section names the kind in words with its number, and
  // links the specs that cover it, the first two by name.
  it("the kind section names the kind and the specs that cover it", async () => {
    specsForKindMock.mockResolvedValueOnce([
      ev("s1", 30817, "b".repeat(64), "#", [
        ["d", "zapstore-apps"],
        ["title", "App metadata"],
      ]),
      ev("s2", 30817, "c".repeat(64), "#", [
        ["d", "noornote"],
        ["title", "NoorNote"],
      ]),
      ev("s3", 30817, "d".repeat(64), "#", [
        ["d", "x"],
        ["title", "X"],
      ]),
    ]);
    window.history.replaceState({}, "", "/?q=kind%3A32267");
    render(<ComposedResults query="kind:32267" pov="nosfabrica" onTabChange={vi.fn()} />);
    const byKind = sectionCall("top");
    for (const c of calls) if (c !== byKind) c.emit({ hits: [], eose: true, timeMs: 1 });
    byKind.emit({
      hits: [hitOf(ev("a1", 32267, "a".repeat(64), "", [["name", "Primal"]]), "zapstore")],
      eose: true,
      timeMs: 200,
    });

    const link = await screen.findByTestId("serp-kind-spec");
    expect(link).toHaveTextContent("App metadata, NoorNote +1");
    expect(link.getAttribute("href")).toBe("/?t=nips&q=kind%3A32267");
    expect(screen.getByTestId("serp-section-kind")).toHaveTextContent("App · kind 32267");
    expect(specsForKindMock).toHaveBeenCalledWith(32267);
  });

  // The search relay indexes the kinds it is configured for; most kinds a
  // spec defines (25801, 5905) are not among them. An empty there is the
  // corpus, not the words — say which.
  it("says the kind is not indexed when the relay holds none of it", async () => {
    window.history.replaceState({}, "", "/?q=kind%3A25801");
    render(<ComposedResults query="kind:25801" pov="nosfabrica" onTabChange={vi.fn()} />);
    for (const c of calls) c.emit({ hits: [], eose: true, timeMs: 1 });

    expect(await screen.findByTestId("composed-empty")).toHaveTextContent("Nothing indexed for kind 25801");
  });

  it("a search the server couldn't run is said to be that: never nothing found, and nothing left loading", async () => {
    window.history.replaceState({}, "", "/?q=trams");
    render(<ComposedResults query="trams" pov="nosfabrica" onTabChange={vi.fn()} />);
    expect(screen.getByTestId("serp-skeleton-latest")).toBeInTheDocument();
    for (const c of calls)
      c.emit({ hits: [], eose: false, timeMs: null, error: "Search is running behind.", down: true });
    expect(await screen.findByTestId("sorry-search")).toBeInTheDocument();
    expect(screen.queryByTestId("composed-empty")).toBeNull();
    expect(screen.queryByTestId("serp-skeleton-latest")).toBeNull();
    expect(screen.queryByTestId("serp-skeleton-people")).toBeNull();
  });

  it("draws what the app's root offers under a search that found nothing, handed the words, and nothing without it", async () => {
    // As the root supplies it (TierThreeProvider): the search names nothing it draws there.
    const Offer = ({ words }: { words: string }) => <p data-testid="offered">Add {words}</p>;
    const under = (query: string) =>
      render(
        <SearchEmptyAddOnContext.Provider value={Offer}>
          <ComposedResults query={query} pov="nosfabrica" onTabChange={vi.fn()} />
        </SearchEmptyAddOnContext.Provider>,
      );
    window.history.replaceState({}, "", "/?q=the+sovereign+individual");
    const first = under("the sovereign individual");
    for (const c of calls) c.emit({ hits: [], eose: true, timeMs: 1 });
    expect(await screen.findByTestId("composed-empty")).toHaveTextContent("Nothing found");
    expect(screen.getByTestId("offered")).toHaveTextContent("Add the sovereign individual");
    first.unmount();

    // A kind the relay doesn't index is not a thing to add.
    calls = [];
    window.history.replaceState({}, "", "/?q=kind%3A25801");
    const second = under("kind:25801");
    for (const c of calls) c.emit({ hits: [], eose: true, timeMs: 1 });
    await screen.findByTestId("composed-empty");
    expect(screen.queryByTestId("offered")).toBeNull();
    second.unmount();

    calls = [];
    window.history.replaceState({}, "", "/?q=the+sovereign+individual");
    render(<ComposedResults query="the sovereign individual" pov="nosfabrica" onTabChange={vi.fn()} />);
    for (const c of calls) c.emit({ hits: [], eose: true, timeMs: 1 });
    await screen.findByTestId("composed-empty");
    expect(screen.queryByTestId("offered")).toBeNull();
  });

  it("a typed kind a section already carries asks nothing extra", () => {
    render(<ComposedResults query="dvm spec:" pov="nosfabrica" onTabChange={vi.fn()} />);
    expect(calls.find((c) => c.params.tab === "top")).toBeUndefined();
  });

  // The home feed: NO query at all → the composed page becomes "what's
  // happening on Nostr right now", every content section fresh-first.
  it("streams the whole network when the query is empty (the home feed)", async () => {
    window.history.replaceState({}, "", "/");
    render(<ComposedResults query="" pov="nosfabrica" onTabChange={vi.fn()} />);
    expect(sectionCall("notes").query).toBe("sort:recent filter:rank:gte:10");
    expect(sectionCall("people").query).toBe("");

    sectionCall("notes").emit({
      hits: [hitOf(ev("n1", 1, "a".repeat(64), "gm from the whole network"), "someone")],
      eose: true,
      timeMs: 400,
    });
    expect(await screen.findByTestId("serp-section-latest")).toHaveTextContent("gm from the whole network");
  });

  it("renders sections as their streams answer, with More → switching tabs", async () => {
    const onTabChange = vi.fn();
    render(<ComposedResults query="liverpool" pov="nosfabrica" onTabChange={onTabChange} />);

    sectionCall("notes").emit({
      hits: [hitOf(ev("n1", 1, "a".repeat(64), "Liverpool agree deal"), "reporter")],
      eose: true,
      timeMs: 300,
    });
    expect(await screen.findByTestId("serp-section-latest")).toHaveTextContent("Liverpool agree deal");

    fireEvent.click(screen.getByTestId("serp-more-latest"));
    expect(onTabChange).toHaveBeenCalledWith("notes");
    // Sections with nothing to show render nothing.
    expect(screen.queryByTestId("serp-section-media")).toBeNull();
  });

  // Staging showed five kind-31925 requests within 150ms for one page: the
  // events arrive in bursts and each burst re-asked who was going.
  it("asks who is going once, however many bursts the events arrive in", async () => {
    render(<ComposedResults query="liverpool" pov="nosfabrica" onTabChange={vi.fn()} />);
    const nowSec = Math.floor(Date.now() / 1000);
    const cal = (id: string, pk: string, start: number) =>
      hitOf(
        ev(id, 31923, pk, "", [
          ["d", id],
          ["title", `Meetup ${id}`],
          ["start", String(start)],
        ]),
        "club",
      );
    const events = sectionCall("events");

    events.emit({ hits: [cal("a", "1".repeat(64), nowSec + 86_400)] });
    events.emit({ hits: [cal("a", "1".repeat(64), nowSec + 86_400), cal("b", "2".repeat(64), nowSec + 172_800)] });
    events.emit({
      hits: [
        cal("a", "1".repeat(64), nowSec + 86_400),
        cal("b", "2".repeat(64), nowSec + 172_800),
        cal("c", "3".repeat(64), nowSec + 259_200),
      ],
      eose: true,
    });

    await vi.waitFor(() => expect(eventRsvpsMock).toHaveBeenCalledTimes(1), { timeout: 2000 });
    // …and it asks about every event the page ended up with, not just the first.
    expect(eventRsvpsMock.mock.calls[0][0]).toHaveLength(3);
  });

  // Review catch: Happening merged the events stream by publish order, so a
  // recently POSTED past meetup could lead the page. Happening means now or
  // next: upcoming calendar events soonest-first, then the live streams.
  it("Happening shows upcoming events soonest-first, drops past ones, then live streams", async () => {
    render(<ComposedResults query="liverpool" pov="nosfabrica" onTabChange={vi.fn()} />);
    const nowSec = Math.floor(Date.now() / 1000);
    const cal = (id: string, pk: string, title: string, start: number) =>
      hitOf(
        ev(id, 31923, pk, "", [
          ["d", id],
          ["title", title],
          ["start", String(start)],
          ["location", "The Baltic Fleet, 33A Wapping, Liverpool, UK"],
          ["image", `https://img/${id}.jpg`],
        ]),
        "club",
      );
    eventRsvpsMock.mockResolvedValue(
      new Map([["31923:" + "3".repeat(64) + ":soon", { going: 2, faces: ["7".repeat(64), "8".repeat(64)] }]]),
    );
    sectionCall("events").emit({
      hits: [
        cal("far", "1".repeat(64), "Liverpool Bitcoin Conference", nowSec + 30 * 86_400),
        cal("gone", "2".repeat(64), "Liverpool Meetup (July)", nowSec - 30 * 86_400),
        cal("soon", "3".repeat(64), "Liverpool Nostr Social", nowSec + 2 * 86_400),
      ],
      eose: true,
      timeMs: 100,
    });
    sectionCall("live").emit({
      hits: [
        hitOf(
          ev("stream", 30311, "4".repeat(64), "", [
            ["d", "s"],
            ["title", "Anfield Radio"],
            ["status", "live"],
          ]),
          "radio",
        ),
      ],
      eose: true,
      timeMs: 100,
    });
    const section = await screen.findByTestId("serp-section-happening");
    const rows = [...section.querySelectorAll('[data-testid^="event-row-"], [data-testid^="serp-row-"]')].map((r) =>
      r.getAttribute("data-testid"),
    );
    expect(rows).toEqual(["event-row-soon", "event-row-far", "serp-row-stream"]);
    // Events and streams share the section; by default neither is labelled.
    expect(within(section).queryByTestId("kind-pill")).toBeNull();
    // Luma's row: the time and the town, the host, the cover, who is going.
    const soon = screen.getByTestId("event-row-soon");
    expect(soon).toHaveTextContent(/\d{1,2}:\d{2}|All day/);
    expect(soon).toHaveTextContent("The Baltic Fleet, Liverpool");
    expect(soon).not.toHaveTextContent("33A Wapping");
    expect(soon).toHaveTextContent(/By\s*club/);
    expect(within(soon).getByTestId("cover-event-row-soon").getAttribute("src")).toBe("https://img/soon.jpg");
    expect(await within(soon).findByText(/2 going/)).toBeInTheDocument();
  });

  it("with the technical view on, Happening says which rows are events and which are streams", async () => {
    setTechnicalView(true);
    localStorage.setItem("brainstorm_active_account", "acct-1"); // the suite's beforeEach clears the device
    render(<ComposedResults query="liverpool" pov="nosfabrica" onTabChange={vi.fn()} />);
    const nowSec = Math.floor(Date.now() / 1000);
    const cal = (id: string, pk: string, title: string, start: number) =>
      hitOf(
        ev(id, 31923, pk, "", [
          ["d", id],
          ["title", title],
          ["start", String(start)],
          ["location", "The Baltic Fleet, 33A Wapping, Liverpool, UK"],
          ["image", `https://img/${id}.jpg`],
        ]),
        "club",
      );
    eventRsvpsMock.mockResolvedValue(
      new Map([["31923:" + "3".repeat(64) + ":soon", { going: 2, faces: ["7".repeat(64), "8".repeat(64)] }]]),
    );
    sectionCall("events").emit({
      hits: [
        cal("far", "1".repeat(64), "Liverpool Bitcoin Conference", nowSec + 30 * 86_400),
        cal("gone", "2".repeat(64), "Liverpool Meetup (July)", nowSec - 30 * 86_400),
        cal("soon", "3".repeat(64), "Liverpool Nostr Social", nowSec + 2 * 86_400),
      ],
      eose: true,
      timeMs: 100,
    });
    sectionCall("live").emit({
      hits: [
        hitOf(
          ev("stream", 30311, "4".repeat(64), "", [
            ["d", "s"],
            ["title", "Anfield Radio"],
            ["status", "live"],
          ]),
          "radio",
        ),
      ],
      eose: true,
      timeMs: 100,
    });
    const section = await screen.findByTestId("serp-section-happening");
    const rows = [...section.querySelectorAll('[data-testid^="event-row-"], [data-testid^="serp-row-"]')].map((r) =>
      r.getAttribute("data-testid"),
    );
    expect(rows).toEqual(["event-row-soon", "event-row-far", "serp-row-stream"]);
    expect(within(within(section).getByTestId("event-row-soon")).getByTestId("kind-pill")).toHaveTextContent("Event");
    expect(within(within(section).getByTestId("serp-row-stream")).getByTestId("kind-pill")).toHaveTextContent("Stream");
    setTechnicalView(false);
    // Luma's row: the time and the town, the host, the cover, who is going.
    const soon = screen.getByTestId("event-row-soon");
    expect(soon).toHaveTextContent(/\d{1,2}:\d{2}|All day/);
    expect(soon).toHaveTextContent("The Baltic Fleet, Liverpool");
    expect(soon).not.toHaveTextContent("33A Wapping");
    expect(soon).toHaveTextContent(/By\s*club/);
    expect(within(soon).getByTestId("cover-event-row-soon").getAttribute("src")).toBe("https://img/soon.jpg");
    expect(await within(soon).findByText(/2 going/)).toBeInTheDocument();
  });

  it("collapses the Happening section's recurring events behind a +N chip", async () => {
    render(<ComposedResults query="liverpool" pov="nosfabrica" onTabChange={vi.fn()} />);
    const orange = "6".repeat(64);
    sectionCall("live").emit({
      hits: [
        hitOf(ev("m1", 31923, orange, "", [["title", "Bitcoin Liverpool Meet"]]), "club"),
        hitOf(ev("m2", 31923, orange, "", [["title", "Bitcoin Liverpool Meetup"]]), "club"),
        hitOf(ev("m3", 31923, orange, "", [["title", "Bitcoin Liverpool Meetup"]]), "club"),
      ],
      eose: true,
      timeMs: 200,
    });
    const section = await screen.findByTestId("serp-section-happening");
    expect(section.querySelectorAll("[data-testid^='event-row-']")).toHaveLength(1);

    fireEvent.click(screen.getByTestId("serp-expand-m1"));
    expect(section.querySelectorAll("[data-testid^='event-row-']")).toHaveLength(3);
  });

  // Music discovery through search: a query that matches native tracks gets a
  // Listen row — Google's songs carousel — playable in place. The kind is
  // abused for game state and ad-skip data, so only real tracks make the row.
  it("adds a Listen row of playable tracks when the query matches songs, and asks the Music tab for more", async () => {
    const onTabChange = vi.fn();
    render(<ComposedResults query="jazz" pov="nosfabrica" onTabChange={onTabChange} />);
    const nova = "d".repeat(64);
    const track = (id: string, title: string) =>
      hitOf(
        ev(id, 31337, nova, "", [
          ["d", id],
          ["title", title],
          ["artist", "NOVA"],
          ["media", `https://renaissancemachine.ai/music/${id}.mp3`],
          ["image", `https://renaissancemachine.ai/${id}.jpg`],
        ]),
        "NOVA",
      );
    sectionCall("music").emit({
      hits: [
        track("s1", "Old Carbon"),
        track("s2", "Duende"),
        hitOf(
          ev("junk", 31337, "e".repeat(64), '{"status":"complete","ads":[]}', [
            ["d", "3244b53c"],
            ["t", "antennapod-adskip"],
          ]),
          null,
        ),
      ],
      eose: true,
      timeMs: 120,
    });

    const section = await screen.findByTestId("serp-section-listen");
    expect(section).toHaveTextContent("Old Carbon");
    expect(section).toHaveTextContent("Duende");
    expect(within(section).getAllByTestId("track-play")).toHaveLength(2);
    expect(section).not.toHaveTextContent("antennapod");
    // A stream reads as rows: no song draws its own frame here (the Music
    // tab's grid still does).
    for (const row of within(section).getAllByTestId("embedded-track")) expect(row.className).not.toMatch(/\bborder\b/);

    fireEvent.click(within(section).getByTestId("serp-more-listen"));
    expect(onTabChange).toHaveBeenCalledWith("music");
  });

  it("the Listen row carries Wavlake's songs for the words when Nostr has none, labelled", async () => {
    wavlakeSearchMock.mockResolvedValue([
      {
        id: "wavlake:04cead49",
        title: "Two Ships",
        artist: "Ainsley Costello",
        audio: "https://cdn/two-ships.mp3",
        durationSec: 217,
        url: "https://wavlake.com/track/04cead49",
        source: "wavlake",
        artistNpub: "",
      },
    ]);
    const onTabChange = vi.fn();
    render(<ComposedResults query="Ainsley Costello" pov="nosfabrica" onTabChange={onTabChange} />);
    sectionCall("music").emit({ hits: [], eose: true, timeMs: 80 });

    const section = await screen.findByTestId("serp-section-listen");
    expect(wavlakeSearchMock).toHaveBeenCalledWith("Ainsley Costello");
    const card = within(section).getByTestId("wavlake-song-wavlake:04cead49");
    expect(card).toHaveTextContent("Two Ships");
    expect(card).toHaveTextContent("Wavlake");
    expect(within(card).getByTestId("track-play")).toBeInTheDocument();
    fireEvent.click(within(section).getByTestId("serp-more-listen"));
    expect(onTabChange).toHaveBeenCalledWith("music");
  });

  it("the Listen row carries up to three value-for-value songs that answer the words, after Wavlake's", async () => {
    wavlakeSearchMock.mockResolvedValue([
      {
        id: "wavlake:04cead49",
        title: "Two Ships",
        artist: "Ainsley Costello",
        audio: "https://cdn/two-ships.mp3",
        durationSec: 217,
        url: "https://wavlake.com/track/04cead49",
        source: "wavlake",
        artistNpub: "",
      },
    ]);
    const pi = (n: number, title: string) => ({
      id: `podcastindex:${n}`,
      eventId: String(n),
      title,
      artist: "Ainsley Costello",
      audio: `https://cdn/${n}.mp3`,
      source: "podcastindex",
    });
    podcastIndexMock.mockResolvedValue({
      songs: [
        pi(1, "Cherry on Top"),
        pi(2, "Lover's Curse"),
        pi(3, "Dear Silence"),
        pi(4, "Fourth"),
        { ...pi(5, "Unrelated"), artist: "Someone Else" },
      ],
      musicians: [],
    });
    render(<ComposedResults query="Ainsley Costello" pov="nosfabrica" onTabChange={vi.fn()} />);
    sectionCall("music").emit({ hits: [], eose: true, timeMs: 80 });
    const section = await screen.findByTestId("serp-section-listen");
    await within(section).findByTestId("podcastindex-song-podcastindex:1");
    const order = [
      ...section.querySelectorAll('[data-testid^="wavlake-song-"], [data-testid^="podcastindex-song-"]'),
    ].map((el) => el.getAttribute("data-testid"));
    expect(order).toEqual([
      "wavlake-song-wavlake:04cead49",
      "podcastindex-song-podcastindex:1",
      "podcastindex-song-podcastindex:2",
      "podcastindex-song-podcastindex:3",
    ]);
    expect(within(section).getByTestId("podcastindex-song-podcastindex:1")).toHaveTextContent("Podcast Index");
  });

  it("shows no Listen row when nothing on the relay is a song", async () => {
    render(<ComposedResults query="liverpool" pov="nosfabrica" onTabChange={vi.fn()} />);
    sectionCall("music").emit({
      hits: [hitOf(ev("junk", 31337, "e".repeat(64), "tester", [["d", "x"]]), null)],
      eose: true,
      timeMs: 90,
    });
    sectionCall("notes").emit({
      hits: [hitOf(ev("n1", 1, "b".repeat(64), "Liverpool are top of the league"), "fan")],
      eose: true,
      timeMs: 100,
    });
    await screen.findByTestId("serp-section-latest");
    expect(screen.queryByTestId("serp-section-listen")).toBeNull();
  });

  // Benjamin, over "Rabbit Hole Recap": the Media section showed one stranger's
  // clip while the show's own episodes went unshown. When the query is a
  // person, their own media leads the section — latest first.
  it("the Media section leads with the person's own media, newest first, even when the media stream finds nothing", async () => {
    const NOW = Math.floor(Date.now() / 1000);
    const RHR = "b".repeat(64);
    const who = { pubkey: RHR, npub: "npub1rhr", name: "RABBIT HOLE RECAP", wotRank: 0.9, wotFollowers: 7400 };
    const episode = (id: string, n: number, age: number) => ({
      event: ev(
        id,
        1,
        RHR,
        `RHR ${n}: EPISODE WITH nostr:nprofile1qqsabc AND nostr:nprofile1qqsdef https://blossom.primal.net/${id}.mp4`,
        [
          [
            "imeta",
            `url https://blossom.primal.net/${id}.mp4`,
            "m video/mp4",
            `image https://blossom.primal.net/${id}.jpg`,
          ],
        ],
        NOW - age,
      ),
      author: who,
      rank: null,
    });
    render(
      <ComposedResults
        query="Rabbit Hole Recap"
        pov="nosfabrica"
        onTabChange={vi.fn()}
        personMedia={[
          episode("ep414", 414, 50 * 86_400),
          episode("ep420", 420, 7 * 86_400),
          episode("ep421", 421, 86_400),
          // the show reposted 419 — one tile, the newer
          episode("ep419b", 419, 13 * 86_400),
          episode("ep419", 419, 14 * 86_400),
          episode("ep418", 418, 21 * 86_400),
          episode("ep417", 417, 28 * 86_400),
          episode("ep416", 416, 35 * 86_400),
          episode("ep415", 415, 42 * 86_400),
        ]}
      />,
    );
    sectionCall("media").emit({ hits: [], eose: true, timeMs: 90 });

    const grid = await screen.findByTestId("serp-media-grid");
    const ids = [...grid.querySelectorAll(":scope > [data-testid^='media-tile-']")].map((n) =>
      n.getAttribute("data-testid"),
    );
    // Newest first, one per episode, six at most — the Media tab has the rest.
    expect(ids).toEqual([
      "media-tile-ep421",
      "media-tile-ep420",
      "media-tile-ep419b",
      "media-tile-ep418",
      "media-tile-ep417",
      "media-tile-ep416",
    ]);
    expect(within(grid).getAllByTestId("media-tile-play")).toHaveLength(6);
    // Captions are the words, not the raw nostr: references.
    expect(grid).toHaveTextContent("RHR 421: EPISODE");
    expect(grid).not.toHaveTextContent(/EPISODE WITH/);
    expect(grid).not.toHaveTextContent(/nprofile1/);
  });

  // The Shop on Everything: when the words match things for sale, a row of
  // priced, photographed cards — at most four, two per seller — and More → Shop.
  it("adds a Shop row of sellable listings when the words match products, two per seller at most", async () => {
    const onTabChange = vi.fn();
    render(<ComposedResults query="maglia" pov="nosfabrica" onTabChange={onTabChange} />);
    const barattolo = "9".repeat(64);
    const other = "8".repeat(64);
    const listing = (id: string, seller: string, title: string, extra: string[][] = []) =>
      hitOf(
        ev(id, 30402, seller, title, [
          ["d", id],
          ["title", title],
          ["price", "14100", "sats"],
          ["image", `https://img/${id}.jpg`],
          ...extra,
        ]),
        seller === barattolo ? "Barattolo" : "Altro",
      );
    sectionCall("shop").emit({
      hits: [
        listing("m1", barattolo, "Maglia in kashmir"),
        listing("m2", barattolo, "Maglia mezza stagione"),
        listing("m3", barattolo, "Maglia a righe"),
        listing("m4", other, "Maglia vintage"),
        listing("sold", other, "Maglia venduta", [["status", "sold"]]),
      ],
      eose: true,
      timeMs: 120,
    });

    const section = await screen.findByTestId("serp-section-shop");
    const ids = [...section.querySelectorAll("[data-testid^='listing-card-']")].map((n) =>
      n.getAttribute("data-testid"),
    );
    expect(ids).toEqual(["listing-card-m1", "listing-card-m2", "listing-card-m4"]);
    expect(section).toHaveTextContent("14,100 sats");
    fireEvent.click(within(section).getByTestId("serp-more-shop"));
    expect(onTabChange).toHaveBeenCalledWith("shop");
  });

  // Issue #158: a product's sizes are one card here too, and do not use up
  // the row's two-per-seller allowance.
  it("the Shop row shows a product and its sizes as one card", async () => {
    render(<ComposedResults query="hoodie" pov="nosfabrica" onTabChange={vi.fn()} />);
    const seller = "7".repeat(64);
    const P = `30402:${seller}:hoodie`;
    const listing = (id: string, title: string, extra: string[][] = []) =>
      hitOf(
        ev(id, 30402, seller, "", [
          ["d", id],
          ["title", title],
          ["price", "46.2", "USD"],
          ["image", "https://img/h.jpg"],
          ...extra,
        ]),
        "Satoshoes",
      );
    const size = (s: string) =>
      listing(`hoodie-${s}`, `Hoodie - ${s}`, [
        ["type", "variation", "physical"],
        ["a", P],
        ["spec", "Size", s],
      ]);
    sectionCall("shop").emit({
      hits: [
        size("L"),
        size("M"),
        size("S"),
        listing("hoodie", "Hoodie", [["type", "variable", "physical"]]),
        listing("mug", "Mug"),
      ],
      eose: true,
      timeMs: 120,
    });

    const section = await screen.findByTestId("serp-section-shop");
    const ids = [...section.querySelectorAll("[data-testid^='listing-card-']")].map((n) =>
      n.getAttribute("data-testid"),
    );
    expect(ids).toEqual(["listing-card-hoodie", "listing-card-mug"]);
    expect(within(section).getByTestId("listing-options-hoodie")).toHaveTextContent("3 options");
  });

  it("shows no Shop row when nothing for sale matches", async () => {
    render(<ComposedResults query="liverpool" pov="nosfabrica" onTabChange={vi.fn()} />);
    sectionCall("shop").emit({
      hits: [
        hitOf(
          ev("sold", 30402, "8".repeat(64), "x", [
            ["title", "x"],
            ["price", "1", "USD"],
            ["status", "sold"],
          ]),
          "Altro",
        ),
      ],
      eose: true,
      timeMs: 90,
    });
    sectionCall("notes").emit({
      hits: [hitOf(ev("n1", 1, "b".repeat(64), "Liverpool are top of the league"), "fan")],
      eose: true,
      timeMs: 100,
    });
    await screen.findByTestId("serp-section-latest");
    expect(screen.queryByTestId("serp-section-shop")).toBeNull();
  });

  it("bolds the query terms inside snippets", async () => {
    render(<ComposedResults query="liverpool" pov="nosfabrica" onTabChange={vi.fn()} />);
    sectionCall("notes").emit({
      hits: [hitOf(ev("n1", 1, "b".repeat(64), "Liverpool are top of the league"), "fan")],
      eose: true,
      timeMs: 100,
    });
    const marks = (await screen.findByTestId("serp-section-latest")).querySelectorAll("mark");
    expect([...marks].map((m) => m.textContent)).toContain("Liverpool");
  });

  it("pins previously-visited people first, with a quiet Visited hint", async () => {
    const visited = "f".repeat(64);
    const fresh = "a".repeat(64);
    const { pushRecentProfile } = await import("@/lib/recentSearches");
    pushRecentProfile({ pubkey: visited, npub: "npub1seen", label: "seen before" });

    render(<ComposedResults query="liverpool" pov="nosfabrica" onTabChange={vi.fn()} />);
    sectionCall("people").emit({
      hits: [
        hitOf(ev("p1", 0, fresh, JSON.stringify({ name: "newface" })), "newface"),
        hitOf(ev("p2", 0, visited, JSON.stringify({ name: "seen before" })), "seen before"),
      ],
      eose: true,
      timeMs: 100,
    });
    const strip = await screen.findByTestId("serp-section-people");
    const names = [...strip.querySelectorAll("[data-testid^='serp-person-']")].map((el) =>
      el.getAttribute("data-testid"),
    );
    expect(names[0]).toBe(`serp-person-${visited.slice(0, 8)}`);
    expect(screen.getByTestId(`visited-${visited.slice(0, 8)}`)).toBeInTheDocument();
    // Nearly everyone here is verified by construction, so the strip says
    // nothing about it: no ring, no check. Only an exception is marked.
    const chip = screen.getByTestId(`serp-person-${fresh.slice(0, 8)}`);
    expect(chip).not.toHaveTextContent(/Verified|Trusted/);
    expect(within(chip).queryByTestId(`person-verified-${fresh.slice(0, 8)}`)).toBeNull();
    expect(within(chip).queryByTestId(`person-outside-${fresh.slice(0, 8)}`)).toBeNull();
    expect(chip.querySelector('[class*="shadow-[0_0_0"]')).toBeNull();
  });

  it("the People strip marks a person outside the network, and only them", async () => {
    render(<ComposedResults query="jack" pov="nosfabrica" onTabChange={vi.fn()} />);
    const inside = "1".repeat(64);
    const outside = "2".repeat(64);
    sectionCall("people").emit({
      hits: [
        {
          event: ev("k1", 0, inside, JSON.stringify({ name: "jack" })),
          author: { pubkey: inside, npub: "npub1jack", name: "jack", wotRank: 0.85, wotFollowers: 10 },
          rank: null,
        },
        {
          event: ev("k2", 0, outside, JSON.stringify({ name: "jack imposter" })),
          author: { pubkey: outside, npub: "npub1imp", name: "jack imposter", wotRank: 0.01, wotFollowers: 0 },
          rank: null,
        },
      ],
      eose: true,
      timeMs: 100,
    });
    await screen.findByTestId(`serp-person-${inside.slice(0, 8)}`);
    expect(screen.queryByTestId(`person-outside-${inside.slice(0, 8)}`)).toBeNull();
    expect(screen.getByTestId(`person-outside-${outside.slice(0, 8)}`)).toHaveAttribute(
      "aria-label",
      "Outside your network",
    );
  });

  it("the Articles section asks for the best match while the other content sections ask for the newest", async () => {
    render(<ComposedResults query="list of comedians" pov="nosfabrica" onTabChange={vi.fn()} />);
    expect(sectionCall("articles").query).toBe("list of comedians");
    expect(sectionCall("notes").query).toBe("list of comedians sort:recent filter:rank:gte:10");
  });
});

describe("ComposedResults — network reach", () => {
  const ME = "e".repeat(64);

  it("a plain signed-in search doesn't load the viewer's network", () => {
    render(<ComposedResults query="liverpool" pov="nosfabrica" userPubkey={ME} onTabChange={vi.fn()} />);
    expect(reachMock).not.toHaveBeenCalledWith(ME);
  });

  it("a search filtered by reach loads it", () => {
    render(<ComposedResults query="liverpool reach:follows" pov="nosfabrica" userPubkey={ME} onTabChange={vi.fn()} />);
    expect(reachMock).toHaveBeenCalledWith(ME);
  });
});

describe("ComposedResults — a query that matches a tag", () => {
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
  const AVI = "a".repeat(64),
    BILL = "b".repeat(64),
    FRESH = "c".repeat(64);
  const carrier = (pubkey: string, name: string) => ({
    pubkey,
    npub: "npub1" + name,
    name,
    applications: 1,
    addedAt: 0,
  });

  beforeEach(() => {
    tagMatchesMock.mockReset();
    tagMatchesMock.mockReturnValue([]);
    carriersMock.mockReset();
    carriersMock.mockReturnValue({ byPubkey: new Map(), people: [], settled: true });
  });

  it("asks the search relay for the tags and their people", async () => {
    searchTagsAsked.mockClear();
    render(<ComposedResults query="aos" pov="nosfabrica" onTabChange={vi.fn()} />);
    await act(async () => {});
    expect(searchTagsAsked).toHaveBeenCalledWith("aos", expect.objectContaining({ pov: "nosfabrica", members: true }));
  });

  it("a face card wears a tag only when it is the one searched", async () => {
    render(<ComposedResults query="human verifier" pov="nosfabrica" onTabChange={vi.fn()} />);
    sectionCall("people").emit({
      hits: [hitOf(ev("p1", 0, FRESH, JSON.stringify({ name: "Human Verifier" })), "Human Verifier")],
      eose: true,
      timeMs: 100,
    });
    await screen.findByTestId(`serp-person-${FRESH.slice(0, 8)}`);
    expect(screen.queryByTestId(`strip-person-tag-${FRESH.slice(0, 8)}`)).toBeNull();
  });

  // The kinds with a look of their own (Books, Places…) come from the app's root. The Top page offers
  // each a place above People and one below; a kind takes the one above when the words ask for it
  // (they name it, or for Places, a kind of place or a town) and the one below otherwise.
  type Slot = { query: string; slot: "lead" | "follow" | "late"; named: boolean };
  const fake = (key: string, leadsOnItsOwn: (q: string) => boolean) =>
    function FakePreview({ query, slot, named }: Slot) {
      const lead = named || leadsOnItsOwn(query);
      // One slot at most (hooks/useListKinds PreviewSlot): above People, or right after them.
      if (slot !== (lead ? "lead" : "follow")) return null;
      return <div data-testid={`kind-${key}`}>{query}</div>;
    };
  const kinds = [
    {
      key: "places",
      label: "Places",
      community: "39998:p:places",
      Preview: fake("places", (q) => q.includes("austin")),
    },
    { key: "books", label: "Books", community: "39998:b:books", Preview: fake("books", () => false) },
  ];
  const peopleFor = async (query: string) => {
    render(
      <ListKindsContext.Provider value={kinds as never}>
        <ComposedResults query={query} pov="nosfabrica" onTabChange={vi.fn()} />
      </ListKindsContext.Provider>,
    );
    sectionCall("people").emit({
      hits: [hitOf(ev("p1", 0, FRESH, JSON.stringify({ name: "Vinney" })), "Vinney")],
      eose: true,
      timeMs: 100,
    });
    return screen.findByTestId("serp-section-people");
  };
  const before = (a: Element, b: Element) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

  // Words a kind's things only share ("west" in book titles) put it low: after Latest, just above
  // Media, out of the way of what the search is most likely for.
  it("draws a kind's low preview after Latest and just above Media", async () => {
    const late = [
      {
        key: "books",
        label: "Books",
        community: "39998:b:books",
        Preview: ({ query, slot }: { query: string; slot: string }) =>
          slot === "late" ? <div data-testid="kind-books-late">{query}</div> : null,
      },
    ];
    render(
      <ListKindsContext.Provider value={late as never}>
        <ComposedResults query="west" pov="nosfabrica" onTabChange={vi.fn()} />
      </ListKindsContext.Provider>,
    );
    sectionCall("notes").emit({
      hits: [hitOf(ev("h1", 1, "2".repeat(64), "West of here"), "alice")],
      eose: true,
      timeMs: 100,
    });
    sectionCall("media").emit({
      hits: [
        hitOf(
          ev("1".repeat(64), 20, "1".repeat(64), "West view", [
            ["imeta", "url https://cdn.example/west.jpg", "m image/jpeg"],
          ]),
          "Views",
        ),
      ],
      eose: true,
      timeMs: 100,
    });
    const latest = await screen.findByTestId("serp-section-latest");
    const media = await screen.findByTestId("serp-section-media");
    const books = screen.getByTestId("kind-books-late");
    expect(before(latest, books)).toBe(true);
    expect(before(books, media)).toBe(true);
  });

  it("draws a kind's preview the words don't name above People still — a title they cover outranks a face", async () => {
    const people = await peopleFor("dune");
    expect(screen.getByTestId("kind-books")).toHaveTextContent("dune");
    expect(before(screen.getByTestId("kind-books"), people)).toBe(true);
  });

  it("draws it above People when the words name the kind", async () => {
    const people = await peopleFor("books dune");
    expect(before(screen.getByTestId("kind-books"), people)).toBe(true);
  });

  it("lets a kind lead on its own reading of the words — Places for a town, above a kind that only covers a title", async () => {
    const people = await peopleFor("austin");
    expect(before(screen.getByTestId("kind-places"), screen.getByTestId("kind-books"))).toBe(true);
    expect(before(screen.getByTestId("kind-books"), people)).toBe(true);
  });

  it("a preview's See all opens its kind's page", () => {
    const onOpenKind = vi.fn();
    const seeAll = [
      {
        ...kinds[1],
        Preview: ({ slot, onSeeAll }: Slot & { onSeeAll?: () => void }) =>
          slot === "follow" ? (
            <button type="button" onClick={onSeeAll}>
              See all
            </button>
          ) : null,
      },
    ];
    render(
      <ListKindsContext.Provider value={seeAll as never}>
        <ComposedResults query="dune" pov="nosfabrica" onTabChange={vi.fn()} onOpenKind={onOpenKind} />
      </ListKindsContext.Provider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "See all" }));
    expect(onOpenKind).toHaveBeenCalledWith("books");
  });

  it("a named list's items sit above People, asked with the reader's words", async () => {
    render(<ComposedResults query="github vcavallo" pov="nosfabrica" onTabChange={vi.fn()} />);
    sectionCall("people").emit({
      hits: [hitOf(ev("p1", 0, FRESH, JSON.stringify({ name: "Vinney" })), "Vinney")],
      eose: true,
      timeMs: 100,
    });
    const people = await screen.findByTestId("serp-section-people");
    const slot = screen.getByTestId("list-item-results-slot");
    expect(slot).toHaveTextContent("github vcavallo");
    expect(slot.compareDocumentPosition(people) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("the People strip leads with the tag's people, best first, each wearing the tag; the relay's match follows bare", async () => {
    tagMatchesMock.mockReturnValue([human]);
    const people = [carrier(BILL, "Bill"), carrier(AVI, "Avi")];
    carriersMock.mockReturnValue({ byPubkey: new Map(people.map((p) => [p.pubkey, [human]])), people, settled: true });
    scoreOfMock.mockImplementation((pk) => (pk === AVI ? 0.9 : pk === BILL ? 0.5 : 0.7));
    render(<ComposedResults query="verified human" pov="nosfabrica" onTabChange={vi.fn()} />);
    sectionCall("people").emit({
      hits: [hitOf(ev("p1", 0, FRESH, JSON.stringify({ name: "Human Verifier" })), "Human Verifier")],
      eose: true,
      timeMs: 100,
    });
    const strip = await screen.findByTestId("people-strip");
    const ids = [...strip.querySelectorAll("[data-testid^='serp-person-']")].map((el) =>
      el.getAttribute("data-testid"),
    );
    expect(ids).toEqual([
      `serp-person-${AVI.slice(0, 8)}`,
      `serp-person-${BILL.slice(0, 8)}`,
      `serp-person-${FRESH.slice(0, 8)}`,
    ]);
    expect(
      within(screen.getByTestId(`serp-person-${AVI.slice(0, 8)}`)).getByTestId(`strip-person-tag-${AVI.slice(0, 8)}`),
    ).toHaveTextContent("Verified Human");
    expect(
      within(screen.getByTestId(`serp-person-${FRESH.slice(0, 8)}`)).queryByTestId(
        `strip-person-tag-${FRESH.slice(0, 8)}`,
      ),
    ).toBeNull();
  });
});
