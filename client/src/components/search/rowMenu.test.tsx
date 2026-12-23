/** The … on a search result: answering, quoting or asking about it from the row, without opening it. */
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { NostrEvent } from "nostr-tools";
import type { SearchResult } from "@/lib/profileSearch";
import { signed } from "@/test/signedEvent";
import { renderWithProviders } from "@/test/utils";

const h = vi.hoisted(() => ({
  me: null as null | { pubkey: string },
  assistant: null as null | { open: ReturnType<typeof vi.fn> },
}));
vi.mock("@/services/saves", async (original) => ({
  ...(await original<typeof import("@/services/saves")>()),
  lookAtSaves: async () => {},
}));
vi.mock("@/hooks/useActiveAccountDisplay", () => ({ useActiveAccountDisplay: () => h.me }));
vi.mock("@/hooks/useAssistant", () => ({ useAssistant: () => h.assistant }));
vi.mock("@/components/messages/usePeopleSearch", () => ({ usePeopleSearch: () => ({ people: [], searching: false }) }));
vi.mock("@/hooks/useAuthorScores", () => ({ useAuthorScores: () => () => 0.7 }));
vi.mock("@/services/nostr", async () => ({ ...(await import("@/test/fakeNostr")).nostrReadDefaults }));
vi.mock("@/config/featureFlags", async (original) => {
  const real = await original<typeof import("@/config/featureFlags")>();
  return {
    ...real,
    FEATURES: { ...real.FEATURES, chatReplies: true, chatComments: true, chatQuotes: true, reposts: true },
  };
});

import { closeAnswer, wantAnswer } from "@/lib/answerBox";
import { AllResultRow } from "./AllResultRow";
import { SerpRow } from "./SerpRow";

const ANA = "a".repeat(64);
const event = (over: Partial<NostrEvent> = {}): NostrEvent => ({
  id: "e".repeat(64),
  pubkey: ANA,
  kind: 1,
  created_at: 1_790_000_000,
  content: "The night tram is back.",
  tags: [],
  sig: "s",
  ...over,
});
const ana = { pubkey: ANA, name: "ana", displayName: "Ana" } as SearchResult;
const ROWS = {
  "a Top row": (on: NostrEvent) => <SerpRow event={on} author={ana} query="tram" />,
  "an All row": (on: NostrEvent) => <AllResultRow event={on} author={ana} query="tram" />,
};
const choices = async () => {
  await userEvent.click(screen.getByRole("button", { name: "More actions" }));
  return (await screen.findAllByRole("menuitem")).map((i) => i.textContent);
};
const choose = async (name: string) => {
  await choices();
  await userEvent.click(screen.getByRole("menuitem", { name }));
};

beforeAll(async () => void (await import("@/components/share/answer/AnswerOpen")));
beforeEach(() => {
  h.me = { pubkey: "b".repeat(64) };
  h.assistant = { open: vi.fn() };
  act(() => closeAnswer());
  sessionStorage.clear();
  window.history.replaceState(null, "", "/?q=tram");
});

describe.each(Object.entries(ROWS))("the … on %s", (_, row) => {
  it("offers what can be done with the post, and stays on the results", async () => {
    renderWithProviders(row(event()));
    expect(await choices()).toEqual(["Ask Brainstorm", "Reply", "Repost", "Quote", "Save"]);
    expect(window.location.pathname).toBe("/");
  });

  it("opens the box under the row, and typing in it stays there", async () => {
    renderWithProviders(row(event()));
    await choose("Reply");
    expect(await screen.findByText("Replying to Ana")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("textbox"));
    await userEvent.keyboard("yes it is");
    expect(screen.getByRole("textbox")).toHaveValue("yes it is");
    expect(window.location.pathname).toBe("/");
  });

  it("opens what was pressed last, not what was pressed before signing in", async () => {
    wantAnswer("e".repeat(64), "quote");
    renderWithProviders(row(event()));
    await choose("Reply");
    expect(await screen.findByText("Replying to Ana")).toBeInTheDocument();
  });

  it("asks the chat about it", async () => {
    renderWithProviders(row(event()));
    await choose("Ask Brainstorm");
    await vi.waitFor(() => expect(h.assistant!.open).toHaveBeenCalledTimes(1));
    expect(h.assistant!.open.mock.calls[0][0]).toMatchObject({
      about: { kind: "post", on: { event: { id: "e".repeat(64) }, author: "Ana" } },
    });
  });

  it("answers the post a repost shows, not the repost", async () => {
    const inner = signed({ kind: 1, content: "The night tram is back." });
    renderWithProviders(
      row(event({ kind: 6, content: JSON.stringify(inner), tags: [["e", inner.id, "wss://relay.test/"]] })),
    );
    await choose("Ask Brainstorm");
    await vi.waitFor(() => expect(h.assistant!.open).toHaveBeenCalledTimes(1));
    expect(h.assistant!.open.mock.calls[0][0].about.on.event.id).toBe(inner.id);
  });

  it("isn't there for what can't be answered, and asks nothing of a reader with no chat", async () => {
    const { unmount } = renderWithProviders(row(event({ kind: 7, content: "+", tags: [["e", "1".repeat(64)]] })));
    expect(screen.queryByRole("button", { name: "More actions" })).toBeNull();
    unmount();
    h.assistant = null;
    renderWithProviders(
      row(
        event({
          kind: 30023,
          tags: [
            ["d", "x"],
            ["title", "Trams"],
          ],
        }),
      ),
    );
    expect(await choices()).toEqual(["Comment", "Repost", "Quote", "Save"]);
  });

  it("asks a signed-out reader to sign in, and to come back to the post", async () => {
    h.me = null;
    h.assistant = null;
    renderWithProviders(row(event()));
    await choose("Quote");
    await vi.waitFor(() => expect(window.location.pathname).toBe("/login"));
    expect(new URLSearchParams(window.location.search).get("next")).toMatch(/^\/e\/nevent1/);
  });
});

it("is on a shared page's row too, where Top names no author", async () => {
  renderWithProviders(
    <SerpRow
      event={event({ content: "Night trams return\n\nhttps://example.com/trams" })}
      author={ana}
      query="tram"
      contentFirst
    />,
  );
  const row = screen.getByTestId(`serp-row-${"e".repeat(64)}`);
  expect(within(row).getByTestId("news-source")).toBeInTheDocument();
  expect(await choices()).toEqual(["Ask Brainstorm", "Reply", "Repost", "Quote", "Save"]);
});
