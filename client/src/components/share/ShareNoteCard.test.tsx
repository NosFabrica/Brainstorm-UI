import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { nip19 } from "nostr-tools";
import { stubVisibleIntersectionObserver } from "@/test/visibleIntersectionObserver";

import { renderWithProviders } from "@/test/utils";
import { ShareNoteCard } from "./ShareNoteCard";
import type { MinimalEvent } from "@/lib/noteRefs";
import { signed } from "@/test/signedEvent";

// The page is not what's under test; the card is a player either way.
vi.mock("@/lib/fountain", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/fountain")>()),
  useFountainItem: () => ({ loading: false, item: null }),
}));
const unfurlMock = vi.hoisted(() => vi.fn(() => Promise.resolve(null)));
vi.mock("@/services/unfurl", () => ({ fetchUnfurl: unfurlMock }));
// A Primal link's resolution, controlled per test: what it settles to, and when.
const clientLink = vi.hoisted(() => ({
  resolve: vi.fn<(ref: unknown) => Promise<unknown>>(() => new Promise(() => {})),
  peek: vi.fn<(ref: unknown) => unknown>(() => undefined),
}));
vi.mock("@/services/clientLinks", () => ({ resolveClientLink: clientLink.resolve, peekClientLink: clientLink.peek }));
vi.mock("@/hooks/useActiveAccountDisplay", () => ({ useActiveAccountDisplay: () => null }));
vi.mock("@/hooks/useAuthorScores", () => ({ useAuthorScores: () => () => null }));
// A market the note names is read from the relays when the card doesn't hold it; these do.
vi.mock("@/services/nostr", async (orig) => ({
  ...(await orig<typeof import("@/services/nostr")>()),
  fetchAddressableEvents: async () => new Map(),
}));

const PUBKEY = "a".repeat(64);
const base = { pubkey: PUBKEY, tags: [] as string[][], created_at: 1_700_000_000 };
const repost: MinimalEvent = { ...base, id: "r".repeat(64), kind: 6, content: "" };
const note: MinimalEvent = { ...base, id: "n".repeat(64), kind: 1, content: "hello" };

function card(event: MinimalEvent) {
  return <ShareNoteCard event={event} profiles={new Map()} eventsById={new Map()} />;
}

