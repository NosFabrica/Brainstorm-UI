/** A hashtag page's Share pill and Copy link mint a `hashtag` short link. */
import { AssistantContext, type Assistant } from "@/hooks/useAssistant";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Route, Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { AccountManager } from "applesauce-accounts";
import { AccountsProvider, EventStoreProvider } from "applesauce-react/providers";
import { eventStore } from "@/lib/eventStore";
import type { AccountMetadata } from "@/accounts/metadata";

const createShortUrl = vi.fn();
vi.mock("@/services/api", () => ({ apiClient: { createShortUrl: (...a: unknown[]) => createShortUrl(...a) } }));
const copyMock = vi.fn(async (_text: string) => true);
const copyPromisedMock = vi.fn(async (_text: Promise<string>, _fallback: string) => true);
vi.mock("@/lib/clipboard", () => ({
  dialogOf: () => null,
  copyToClipboard: (text: string) => copyMock(text),
  copyPromisedText: (text: Promise<string>, fallback: string) => copyPromisedMock(text, fallback),
}));
const notes = vi.hoisted(() => ({ value: { events: [] as unknown[], loading: false, settled: true } }));
vi.mock("@/hooks/useStoreEvents", () => ({ useStoreEvents: () => notes.value }));
const score = vi.hoisted(() => vi.fn(async (_authors: string[]) => new Map<string, number>()));
vi.mock("@/lib/contentSearch", async (original) => ({
  ...(await original<typeof import("@/lib/contentSearch")>()),
  scoreHashtagAuthors: score,
}));
vi.mock("@/components/share/ShareNoteCard", () => ({
  ShareNoteCard: ({ event }: { event: { id: string } }) => <div data-testid="note">{event.id}</div>,
}));
vi.mock("@/hooks/useNoteRefs", () => ({
  useNoteRefs: () => ({ profiles: new Map(), eventsById: new Map(), addrByCoord: new Map() }),
}));

import HashtagPage from "./HashtagPage";

const ORIGIN = window.location.origin;
const SHORT = `${ORIGIN}/s/AB3XK9QZ`;
const LONG = `${ORIGIN}/t/mempoolmadness`;

const setOnScreen = vi.fn();
const chat = { setOnScreen } as unknown as Assistant;
function visit(path: string) {
  const { hook } = memoryLocation({ path });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <AssistantContext.Provider value={chat}>
      <QueryClientProvider client={queryClient}>
        <EventStoreProvider eventStore={eventStore}>
          <AccountsProvider manager={new AccountManager<AccountMetadata>()}>
            <Router hook={hook}>
              <Route path="/t/:tag" component={HashtagPage} />
            </Router>
          </AccountsProvider>
        </EventStoreProvider>
      </QueryClientProvider>
    </AssistantContext.Provider>,
  );
}

const openMenu = async () => {
  fireEvent.pointerDown(screen.getByTestId("hashtag-menu"), { button: 0, ctrlKey: false });
  return screen.findByRole("menu");
};

beforeEach(() => {
  createShortUrl.mockReset();
  createShortUrl.mockResolvedValue({
    shortCode: "AB3XK9QZ",
    kind: "hashtag",
    key: "mempoolmadness",
    relays: [],
    path: "/t/mempoolmadness",
  });
  copyMock.mockClear();
  copyPromisedMock.mockClear();
});

afterEach(() => {
  delete (navigator as { share?: unknown }).share;
});

describe("the chat opened over it", () => {
  it("is told the topic, and that it is gone once the page is left", () => {
    const { unmount } = visit("/t/MempoolMadness");
    expect(setOnScreen).toHaveBeenLastCalledWith({ kind: "topic", tag: "mempoolmadness" });
    unmount();
    expect(setOnScreen).toHaveBeenLastCalledWith(null);
  });
});

