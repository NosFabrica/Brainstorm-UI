// @vitest-environment jsdom
/**
 * The header box is the home page's box: it asks for suggestions once typing pauses, cancels
 * what it no longer needs, draws filters as pills, offers recents and Browse under an empty
 * box, and sends a search to the home results.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useEffect } from "react";
import { cleanup, act, fireEvent, render, screen, within } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";

// People the typeahead offers — `suggestProfileHits` wraps each in the kind-0 it arrived as.
const suggestMock = vi.fn<(...args: unknown[]) => Promise<unknown[]>>();
const listingsMock = vi.fn<(...args: unknown[]) => Promise<unknown[]>>(async () => []);
vi.mock("@/services/search", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/services/search")>()),
  suggestionsHeld: (query: string) => query === heldWords,
  suggestListings: (...args: unknown[]) => listingsMock(...args),
  suggestProfiles: (...args: unknown[]) => suggestMock(...args),
  suggestProfileHits: async (...args: unknown[]) =>
    ((await suggestMock(...args)) as { pubkey: string }[]).map((author) => ({
      event: {
        id: `k0-${author.pubkey}`,
        kind: 0,
        pubkey: author.pubkey,
        tags: [],
        content: "{}",
        created_at: 1,
        sig: "s",
      },
      author,
      rank: null,
    })),
}));
vi.mock("@/services/nostr", async () => ({
  ...(await import("@/test/fakeNostr")).nostrReadDefaults,
  fetchProfile: async () => null,
  refreshProfileEvent: async () => null,
  fetchProfileMap: async () => new Map(),
}));
vi.mock("@/services/searchFaces", () => ({ fetchPillProfiles: async () => new Map() }));
vi.mock("@/services/api", () => ({ apiClient: new Proxy({}, { get: () => async () => null }) }));
const contentMock = vi.fn((_pks: string[]) => new Map<string, unknown>());
vi.mock("@/hooks/usePersonContent", () => ({ usePersonContent: (pks: string[]) => contentMock(pks) }));
const scoreMock = vi.fn((_pk: string): number | null => null);
vi.mock("@/hooks/useAuthorScores", () => ({ useAuthorScores: () => (pk: string) => scoreMock(pk) }));
vi.mock("@/hooks/useActiveAccountDisplay", () => ({ useActiveAccountDisplay: () => null }));
vi.mock("@/hooks/useActivePerspective", () => ({ useActivePerspective: () => ["nosfabrica", () => {}] }));
vi.mock("@/hooks/useHasMywot", () => ({ useHasMywot: () => ({ hasMywot: false }) }));
vi.mock("@/hooks/useIsSearchObserver", () => ({ useIsSearchObserver: () => ({ isSearchObserver: false }) }));
const tagMatchesMock = vi.fn((_q: string): unknown[] => []);
// The search relay's answer. The real hook caps its own answer; the mock honours the cap it is asked for.
const carriersMock = vi.fn((_tags: unknown[]) => ({
  byPubkey: new Map<string, unknown[]>(),
  people: [] as unknown[],
  settled: true,
}));
const searchTagsAsked = vi.fn((_q: string, _opts: unknown) => {});
vi.mock("@/hooks/useSearchTags", () => ({
  useSearchTags: (q: string, opts: { max?: number }) => {
    searchTagsAsked(q, opts);
    const tags = q ? tagMatchesMock(q).slice(0, opts.max ?? 3) : [];
    return { tags, carriers: carriersMock(tags), settled: true };
  },
}));

import { ListKindsContext } from "@/hooks/useListKinds";
import { HeaderSearchBox } from "./HeaderSearchBox";
import { nip19 } from "nostr-tools";
import { scopedSearchHref } from "@/lib/searchSyntax";
import { clearRecentSearches, pushRecentProfile, pushRecentQuery } from "@/lib/recentSearches";
import { __resetNip05Cache } from "@/lib/nip05";

let heldWords = "";
const input = () => screen.getByTestId("input-home-search") as HTMLElement & { value: string };
const signalOf = (call: number) => (suggestMock.mock.calls[call][2] as { signal?: AbortSignal } | undefined)?.signal;
const dropdown = () => screen.queryByTestId("container-home-suggestions");

/** A keystroke, as the contenteditable field hears one. */
function type(value: string) {
  input().value = value;
  fireEvent.input(input());
}
function typeSlowly(word: string) {
  for (let i = 1; i <= word.length; i++) {
    type(word.slice(0, i));
    act(() => {
      vi.advanceTimersByTime(100);
    });
  }
}
const enter = () =>
  fireEvent(input(), new InputEvent("beforeinput", { inputType: "insertLineBreak", bubbles: true, cancelable: true }));