describe("ShareNoteCard", () => {
  // Rendered unkeyed on the featured slot and the /e page, so one instance can
  // flip between a repost and a note. The repost early return must not change
  // the hook count (React: "Rendered fewer hooks than expected").
  it("survives the same instance flipping between repost and note", () => {
    const { rerender } = renderWithProviders(card(repost));
    expect(screen.getByTestId("note-repost")).toBeInTheDocument();

    expect(() => rerender(card(note))).not.toThrow();
    expect(screen.getByTestId("note-card")).toBeInTheDocument();

    expect(() => rerender(card(repost))).not.toThrow();
    expect(screen.getByTestId("note-repost")).toBeInTheDocument();
  });

  // A note that names a BAO market by naddr drew it twice: as the market card where it is
  // named (NoteContent's ThingAddressRef) and again below as an "article" card.
  it("draws a market it names once, where it is named — not again as an article card", async () => {
    const BAO = "9".repeat(64);
    const market: MinimalEvent = {
      id: "1".repeat(64),
      kind: 38000,
      pubkey: BAO,
      created_at: 1_779_000_000,
      content: "₿ Will it? #baomarkets",
      tags: [
        ["d", "m1"],
        ["market", "m1"],
        ["outcome", "YES"],
        ["outcome", "NO"],
        ["title", "Will it?"],
      ],
    };
    const naddr = nip19.naddrEncode({ kind: 38000, pubkey: BAO, identifier: "m1" });
    const bet: MinimalEvent = { ...base, id: "b".repeat(64), kind: 1, content: `Bet: nostr:${naddr}` };
    renderWithProviders(
      <ShareNoteCard
        event={bet}
        profiles={new Map()}
        eventsById={new Map()}
        addrByCoord={new Map([[`38000:${BAO}:m1`, market]])}
      />,
    );
    expect(screen.queryByTestId("embedded-article")).toBeNull();
  });

  // Like Wavlake and YouTube, a Fountain link plays where it sits in the text.
  // It used to get an inline chip and a second player card below the note.
  it("renders a Fountain link once, inline, not as chip plus card", () => {
    const fountain: MinimalEvent = {
      ...base,
      id: "f".repeat(64),
      kind: 1,
      content: "listen https://fountain.fm/episode/abc123",
    };
    renderWithProviders(card(fountain));
    expect(screen.queryAllByTestId("link-chip")).toHaveLength(0);
    expect(unfurlMock).not.toHaveBeenCalled();
  });

  /**
   * A note whose content is a Primal article URL rendered as a bare
   * "primal.net" chip that left Brainstorm for Primal (Benjamin, 2026-09-23).
   * The link names a Nostr article; it renders as the article, here.
   */
  describe("a Primal link", () => {
    const AUTHOR = "7".repeat(64);
    const article = {
      id: "4".repeat(64),
      kind: 30023,
      pubkey: AUTHOR,
      tags: [
        ["d", "were-back"],
        ["title", "We're back"],
        ["summary", "White Noise is back on iOS and Android."],
      ],
      content: "# We're back",
      created_at: 1,
      sig: "s",
    };
    const post: MinimalEvent = {
      ...base,
      id: "p".repeat(64),
      kind: 1,
      content: "https://primal.net/whitenoise/were-back",
    };

    beforeEach(() => {
      stubVisibleIntersectionObserver();
      unfurlMock.mockClear();
      clientLink.peek.mockReturnValue(undefined);
      clientLink.resolve.mockImplementation(() => new Promise(() => {}));
    });

    it("shows the chip while the link resolves, and asks no preview for it", () => {
      renderWithProviders(card(post));
      expect(screen.getAllByTestId("link-chip")).toHaveLength(1);
      expect(screen.queryByTestId("embedded-article")).toBeNull();
      expect(unfurlMock).not.toHaveBeenCalled();
    });

    it("renders the article it names, in place of the chip, opening here", async () => {
      clientLink.resolve.mockResolvedValue({ kind: "article", event: article, author: { name: "White Noise" } });
      renderWithProviders(card(post));
      const embedded = await screen.findByTestId("embedded-article");
      expect(embedded).toHaveTextContent("We're back");
      expect(embedded).toHaveTextContent("White Noise");
      expect(screen.queryAllByTestId("link-chip")).toHaveLength(0);
      expect(screen.getByTestId("article-read").getAttribute("href")).toBe(
        `/e/${nip19.naddrEncode({ kind: 30023, pubkey: AUTHOR, identifier: "were-back" })}`,
      );
      expect(unfurlMock).not.toHaveBeenCalled();
    });

    it("renders a person's link as their name, the way an npub mention reads", async () => {
      const who: MinimalEvent = {
        ...base,
        id: "w".repeat(64),
        kind: 1,
        content: "follow https://primal.net/whitenoise",
      };
      clientLink.resolve.mockResolvedValue({
        kind: "profile",
        pubkey: AUTHOR,
        npub: nip19.npubEncode(AUTHOR),
        profile: { display_name: "White Noise" },
      });
      renderWithProviders(card(who));
      const mention = await screen.findByRole("button", { name: "@White Noise" });
      expect(screen.queryAllByTestId("link-chip")).toHaveLength(0);
      expect(unfurlMock).not.toHaveBeenCalled();
      fireEvent.click(mention);
    });

    it("keeps the chip, and asks for the preview, when the link resolves to nothing", async () => {
      clientLink.resolve.mockResolvedValue(null);
      renderWithProviders(card(post));
      await waitFor(() => expect(unfurlMock).toHaveBeenCalledWith("https://primal.net/whitenoise/were-back"));
      expect(screen.getAllByTestId("link-chip")).toHaveLength(1);
      expect(screen.queryByTestId("embedded-article")).toBeNull();
    });
  });
});

describe("ShareNoteCard — headings and polls", () => {
  it("a NIP-7D thread's title is the heading of its page", () => {
    const thread: MinimalEvent = {
      ...base,
      id: "t".repeat(64),
      kind: 11,
      content: "What breaks first when a relay grows?",
      tags: [["title", "Relay operators"]],
    };
    renderWithProviders(
      <ShareNoteCard event={thread} profiles={new Map()} eventsById={new Map()} reading forceExpanded />,
    );
    const heading = screen.getByRole("heading", { level: 1 });
    expect(heading).toHaveTextContent("Relay operators");
    expect(heading).toHaveAttribute("data-testid", "note-heading");
  });

  it("a note's NIP-14 subject is its heading; a row shows it too", () => {
    const update: MinimalEvent = {
      ...base,
      id: "s".repeat(64),
      kind: 1,
      content: "Shipped the thing.",
      tags: [["subject", "Weekly update"]],
    };
    renderWithProviders(card(update));
    expect(screen.getByTestId("note-heading")).toHaveTextContent("Weekly update");
    expect(screen.queryByRole("heading", { level: 1 })).toBeNull();
  });

  it("a poll in a row shows its options", async () => {
    const poll: MinimalEvent = {
      ...base,
      id: "p".repeat(64),
      kind: 1068,
      content: "Best relay?",
      tags: [
        ["option", "x1", "damus"],
        ["option", "x2", "nos.lol"],
      ],
    };
    renderWithProviders(card(poll));
    // The poll card is loaded the first time a poll shows (components/share/LazyPollCard).
    expect(await screen.findByTestId("poll-compact")).toHaveTextContent("damus");
    expect(screen.getByTestId("poll-compact")).toHaveTextContent("nos.lol");
  });
});

