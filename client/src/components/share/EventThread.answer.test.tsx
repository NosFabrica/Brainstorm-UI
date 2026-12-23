/** The conversation under a post, joined where it is read: the first word invited, and any comment answered. */
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { finalizeEvent, generateSecretKey, getPublicKey, type NostrEvent } from "nostr-tools";

const h = vi.hoisted(() => ({
  session: true,
  me: "",
  found: [] as unknown[],
  assistant: null as { open: (say: unknown) => void } | null,
  publish: vi.fn<(post: { text: string }) => Promise<unknown>>(),
}));
vi.mock("@/hooks/useHasSession", () => ({ useHasSession: () => h.session }));
vi.mock("@/services/saves", async (original) => ({
  ...(await original<typeof import("@/services/saves")>()),
  lookAtSaves: async () => {},
}));
vi.mock("@/hooks/useActiveAccountDisplay", () => ({
  useActiveAccountDisplay: () => (h.session ? { pubkey: h.me, displayName: "Reader" } : null),
}));
vi.mock("@/hooks/useVerifiedNoFollows", () => ({ useVerifiedNoFollows: () => "unknown" }));
vi.mock("@/hooks/useCanSearchMywot", () => ({ useCanSearchMywot: () => ({ canUseMywot: false }) }));
vi.mock("@/hooks/useActivePerspective", () => ({ useActivePerspective: () => ["house", () => {}] }));
vi.mock("@/services/trustAnchor", () => ({ triggerScoringAndAnchor: vi.fn() }));
vi.mock("@/services/trustSignals", async (original) => ({
  ...(await original<typeof import("@/services/trustSignals")>()),
  lookupTrustSignals: async () => ({ influence: 0.01 }),
}));
vi.mock("@/services/api", () => ({
  apiClient: new Proxy({}, { get: (_target, name) => async () => (name === "getTrustSignals" ? new Map() : null) }),
}));
vi.mock("@/services/nostr", async () => ({
  ...(await import("@/test/fakeNostr")).nostrReadDefaults,
  fetchEventsByFilter: async () => [],
  fetchFromSearchRelayByFilters: async () => [],
  fetchProfileMap: async () => new Map(),
}));
vi.mock("@/services/search", async (original) => ({
  ...(await original<typeof import("@/services/search")>()),
  fetchCommentsByAddress: async () => h.found,
}));
vi.mock("@/services/notes", () => ({ publishNote: h.publish, deletePost: vi.fn() }));
vi.mock("@/hooks/useAssistant", () => ({ useAssistant: () => h.assistant }));
vi.mock("@/config/featureFlags", async (original) => {
  const real = await original<typeof import("@/config/featureFlags")>();
  return { ...real, FEATURES: { ...real.FEATURES, chatReplies: true, chatComments: true, chatQuotes: true } };
});

import { EventThread } from "./EventThread";
import { addSaid, closeAnswer, forgetSaid, openAnswer, wantAnswer } from "@/lib/answerBox";

// The store takes in only what is really signed: the reader's own is, by a key made here.
const key = generateSecretKey();
const ME = (h.me = getPublicKey(key));
const post = (id: string, content: string, more: Partial<NostrEvent> = {}): NostrEvent => ({
  id: id.repeat(64),
  pubkey: "a".repeat(64),
  kind: 1,
  created_at: 1_700_000_000,
  content,
  tags: [],
  sig: "s",
  ...more,
});
const ROOT = post("e", "Does the 28 run late?");
const onRoot = [["e", ROOT.id, "", "root"]];

const show = (answer = true) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <EventThread
        eventId={ROOT.id}
        authorNpub="npub1x"
        relayHints={[]}
        answer={answer ? { event: ROOT, author: "Ana" } : undefined}
      />
    </QueryClientProvider>,
  );

beforeEach(() => {
  localStorage.clear();
  h.session = true;
  h.found = [];
  h.assistant = null;
  h.publish.mockReset();
  act(() => {
    closeAnswer();
    forgetSaid();
  });
});

// The box is fetched when it is wanted, which on a busy machine can take longer than a test waits.
beforeAll(async () => void (await import("@/components/share/answer/AnswerOpen")));