beforeEach(() => {
  suggestMock.mockReset();
  suggestMock.mockImplementation(() => new Promise(() => {}));
  listingsMock.mockReset();
  listingsMock.mockResolvedValue([]);
  contentMock.mockReset();
  scoreMock.mockReset();
  scoreMock.mockReturnValue(null);
  tagMatchesMock.mockReset();
  tagMatchesMock.mockReturnValue([]);
  carriersMock.mockReset();
  carriersMock.mockReturnValue({ byPubkey: new Map(), people: [], settled: true });
  contentMock.mockImplementation(() => new Map());
  clearRecentSearches();
  window.history.replaceState({}, "", "/p/somebody");
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("typing in the header search", () => {
  it("shows words already answered at once, without the pause", () => {
    heldWords = "vito";
    try {
      render(<HeaderSearchBox />);
      type("vito");
      expect(suggestMock).toHaveBeenCalledTimes(1);
      type("vit");
      expect(suggestMock).toHaveBeenCalledTimes(1);
    } finally {
      heldWords = "";
    }
  });

  it("asks for suggestions once, for the whole word, when typing pauses", () => {
    render(<HeaderSearchBox />);
    typeSlowly("vitor");
    act(() => {
      vi.advanceTimersByTime(400);
    });
    expect(suggestMock).toHaveBeenCalledTimes(1);
    expect(suggestMock.mock.calls[0][0]).toBe("vitor");
  });

  it("asks nobody while a filter prefix is typed — `doi:` is not a name", () => {
    render(<HeaderSearchBox />);
    typeSlowly("doi:10.1000");
    typeSlowly("sort:rec");
    act(() => {
      vi.advanceTimersByTime(400);
    });
    expect(suggestMock).not.toHaveBeenCalled();
    expect(dropdown()).toBeNull();
  });

  it("completes a `from:` name with people, and picking one writes the key", async () => {
    const JOE = "e".repeat(64);
    suggestMock.mockResolvedValue([{ pubkey: JOE, npub: nip19.npubEncode(JOE), name: "Joe" }]);
    render(<HeaderSearchBox />);
    type("from:jo");
    act(() => {
      vi.advanceTimersByTime(400);
    });
    await act(async () => {});
    expect(suggestMock.mock.calls.at(-1)?.[0]).toBe("jo");
    fireEvent.click(screen.getByTestId("home-suggestion-0"));
    expect(input().value).toContain(`from:${nip19.npubEncode(JOE)}`);
    expect(window.location.pathname).toBe("/p/somebody");
  });

  it("cancels a request that's under way when the next key lands", () => {
    render(<HeaderSearchBox />);
    type("vito");
    act(() => {
      vi.advanceTimersByTime(400);
    });
    expect(signalOf(0)?.aborted).toBe(false);
    type("vitor");
    expect(signalOf(0)?.aborted).toBe(true);
  });

  it("cancels it when the box goes away", () => {
    const { unmount } = render(<HeaderSearchBox />);
    type("vitor");
    act(() => {
      vi.advanceTimersByTime(400);
    });
    unmount();
    expect(signalOf(0)?.aborted).toBe(true);
  });

  it("sends nothing when the box is closed during the pause, and it stays closed", () => {
    render(<HeaderSearchBox />);
    type("vitor");
    fireEvent.keyDown(input(), { key: "Escape" });
    act(() => {
      vi.advanceTimersByTime(400);
    });
    expect(suggestMock).not.toHaveBeenCalled();
    expect(dropdown()).toBeNull();
  });

  it("cancels a request when the box closes, and it stays closed", async () => {
    render(<HeaderSearchBox />);
    type("vitor");
    act(() => {
      vi.advanceTimersByTime(400);
    });
    fireEvent.keyDown(input(), { key: "Escape" });
    await act(async () => {});
    expect(signalOf(0)?.aborted).toBe(true);
    expect(dropdown()).toBeNull();
  });

  const listing = (id: string, title: string, price = "21") => ({
    event: {
      id: id.repeat(64).slice(0, 64),
      kind: 30402,
      pubkey: "e".repeat(64),
      tags: [
        ["d", id],
        ["title", title],
        ["price", price, "USD"],
      ],
      content: "",
      created_at: 1,
      sig: "s",
    },
    author: null,
    rank: null,
  });
  async function shopFor(words: string) {
    render(<HeaderSearchBox />);
    type(words);
    act(() => {
      vi.advanceTimersByTime(400);
    });
    await act(async () => {});
  }

  // Google never lists single products in its suggestions — shopping is a
  // place you land on with everything for the word. So the box offers the
  // Shop page first (Benjamin, 2026-10-01: "a wider search and not a specific").
  it("offers the Shop page for the words, saying how many listings there are", async () => {
    suggestMock.mockResolvedValue([]);
    listingsMock.mockResolvedValue([listing("a", "Raw honey"), listing("b", "Honey soap"), listing("c", "Honeycomb")]);
    await shopFor("shop honey");

    // Asked for the thing, not the word that said "shop".
    expect(listingsMock.mock.calls[0]?.[0]).toBe("honey");
    const row = screen.getByTestId("home-shop-row");
    expect(row).toHaveTextContent("honey");
    // "3+": the box counts the listings NAMED by the words; the Shop page also
    // finds the ones that only mention them, so the number is a floor.
    expect(row).toHaveTextContent("Shop · 3+ listings");
    fireEvent.click(row);
    expect(window.location.pathname).toBe("/");
    expect(window.location.search).toBe("?q=honey&t=shop");
  });

  // Someone who typed "shop" asked for the shop: it leads, like a tag row
  // does, and is not left under six people (Benjamin, 2026-10-01).
  it("puts the Shop row at the top, above the people", async () => {
    suggestMock.mockResolvedValue([
      { pubkey: "a".repeat(64), npub: "npub1a", name: "Honey Badger" },
      { pubkey: "b".repeat(64), npub: "npub1b", name: "honeybadger" },
    ]);
    listingsMock.mockResolvedValue([listing("a", "Raw honey")]);
    await shopFor("honey shop");
    const rows = within(dropdown()!).getAllByRole("option");
    expect(rows.slice(0, 3).map((r) => r.getAttribute("data-testid"))).toEqual([
      "home-shop-row",
      "home-suggestion-0",
      "home-suggestion-1",
    ]);
  });

  // Benjamin, 2026-10-01: only the shop, not the listings. A product whose
  // title is exactly the words still gets no row of its own — it is on the page.
  it("shows the Shop row alone, never a single product, and nothing when nothing is for sale", async () => {
    suggestMock.mockResolvedValue([]);
    listingsMock.mockResolvedValue([listing("a", "Raw honey"), listing("b", "Honey", "10000")]);
    await shopFor("buy honey");
    const rows = within(screen.getByTestId("home-product-suggestions")).getAllByRole("option");
    expect(rows.map((r) => r.getAttribute("data-testid"))).toEqual(["home-shop-row"]);
    expect(screen.getByTestId("home-product-suggestions").textContent).not.toMatch(/10,000|Listing/);
    cleanup();

    listingsMock.mockResolvedValue([]);
    await shopFor("unicorn shop");
    expect(screen.queryByTestId("home-shop-row")).toBeNull();
    expect(screen.queryByTestId("home-product-suggestions")).toBeNull();
  });

  // The team, 2026-10-01: "developer" ended in two shop listings nobody asked
  // for. Products show when the words say shop, store, buy, price or for sale.
  it("lists no products for words that did not ask to shop", async () => {
    suggestMock.mockResolvedValue([]);
    render(<HeaderSearchBox />);
    type("satoshi");
    act(() => {
      vi.advanceTimersByTime(400);
    });
    await act(async () => {});
    expect(listingsMock).not.toHaveBeenCalled();
    expect(screen.queryByTestId("home-product-suggestions")).toBeNull();
  });

  it("goes to the results right away on Enter", () => {
    render(<HeaderSearchBox />);
    type("vitor");
    enter();
    expect(window.location.pathname).toBe("/");
    expect(window.location.search).toBe("?q=vitor");
  });

  it("a lone #topic goes straight to the topic page, not through the results page", () => {
    render(<HeaderSearchBox />);
    type("#bitcoin");
    enter();
    expect(window.location.pathname).toBe("/t/bitcoin");
  });

  it("a pasted npub or hex key goes straight to the profile", () => {
    const KEY = "a".repeat(64);
    const npub = nip19.npubEncode(KEY);
    render(<HeaderSearchBox />);
    type(npub);
    enter();
    expect(window.location.pathname).toBe(`/p/${npub}`);
    type(KEY);
    enter();
    expect(window.location.pathname).toBe(`/p/${npub}`);
  });

  it("draws a filter as a pill, and Enter searches the text as typed", () => {
    render(<HeaderSearchBox />);
    type("gm since:2026-01-02 ");
    const pill = input().querySelector("[data-token]") as HTMLElement | null;
    expect(pill?.dataset.token).toBe("since:2026-01-02");
    enter();
    expect(new URLSearchParams(window.location.search).get("q")).toBe("gm since:2026-01-02");
  });
});

describe("the empty box", () => {
  const focusBox = () => {
    fireEvent.pointerDown(input());
    fireEvent.focus(input());
  };

  it("offers recent searches, and one re-runs on the results page", () => {
    pushRecentQuery("bitcoin meetups");
    render(<HeaderSearchBox />);
    focusBox();
    const row = screen.getByTestId("home-recent-0");
    expect(row).toHaveTextContent("bitcoin meetups");
    fireEvent.click(within(row).getByTestId("home-recent-run-0"));
    expect(new URLSearchParams(window.location.search).get("q")).toBe("bitcoin meetups");
  });

  it("asks what a recent person publishes only once the panel is up", () => {
    const STACI = "5".repeat(64);
    pushRecentProfile({ pubkey: STACI, npub: nip19.npubEncode(STACI), label: "Staci" });
    render(<HeaderSearchBox />);
    expect(contentMock.mock.calls.flatMap(([pks]) => pks)).not.toContain(STACI);
    focusBox();
    expect(contentMock).toHaveBeenLastCalledWith([STACI]);
  });

  it("a recent row answers the keyboard: the field keeps focus on mousedown, the action rides the click", () => {
    pushRecentQuery("bitcoin meetups");
    render(<HeaderSearchBox />);
    focusBox();
    const run = screen.getByTestId("home-recent-run-0");
    // mousedown alone does nothing but keep the field's focus…
    expect(fireEvent.mouseDown(run)).toBe(false);
    expect(window.location.pathname).toBe("/p/somebody");
    // …and Enter or Space on the focused button is a click.
    fireEvent.click(run);
    expect(new URLSearchParams(window.location.search).get("q")).toBe("bitcoin meetups");
  });

  it("offers the Browse row, and a chip opens that vertical", () => {
    render(<HeaderSearchBox />);
    focusBox();
    fireEvent.click(screen.getByTestId("browse-shop"));
    expect(window.location.pathname).toBe("/");
    expect(window.location.search).toBe("?t=shop");
  });
});

describe("what a suggested person publishes", () => {
  const STACI = "5".repeat(64);
  const STACI_NPUB = nip19.npubEncode(STACI);
  const shop = { key: "shop", label: "Shop", tab: "shop", liveNow: false };
  beforeEach(() => {
    contentMock.mockImplementation(
      (pks: string[]) => new Map(pks.map((pk) => [pk, pk === STACI ? { chips: [shop] } : undefined])),
    );
    suggestMock.mockResolvedValue([{ pubkey: STACI, npub: STACI_NPUB, name: "Staci" }]);
  });

  it("a suggested person wears chips linking to their scoped search, on a row that is not a button", async () => {
    render(<HeaderSearchBox />);
    type("staci");
    act(() => {
      vi.advanceTimersByTime(400);
    });
    await act(async () => {});
    const row = screen.getByTestId("home-suggestion-0");
    expect(row.tagName).toBe("DIV");
    expect(row).toHaveAttribute("role", "option");
    const chip = screen.getByTestId("person-content-chip-shop");
    expect(chip.getAttribute("href")).toBe(scopedSearchHref(STACI, "shop"));
    expect(chip).toHaveAttribute("aria-label", "Staci's shop");
    expect(chip.closest("button")).toBeNull();
  });

  it("picking the person opens their profile", async () => {
    render(<HeaderSearchBox />);
    type("staci");
    act(() => {
      vi.advanceTimersByTime(400);
    });
    await act(async () => {});
    fireEvent.click(screen.getByTestId("home-suggestion-0"));
    expect(window.location.pathname).toBe(`/p/${STACI_NPUB}`);
  });

  it('"staci shop" looks Staci up and offers her shop first', async () => {
    render(<HeaderSearchBox />);
    type("staci shop");
    act(() => {
      vi.advanceTimersByTime(400);
    });
    await act(async () => {});
    expect(suggestMock.mock.calls.at(-1)?.[0]).toBe("staci");
    const row = screen.getByTestId("home-intent-row");
    expect(row).toHaveTextContent("Staci's shop");
    fireEvent.click(row);
    expect(dropdown()).toBeNull();
    expect(window.location.search).toMatch(/&t=shop$/);
  });

  it("a chip tap closes the list and lands on the scoped tab", async () => {
    render(<HeaderSearchBox />);
    type("staci");
    act(() => {
      vi.advanceTimersByTime(400);
    });
    await act(async () => {});
    fireEvent.click(screen.getByTestId("person-content-chip-shop"));
    expect(dropdown()).toBeNull();
    expect(window.location.search).toMatch(/&t=shop$/);
  });
});

// The team, 2026-10-01, with Google's autocomplete as the reference: we cannot
// know whether "developer" means the tag or a person, so the popup offers each
// reading once, as its own kind of row, and the reader picks. The tag's people
// are behind the tag row — a people row is someone whose name matched.
describe("a query that matches a tag", () => {
  const TAG_AUTHOR = "9".repeat(64);
  const tagOf = (slug: string, name: string, people = 5) => ({
    key: `39999:${TAG_AUTHOR}:${slug}`,
    authorPubkey: TAG_AUTHOR,
    slug,
    name,
    people,
    vouches: 2,
    sharesName: 0,
    unverified: false,
    // As the relay's list carries them; empty unless a test says who.
    members: [] as Array<{ pubkey: string; endorsements: number; disputes: number; score: number }>,
  });
  const human = tagOf("verified-human", "Verified Human");
  const pk = (c: string) => c.repeat(64);
  const person = (c: string, name: string) => ({ pubkey: pk(c), npub: nip19.npubEncode(pk(c)), name });

  async function open(query: string) {
    render(<HeaderSearchBox />);
    type(query);
    act(() => {
      vi.advanceTimersByTime(400);
    });
    await act(async () => {});
  }

  it("offers the tag as its own row and lists only the people whose name matched", async () => {
    tagMatchesMock.mockReturnValue([human]);
    // Were the box still asking who carries the tag, these two would lead the list.
    carriersMock.mockReturnValue({
      byPubkey: new Map([
        [pk("a"), [human]],
        [pk("b"), [human]],
      ]),
      people: [
        { ...person("a", "Avi"), applications: 1, addedAt: 0 },
        { ...person("b", "Bill"), applications: 1, addedAt: 0 },
      ],
      settled: true,
    });
    suggestMock.mockResolvedValue([person("c", "Human Verifier")]);
    await open("verified human");

    expect(screen.getByTestId("home-tag-suggestion")).toHaveTextContent("Verified Human");
    expect(screen.getByTestId("home-suggestion-name-0")).toHaveTextContent("Human Verifier");
    expect(screen.queryByTestId("home-suggestion-1")).toBeNull();
    expect(within(dropdown()!).queryAllByTestId(/^person-tag-chip-/)).toHaveLength(0);
  });

  // The team, 2026-10-01: the tag should still be visible by the people who
  // carry it — one tag, the one the words matched — only quieter than a pill.
  // The relay's list names its members, so the box marks them without asking again.
  it("marks the listed people who carry the matched tag, quietly, and pulls nobody in", async () => {
    const members = [pk("a"), pk("b")].map((pubkey) => ({ pubkey, endorsements: 1, disputes: 0, score: 50 }));
    tagMatchesMock.mockReturnValue([{ ...human, members }]);
    suggestMock.mockResolvedValue([person("c", "Human Verifier"), person("a", "Avi")]);
    await open("verified human");

    // Bill (b) carries the tag but his name did not match: he is behind the tag row.
    expect(screen.getByTestId("home-suggestion-name-1")).toHaveTextContent("Avi");
    expect(screen.queryByTestId("home-suggestion-2")).toBeNull();

    const label = within(screen.getByTestId("home-suggestion-1")).getByTestId("person-tag-label");
    expect(label).toHaveTextContent("Verified Human");
    expect(label).toHaveAttribute("title", "Tagged Verified Human");
    // A label, not a control: the tag row above is the way to the tag page.
    expect(label.closest("a")).toBeNull();
    expect(within(label).queryByRole("link")).toBeNull();
    expect(within(screen.getByTestId("home-suggestion-0")).queryByTestId("person-tag-label")).toBeNull();
    expect(within(dropdown()!).queryAllByTestId(/^person-tag-chip-/)).toHaveLength(0);
  });

  it("gives a person who carries two matched tags the better match only", async () => {
    const member = [{ pubkey: pk("a"), endorsements: 1, disputes: 0, score: 50 }];
    tagMatchesMock.mockReturnValue([
      { ...tagOf("dev", "Dev"), members: member },
      { ...tagOf("developer", "Developer"), members: member },
    ]);
    suggestMock.mockResolvedValue([person("a", "Avi")]);
    await open("dev");

    const labels = within(screen.getByTestId("home-suggestion-0")).getAllByTestId("person-tag-label");
    expect(labels.map((l) => l.textContent)).toEqual(["Dev"]);
  });

  // A popup is read in a glance, above a phone keyboard: two tags, six people.
  it("offers at most two tags and six people", async () => {
    tagMatchesMock.mockReturnValue([tagOf("dev", "Dev"), tagOf("developer", "Developer"), tagOf("devrel", "DevRel")]);
    suggestMock.mockResolvedValue(["a", "b", "c", "d", "e", "f", "1", "2"].map((x) => person(x, `Dev ${x}`)));
    await open("dev");

    expect(screen.getAllByTestId("home-tag-suggestion").map((r) => r.textContent)).toEqual([
      expect.stringContaining("Dev"),
      expect.stringContaining("Developer"),
    ]);
    expect(screen.getByTestId("home-suggestion-5")).toBeInTheDocument();
    expect(screen.queryByTestId("home-suggestion-6")).toBeNull();
  });

  // Tag rows used to wait on a walk of the hub's whole catalogue, about 25
  // seconds. The search relay answers by the words, after the typing pause.
  it("asks the search relay for the tags, lists only, once the typing pauses", async () => {
    searchTagsAsked.mockClear();
    tagMatchesMock.mockReturnValue([human]);
    suggestMock.mockResolvedValue([]);
    await open("verified human");

    expect(screen.getByTestId("home-tag-suggestion")).toHaveTextContent("Verified Human");
    const [words, opts] = searchTagsAsked.mock.calls.at(-1)!;
    expect(words).toBe("verified human");
    expect(opts).toMatchObject({ pov: "nosfabrica", max: 2 });
    expect((opts as { members?: boolean }).members ?? false).toBe(false);
    expect((opts as { pauseMs?: number }).pauseMs).toBeGreaterThan(0);
  });

  it("the tag row opens the tag's page — everyone who carries it", async () => {
    tagMatchesMock.mockReturnValue([human]);
    suggestMock.mockResolvedValue([]);
    await open("verified human");
    fireEvent.click(screen.getByTestId("home-tag-suggestion"));
    expect(window.location.pathname).toBe(`/tags/${nip19.npubEncode(TAG_AUTHOR)}/verified-human`);
  });
});

// A kind-0 `nip05` is a claim anyone can copy: copycats of one person all paste the same
// handle. The dropdown draws the check only for the key the handle's domain names.
describe("a suggested person's handle", () => {
  const REAL = "f".repeat(64);
  const COPYCAT = "c".repeat(64);
  const claim = (pubkey: string) => ({
    pubkey,
    npub: nip19.npubEncode(pubkey),
    name: "Sam Means",
    nip05: "means@wavlake.com",
  });
  const settle = async () => {
    for (let i = 0; i < 5; i++) await act(async () => {});
  };

  // The domain answers when the test lets it.
  let answer: () => void;
  beforeEach(() => {
    __resetNip05Cache();
    const answered = new Promise<void>((go) => (answer = go));
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        await answered;
        return new Response(JSON.stringify({ names: { means: REAL } }), { status: 200 });
      }),
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  it("is checked for the owner and dropped for a copycat, never checked on the claim alone", async () => {
    suggestMock.mockResolvedValue([claim(COPYCAT), claim(REAL)]);
    render(<HeaderSearchBox />);
    type("sam means");
    act(() => {
      vi.advanceTimersByTime(400);
    });
    await act(async () => {});
    // Before the domain answers: no handle at all, so none appears only to vanish.
    expect(screen.queryByTestId("home-suggestion-nip05-0")).toBeNull();
    expect(screen.queryByTestId("home-suggestion-nip05-1")).toBeNull();
    answer();
    await settle();
    expect(screen.queryByTestId("home-suggestion-nip05-0")).toBeNull();
    expect(screen.getByTestId("home-suggestion-nip05-1")).toHaveAttribute("data-nip05-status", "verified");
    expect(screen.getByTestId("home-suggestion-nip05-1").querySelector("svg")).not.toBeNull();
  });

  it("is checked the same way on a recent person", async () => {
    pushRecentProfile({
      pubkey: COPYCAT,
      npub: nip19.npubEncode(COPYCAT),
      label: "Sam Means",
      nip05: "means@wavlake.com",
    });
    pushRecentProfile({ pubkey: REAL, npub: nip19.npubEncode(REAL), label: "Sam Means", nip05: "means@wavlake.com" });
    render(<HeaderSearchBox />);
    fireEvent.pointerDown(input());
    fireEvent.focus(input());
    answer();
    await settle();
    // Newest first: the owner, then the copycat.
    expect(screen.getByTestId("home-recent-nip05-0")).toHaveAttribute("data-nip05-status", "verified");
    expect(screen.queryByTestId("home-recent-nip05-1")).toBeNull();
  });
});

// The kinds with a look of their own (hooks/useListKinds) each offer a row for the words being typed:
// a group of places goes above the people (what "coffee" most likely means); a thing named goes
// below them; and no more than two rows below.
describe("a kind's row in the dropdown", () => {
  const JOE = "e".repeat(64);
  const kind = (key: string, slot: "lead" | "follow") => ({
    key,
    label: key,
    group: "Build",
    community: `39998:x:${key}`,
    Preview: () => null,
    Page: () => null,
    Warm: () => null,
    Suggestion: ({ query, slot: offered }: { query: string; slot: "lead" | "follow" }) =>
      offered === slot ? <a data-testid={`kind-suggestion-${key}`}>{query}</a> : null,
  });
  const open = async (kinds: unknown[]) => {
    suggestMock.mockResolvedValue([{ pubkey: JOE, npub: nip19.npubEncode(JOE), name: "Joe" }]);
    render(
      <ListKindsContext.Provider value={kinds as never}>
        <HeaderSearchBox />
      </ListKindsContext.Provider>,
    );
    type("coffee");
    act(() => {
      vi.advanceTimersByTime(400);
    });
    await act(async () => {});
  };
  const before = (a: Element, b: Element) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

  it("a group sits above the people, a thing below them", async () => {
    await open([kind("places", "lead"), kind("books", "follow")]);
    const person = screen.getByTestId("home-suggestion-0");
    expect(before(screen.getByTestId("kind-suggestion-places"), person)).toBe(true);
    expect(before(person, screen.getByTestId("kind-suggestion-books"))).toBe(true);
    expect(screen.getByTestId("kind-suggestion-books")).toHaveTextContent("coffee");
  });

  // A book's title that no person matches still opens the dropdown, on the book's row alone.
  it("opens for a kind's row when no person matches", async () => {
    suggestMock.mockResolvedValue([]);
    const OfferingKind = ({ slot, onOffer }: { slot: string; onOffer?: (on: boolean) => void }) => {
      useEffect(() => {
        onOffer?.(slot === "follow");
      });
      return slot === "follow" ? <a data-testid="kind-suggestion-books">West from Home</a> : null;
    };
    render(
      <ListKindsContext.Provider value={[{ ...kind("books", "follow"), Suggestion: OfferingKind }] as never}>
        <HeaderSearchBox />
      </ListKindsContext.Provider>,
    );
    type("west from home");
    act(() => {
      vi.advanceTimersByTime(400);
    });
    await act(async () => {});
    await act(async () => {});
    expect(screen.getByTestId("kind-suggestion-books")).toBeVisible();
    expect(screen.queryByTestId("home-suggestion-0")).toBeNull();
  });

  // A kind's thing a person shown owns (their GitHub account) is theirs: the kind's row hears who is
  // shown, and the person's row wears the kind's mark beside the name.
  it("tells the kinds who is shown, and wears a kind's mark beside a person's name", async () => {
    const seen: unknown[] = [];
    await open([
      {
        ...kind("github", "follow"),
        Suggestion: ({ people }: { people?: { pubkey: string }[] }) => {
          seen.push(people?.map((p) => p.pubkey));
          return null;
        },
        PersonMark: ({ pubkey, inRow }: { pubkey: string; inRow?: boolean }) => (
          <span data-testid="person-mark">{inRow ? `row:${pubkey.slice(0, 2)}` : "page"}</span>
        ),
      },
    ]);
    expect(seen.at(-1)).toEqual([JOE]);
    const name = screen.getByTestId("home-suggestion-name-0");
    expect(within(name).getByTestId("person-mark")).toHaveTextContent("row:ee");
  });
});