describe("a repost's note (NIP-18)", () => {
  const repostOf = (content: string, tags: string[][]): MinimalEvent => ({
    ...base,
    id: "6".repeat(64),
    kind: 6,
    content,
    tags,
  });

  it("survives JSON that only claims to be an event", () => {
    // Any truthy id and pubkey reached the quote card, whose tag readers threw.
    expect(() => renderWithProviders(card(repostOf('{"id":"x","pubkey":"y"}', [])))).not.toThrow();
    expect(screen.getByTestId("note-repost-missing")).toBeInTheDocument();
  });

  it("is never unsigned JSON drawn as its claimed author's note", () => {
    const forged = {
      id: "8".repeat(64),
      pubkey: "7".repeat(64),
      kind: 1,
      created_at: 1,
      tags: [],
      content: "words they never wrote",
      sig: "0".repeat(128),
    };
    renderWithProviders(card(repostOf(JSON.stringify(forged), [["e", forged.id]])));
    expect(screen.queryByText("words they never wrote")).toBeNull();
  });

  it("is the store's copy of the `e` it names, before the JSON", () => {
    const original = signed({ kind: 1, content: "the held original" });
    const tampered = { ...original, content: "rewritten" };
    renderWithProviders(
      <ShareNoteCard
        event={repostOf(JSON.stringify(tampered), [["e", original.id]])}
        profiles={new Map()}
        eventsById={new Map([[original.id, original]])}
      />,
    );
    expect(screen.getByText("the held original")).toBeInTheDocument();
    expect(screen.queryByText("rewritten")).toBeNull();
  });

  it("is a signed note it carries, when the store has none", () => {
    const original = signed({ kind: 1, content: "carried and signed" });
    renderWithProviders(card(repostOf(JSON.stringify(original), [["e", original.id]])));
    expect(screen.getByText("carried and signed")).toBeInTheDocument();
  });
});

describe("answering from the card", () => {
  const at = (event: MinimalEvent, more: Partial<Parameters<typeof ShareNoteCard>[0]> = {}) =>
    renderWithProviders(<ShareNoteCard event={event} profiles={new Map()} eventsById={new Map()} {...more} />);

  const post = signed({ kind: 1, content: "hello", tags: [], created_at: 1_700_000_000 });

  it("offers a reply, and a repost or a quote, along the foot of a post", () => {
    at(post);
    expect(screen.getByTestId("answer-icon-reply")).toBeInTheDocument();
    expect(screen.getByTestId("answer-icon-repost")).toBeInTheDocument();
  });

  it("offers neither where the post is its page's own: the page has them", () => {
    at(post, { reading: true });
    expect(screen.queryByTestId("answer-icons")).toBeNull();
  });

  it("answers the post a repost is of, once, under its author's name", () => {
    const profiles = new Map([[post.pubkey, { name: "Ana" }]]);
    at({ ...repost, tags: [["e", post.id]] }, { profiles, eventsById: new Map([[post.id, post]]) });
    expect(screen.getAllByTestId("answer-icons")).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Reply to Ana" })).toBeInTheDocument();
  });

  it("says how it is doing on the same line, and still says so where it can't be answered", () => {
    const counts = { replies: 2, reposts: 0, reactions: 5 };
    const { unmount } = at(post, { counts });
    // Its replies are on the reply button (useAnswers), not said twice.
    expect(within(screen.getByTestId("answer-foot")).getByTestId("note-counts")).toHaveTextContent(/^5$/);
    unmount();
    // Unsigned: not something to answer.
    at(note, { counts });
    expect(screen.queryByTestId("answer-icons")).toBeNull();
    expect(screen.getByTestId("note-counts")).toHaveTextContent(/^25$/);
  });

  it("offers nothing on a repost whose post hasn't been found", () => {
    at(repost);
    expect(screen.queryByTestId("answer-icons")).toBeNull();
  });
});