describe("what it shows while the topic loads", () => {
  const note = (i: number) => ({
    id: `n${i}`,
    pubkey: "a".repeat(64),
    kind: 1,
    created_at: 1000 - i,
    tags: [["t", "trams"]],
    content: `gm ${i}`,
    sig: "",
  });
  const trusted = async (authors: string[]) => new Map(authors.map((a) => [a, 0.9]));
  afterEach(() => {
    notes.value = { events: [], loading: false, settled: true };
    score.mockReset();
    score.mockResolvedValue(new Map());
  });

  // The first note in the store ends the ask's own `loading`, and nobody is scored until it settles.
  it("is still loading once a note has arrived whose author isn't scored yet", () => {
    notes.value = { events: [], loading: true, settled: false };
    visit("/t/trams");
    notes.value = { events: [note(1)], loading: false, settled: false };
    fireEvent.click(screen.getByTestId("hashtag-sort-top"));
    expect(screen.queryByTestId("hashtag-empty")).toBeNull();
    expect(screen.getAllByTestId("hashtag-skeleton").length).toBeGreaterThan(0);
  });

  it("shows a topic's held notes while the relays are asked again", async () => {
    score.mockImplementation(trusted);
    notes.value = { events: [note(1)], loading: false, settled: false };
    visit("/t/trams");
    expect(screen.queryByTestId("hashtag-empty")).toBeNull();
    expect(await screen.findByTestId("note")).toHaveTextContent("n1");
  });

  it("shows loosely trusted notes only with the notice that says so, once the topic is in", async () => {
    score.mockImplementation(async (authors: string[]) => new Map(authors.map((x) => [x, 0.05])));
    notes.value = { events: [note(1)], loading: false, settled: false };
    visit("/t/trams");
    fireEvent.click(screen.getByTestId("hashtag-strictness-strict"));
    await waitFor(() => expect(score).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByTestId("note")).toBeNull();
    expect(screen.getAllByTestId("hashtag-skeleton").length).toBeGreaterThan(0);

    notes.value = { events: [note(1)], loading: false, settled: true };
    fireEvent.click(screen.getByTestId("hashtag-sort-top"));
    expect(await screen.findByTestId("note")).toHaveTextContent("n1");
    expect(screen.getByTestId("hashtag-widened")).toBeInTheDocument();
  });

  it("keeps the widened notes on screen while a note that came since is scored, and if that fails", async () => {
    score.mockImplementation(async (authors: string[]) => new Map(authors.map((x) => [x, 0.05])));
    notes.value = { events: [note(1)], loading: false, settled: true };
    visit("/t/trams");
    fireEvent.click(screen.getByTestId("hashtag-strictness-strict"));
    expect(await screen.findByTestId("note")).toHaveTextContent("n1");

    let refuse!: (e: Error) => void;
    score.mockImplementation(() => new Promise((_, reject) => (refuse = reject)));
    notes.value = { events: [note(1), { ...note(2), pubkey: "b".repeat(64) }], loading: false, settled: true };
    fireEvent.click(screen.getByTestId("hashtag-sort-top"));
    await waitFor(() => expect(score).toHaveBeenCalledTimes(2));
    expect(screen.getByTestId("note")).toHaveTextContent("n1");
    expect(screen.queryByTestId("hashtag-skeleton")).toBeNull();

    refuse(new Error("down"));
    await new Promise((r) => setTimeout(r, 30));
    expect(screen.getByTestId("note")).toHaveTextContent("n1");
    expect(screen.queryByTestId("hashtag-empty")).toBeNull();
  });

  it("says there is nothing trusted once the notes are in and nobody scored", async () => {
    notes.value = { events: [note(1)], loading: false, settled: true };
    visit("/t/trams");
    expect(await screen.findByTestId("hashtag-empty")).toBeInTheDocument();
  });

  it("draws the first screens of a long topic, then the rest while idle", async () => {
    score.mockImplementation(trusted);
    notes.value = { events: Array.from({ length: 30 }, (_, i) => note(i)), loading: false, settled: true };
    visit("/t/trams");
    expect(await screen.findAllByTestId("note")).toHaveLength(12);
    expect(screen.getByTestId("hashtag-count")).toHaveTextContent("30 trusted posts");
    await waitFor(() => expect(screen.getAllByTestId("note")).toHaveLength(30), { timeout: 3000 });
    expect(screen.queryByTestId("hashtag-more")).toBeNull();
  });
});

describe("sharing a hashtag page", () => {
  it("Copy link copies the short link, minted for the word as the server keys it", async () => {
    visit("/t/MempoolMadness");
    fireEvent.click(within(await openMenu()).getByTestId("menu-copy-link"));
    await waitFor(() => expect(copyPromisedMock).toHaveBeenCalledTimes(1));
    const [text, fallback] = copyPromisedMock.mock.calls[0];
    expect(await text).toBe(SHORT);
    expect(fallback).toBe(LONG);
    expect(createShortUrl).toHaveBeenCalledWith({ kind: "hashtag", key: "mempoolmadness", relays: [] });
  });

  it("the Share pill hands the share sheet the short link", async () => {
    const shareMock = vi.fn(async (_d: { title: string; url: string }) => {});
    Object.defineProperty(navigator, "share", { value: shareMock, configurable: true, writable: true });
    visit("/t/mempoolmadness");
    const pill = screen.getByTestId("share-open-modal");
    fireEvent.pointerDown(pill);
    fireEvent.click(pill);
    await waitFor(() => expect(shareMock).toHaveBeenCalledWith({ title: "#mempoolmadness · Brainstorm", url: SHORT }));
  });

  it("without a share sheet, the plain sheet carries the short link", async () => {
    visit("/t/mempoolmadness");
    const pill = screen.getByTestId("share-open-modal");
    fireEvent.pointerDown(pill);
    fireEvent.click(pill);
    await waitFor(() => expect(screen.getByTestId("share-link-input")).toHaveValue(SHORT));
  });

  it("a short plain word shares its readable page, with no code minted", async () => {
    const shareMock = vi.fn(async (_d: { title: string; url: string }) => {});
    Object.defineProperty(navigator, "share", { value: shareMock, configurable: true, writable: true });
    visit("/t/bitcoin");
    const pill = screen.getByTestId("share-open-modal");
    fireEvent.pointerDown(pill);
    fireEvent.click(pill);
    await waitFor(() =>
      expect(shareMock).toHaveBeenCalledWith({ title: "#bitcoin · Brainstorm", url: `${ORIGIN}/t/bitcoin` }),
    );
    expect(createShortUrl).not.toHaveBeenCalled();
  });
});
