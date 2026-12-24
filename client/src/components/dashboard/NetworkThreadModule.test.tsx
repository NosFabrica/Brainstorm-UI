// @vitest-environment jsdom
/**
 * "From your network" is the reader's own feed, and it reads as endless: rows
 * reveal as they scroll, the module asks the store for an older week when the
 * loaded notes run out, and after a few automatic turns a button takes over so
 * the page has a floor.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, within } from "@testing-library/react";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { renderWithProviders } from "@/test/utils";
import { stubControllableIntersectionObserver } from "@/test/controllableIntersectionObserver";

const ME = "f".repeat(64);
const AUTHORS = Array.from({ length: 30 }, (_, i) => i.toString(16).padStart(64, "0"));
const DAY = 24 * 60 * 60;
const NOW = Math.floor(Date.now() / 1000);

// Sixty notes from thirty authors, two each, spread over the last six days.
const note = (i: number) => ({
  id: `n${i}`.padEnd(64, "0"),
  kind: 1,
  pubkey: AUTHORS[i % AUTHORS.length],
  created_at: NOW - i * 2 * 60 * 60,
  content: `note ${i}`,
  tags: [] as string[][],
  sig: "",
});
const NOTES = Array.from({ length: 60 }, (_, i) => note(i));
// What the store holds for the feed; a test empties it for a quiet week.
let held = NOTES;

// What the module asks the store for, call by call: the key and the filters.
const asked = vi.fn();
vi.mock("@/hooks/useStoreEvents", () => ({
  useStoreEvents: (key: string | null, filters: unknown[] | null) => {
    if (key) asked(key, filters);
    if (!key || !key.startsWith("thread-notes:")) return { events: [], loading: false, settled: true };
    return { events: held, loading: false, settled: true };
  },
}));
vi.mock("@/hooks/useStoreReplaceable", () => ({
  useStoreReplaceable: () => ({
    event: { kind: 3, pubkey: ME, tags: AUTHORS.map((p) => ["p", p]), content: "", created_at: NOW, id: "c", sig: "" },
    loading: false,
  }),
}));
vi.mock("@/hooks/useLiveProfile", () => ({ useLiveProfiles: () => new Map() }));
vi.mock("@/hooks/useAuthorScores", () => ({ useAuthorScores: () => () => undefined }));
vi.mock("@/services/nostr", () => ({
  fetchEventsByFilter: vi.fn(async () => []),
  fetchEventsByIds: vi.fn(async () => []),
}));
const cache = vi.hoisted(() => ({
  showRecentNotes: vi.fn<(authors: ReadonlySet<string>, since: number) => Promise<void>>(async () => {}),
  keepShownNotes: vi.fn<(events: { content: string }[]) => void>(),
}));
vi.mock("@/lib/openedCache", () => cache);
vi.mock("@/lib/connection", () => ({ useConnectionSpeed: () => "normal" }));
vi.mock("@/components/share/ShareNoteCard", () => ({
  ShareNoteCard: ({ event }: { event: { content: string } }) => <div>{event.content}</div>,
}));
vi.mock("@/components/share/ShareNavContext", () => ({
  ShareNavProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

import { NetworkThreadModule } from "./NetworkThreadModule";

function show(empty?: React.ReactNode) {
  return renderWithProviders(
    <Router hook={memoryLocation({ path: "/dashboard" }).hook}>
      <NetworkThreadModule observer={ME} enabled empty={empty} />
    </Router>,
  );
}

const rows = () => within(screen.getByTestId("network-thread-list")).getAllByTestId("network-thread-note");
const lastAskedSince = () => {
  const notesAsks = asked.mock.calls.filter(([k]) => String(k).startsWith("thread-notes:"));
  const [, filters] = notesAsks[notesAsks.length - 1];
  return (filters as { since: number }[])[0].since;
};

beforeEach(() => {
  asked.mockClear();
  held = NOTES;
});

describe("NetworkThreadModule as an endless feed", () => {
  it("reveals twenty rows at a time as the reader reaches the bottom, then asks for the week before", async () => {
    const io = stubControllableIntersectionObserver();
    show();
    await screen.findByTestId("network-thread-list");
    expect(rows()).toHaveLength(20);
    const firstSince = lastAskedSince();

    io.bringAllIntoView();
    expect(rows()).toHaveLength(40);
    io.bringAllIntoView();
    expect(rows()).toHaveLength(60);
    // Everything loaded is on screen: the next turn asks the store for the previous seven days.
    expect(lastAskedSince()).toBe(firstSince);
    io.bringAllIntoView();
    expect(lastAskedSince()).toBe(firstSince - 7 * DAY);
  });

  it("after five automatic turns the sentinel stops and a button takes over, so the page has a floor", async () => {
    const io = stubControllableIntersectionObserver();
    show();
    await screen.findByTestId("network-thread-list");
    for (let i = 0; i < 5; i++) io.bringAllIntoView();
    const observedBefore = io.observers.reduce((n, o) => n + o.observed.size, 0);
    expect(observedBefore).toBe(0);
    const more = screen.getByTestId("network-thread-more");
    expect(more).toHaveTextContent("More from your network");
    const since = lastAskedSince();
    fireEvent.click(more);
    expect(lastAskedSince()).toBe(since - 7 * DAY);
  });
});

describe("NetworkThreadModule on return", () => {
  it("asks under the same key, so the ask's window holds and the notes aren't downloaded again", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date("2026-12-24T10:15:10Z"));
      const first = show();
      const key = asked.mock.calls.find(([k]) => String(k).startsWith("thread-notes:"))![0];
      first.unmount();
      asked.mockClear();
      vi.setSystemTime(new Date("2026-12-24T10:16:40Z"));
      show();
      expect(asked.mock.calls.find(([k]) => String(k).startsWith("thread-notes:"))![0]).toBe(key);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("NetworkThreadModule and the device", () => {
  it("opens on the notes held of the people followed, this week's; keeps only the rows on screen", () => {
    show();
    const [authors, since] = cache.showRecentNotes.mock.calls[0];
    expect([...authors]).toEqual(AUTHORS);
    expect(since).toBe(lastAskedSince());
    expect(cache.keepShownNotes.mock.lastCall![0]).toHaveLength(20);
  });
});

describe("NetworkThreadModule in a quiet week", () => {
  it("is nothing at all on its own: no empty card on the page", () => {
    held = [];
    const { container } = show();
    expect(container).toBeEmptyDOMElement();
  });

  it("says what its surface gives it to say, where a blank would read as broken (a tab)", () => {
    held = [];
    show(<p>Nothing new</p>);
    expect(screen.getByText("Nothing new")).toBeInTheDocument();
    expect(screen.queryByTestId("card-network-thread")).toBeNull();
  });
});