describe("joining the conversation", () => {
  it("asks the chat about any comment, from its ⋯, once the menu has gone", async () => {
    const open = vi.fn();
    h.assistant = { open };
    h.found = [post("c", "Until one.", { pubkey: "c".repeat(64), tags: onRoot })];
    show();
    const comment = await screen.findByTestId("thread-comment");
    await userEvent.click(within(comment).getByRole("button", { name: "More actions" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Ask Brainstorm" }));
    await vi.waitFor(() => expect(open).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole("menu")).toBeNull();
    expect(open.mock.calls[0][0]).toMatchObject({
      about: { kind: "post", on: { event: { id: "c".repeat(64) }, author: expect.any(String) } },
    });
  });

  it("gives a comment no ⋯ where the reader has no chat to ask", async () => {
    h.found = [post("c", "Until one.", { pubkey: "c".repeat(64), tags: onRoot })];
    show();
    const comment = await screen.findByTestId("thread-comment");
    expect(within(comment).queryByRole("button", { name: "More actions" })).toBeNull();
  });

  it("invites the first reply where there are none", async () => {
    show();
    expect(await screen.findByRole("button", { name: "Be the first to reply" })).toBeInTheDocument();
    expect(screen.queryByText(/Comments/)).toBeNull();
  });

  it("invites it signed out, too", async () => {
    h.session = false;
    show();
    expect(await screen.findByRole("button", { name: "Be the first to reply" })).toBeInTheDocument();
  });

  it("draws nothing for a page that has nothing to answer", async () => {
    const { container } = show(false);
    await vi.waitFor(() => expect(container).toBeEmptyDOMElement());
  });

  it("answers a comment from under it, and shows the answer there, once", async () => {
    const comment = post("c", "Until one.", { pubkey: "c".repeat(64), tags: onRoot });
    h.found = [comment];
    const mine = finalizeEvent(
      { kind: 1, created_at: 1_700_000_100, content: "Thanks!", tags: [...onRoot, ["e", comment.id, "", "reply"]] },
      key,
    );
    h.publish.mockImplementation(async () => {
      const { eventStore } = await import("@/lib/eventStore");
      eventStore.add(mine);
      return mine;
    });
    show();
    const row = await screen.findByTestId("thread-comment");
    await userEvent.click(within(row).getByRole("button", { name: /^Reply to/ }));
    await userEvent.type(await screen.findByRole("textbox"), "Thanks!");
    await userEvent.click(screen.getByRole("button", { name: "Publish" }));
    expect(h.publish).toHaveBeenCalledWith(
      expect.objectContaining({
        answers: expect.objectContaining({ event: expect.objectContaining({ id: comment.id }) }),
      }),
    );
    await screen.findByTestId("answer-said");
    expect(screen.getAllByText("Thanks!")).toHaveLength(1);
    expect(screen.getByText("(2)")).toBeInTheDocument();
  });

  it("shows a thread just published under what it answers, each post once", async () => {
    const say = (content: string, at: number, tags: string[][]) =>
      finalizeEvent({ kind: 1, created_at: 1_700_000_100 + at, content, tags }, key);
    const one = say("First of mine", 0, onRoot);
    const two = say("Second of mine", 1, [...onRoot, ["e", one.id, "", "reply"]]);
    h.found = [post("c", "Until one.", { pubkey: "c".repeat(64), tags: onRoot }), one, two];
    addSaid({ on: ROOT.id, as: "reply", event: one, thread: [one, two] });
    show();
    await screen.findByText("Until one.");
    expect(screen.getAllByText("First of mine")).toHaveLength(1);
    expect(screen.getAllByText("Second of mine")).toHaveLength(1);
    expect(screen.getByTestId("answer-said")).toHaveTextContent("Second of mine");
  });

  it("never hides the reader's own words behind their trust filter", async () => {
    h.found = [
      post("c", "Until one.", { pubkey: "c".repeat(64), tags: onRoot }),
      post("d", "Mine from before", { pubkey: ME, tags: onRoot }),
    ];
    show();
    await screen.findByText("Until one.");
    await userEvent.click(screen.getByTestId(/thread-filter-high|thread-filter-verified/));
    await vi.waitFor(() => expect(screen.queryByText("Until one.")).toBeNull());
    expect(screen.getByText("Mine from before")).toBeInTheDocument();
  });

  it("keeps what the reader just wrote, and what it answers, when they filter", async () => {
    const comment = post("c", "Until one.", { pubkey: "c".repeat(64), tags: onRoot });
    h.found = [comment, post("d", "Another", { pubkey: "d".repeat(64), tags: onRoot })];
    const tags = [...onRoot, ["e", comment.id, "", "reply"]];
    const mine = finalizeEvent({ kind: 1, created_at: 1_700_000_200, content: "Just said", tags }, key);
    addSaid({ on: comment.id, as: "reply", event: mine });
    show();
    await screen.findByText("Just said");
    await userEvent.click(screen.getByTestId(/thread-filter-high|thread-filter-verified/));
    await vi.waitFor(() => expect(screen.queryByText("Another")).toBeNull());
    expect(screen.getByText("Just said")).toBeInTheDocument();
    expect(screen.getByText("Until one.")).toBeInTheDocument();
  });

  const answers = (n: number) =>
    Array.from({ length: n }, (_, i) =>
      post(String(i + 1), `Answer ${i + 1}`, {
        created_at: 1_700_000_001 + i,
        tags: [...onRoot, ["e", "c".repeat(64), "", "reply"]],
      }),
    );

  it("leaves the box open under a comment that more replies would fold away", async () => {
    h.found = [post("c", "Until one.", { tags: onRoot }), ...answers(4)];
    show();
    await screen.findByText("Answer 4");
    act(() => openAnswer("4".repeat(64), "reply"));
    await screen.findByRole("textbox");
    const { eventStore } = await import("@/lib/eventStore");
    const tags = [...onRoot, ["e", "c".repeat(64), "", "reply"]];
    act(() => void eventStore.add(finalizeEvent({ kind: 1, created_at: 1_700_000_300, content: "Late", tags }, key)));
    await screen.findByText("(6)");
    expect(screen.getByRole("textbox")).toBeInTheDocument();
  });

  it("opens the box pressed before signing in, though its comment would be folded away", async () => {
    h.found = [post("c", "Until one.", { tags: onRoot }), ...answers(6)];
    wantAnswer("4".repeat(64), "reply");
    show();
    expect(await screen.findByRole("textbox")).toBeInTheDocument();
  });
});
