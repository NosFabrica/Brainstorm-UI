// @vitest-environment jsdom
/** Comments arrive a few at a time; each commenter's personal score is asked for once, all of them in one call. */
import { beforeEach, expect, it, vi } from "vitest";
import { act, render, waitFor } from "@testing-library/react";

const h = vi.hoisted(() => ({
  events: [] as unknown[],
  mine: vi.fn(),
  house: vi.fn(),
}));
const PROFILES = new Map();
vi.mock("@/hooks/useHasSession", () => ({ useHasSession: () => true }));
vi.mock("@/hooks/useActiveAccountDisplay", () => ({ useActiveAccountDisplay: () => null }));
vi.mock("@/hooks/useVerifiedNoFollows", () => ({ useVerifiedNoFollows: () => "unknown" }));
vi.mock("@/hooks/useCanSearchMywot", () => ({ useCanSearchMywot: () => ({ canUseMywot: true }) }));
vi.mock("@/hooks/useActivePerspective", () => ({ useActivePerspective: () => ["mywot", () => {}] }));
vi.mock("@/hooks/useLiveProfile", () => ({ useLiveProfiles: () => PROFILES }));
vi.mock("@/hooks/useThreadReplies", () => ({
  useThreadReplies: () => ({ replies: h.events, loading: false, settled: false }),
}));
vi.mock("@/services/trustAnchor", () => ({ triggerScoringAndAnchor: vi.fn() }));
vi.mock("@/services/api", () => ({
  apiClient: {
    getMyTrustSignals: h.mine,
    getTrustSignals: h.house,
  },
}));
vi.mock("@/components/share/EmbeddedNoteCard", () => ({ EmbeddedNoteCard: () => null }));

import { __resetReaderScores, refreshReaderScores } from "@/services/readerScores";
import { accountChanged } from "@/lib/accountScoped";
import { EventThread } from "./EventThread";

const ROOT = "e".repeat(64);
const by = (who: string, at: number) => ({
  id: `r${at}`,
  kind: 1,
  pubkey: who.repeat(64),
  created_at: at,
  content: "",
  tags: [["e", ROOT]],
});

const thread = () => <EventThread eventId={ROOT} authorNpub="npub1x" relayHints={[]} />;
const asked = () => h.mine.mock.calls.map((call) => (call[0] as string[]).map((pk) => pk[0]).join(""));
const answers: (() => void)[] = [];
const answerAll = () => act(async () => answers.splice(0).forEach((answer) => answer()));

beforeEach(() => {
  __resetReaderScores();
  answers.length = 0;
  h.house.mockReset();
  h.mine
    .mockReset()
    .mockImplementation(
      (who: string[]) =>
        new Promise((done) =>
          answers.push(() => done(new Map(who.map((pk) => [pk, { influence: 0.5, flagged: false }])))),
        ),
    );
});

it("asks for every commenter in one call, and for a late one alone", async () => {
  h.events = [by("a", 1), by("c", 2), by("a", 3)];
  const view = render(thread());
  await waitFor(() => expect(asked()).toEqual(["ac"]));
  // The first are still on their way: not asked for again.
  h.events = [...h.events, by("b", 4)];
  view.rerender(thread());
  await waitFor(() => expect(asked()).toEqual(["ac", "b"]));
  await answerAll();
  expect(asked()).toEqual(["ac", "b"]);
  expect(h.house).not.toHaveBeenCalled();
});

it("asks nothing on coming back to the thread", async () => {
  h.events = [by("a", 1)];
  const first = render(thread());
  await waitFor(() => expect(asked()).toEqual(["a"]));
  await answerAll();
  first.unmount();
  render(thread());
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(asked()).toEqual(["a"]);
});

it("asks again once the scores were recalculated, and for another account", async () => {
  h.events = [by("a", 1)];
  render(thread());
  await waitFor(() => expect(asked()).toEqual(["a"]));
  await answerAll();
  act(() => refreshReaderScores());
  await waitFor(() => expect(asked()).toEqual(["a", "a"]));
  await answerAll();
  act(() => accountChanged());
  await waitFor(() => expect(asked()).toEqual(["a", "a", "a"]));
});

it("asks again later for scores the server failed to give", async () => {
  h.mine.mockResolvedValueOnce(null);
  h.events = [by("a", 1)];
  const view = render(thread());
  await waitFor(() => expect(asked()).toEqual(["a"]));
  await act(async () => {});
  h.events = [by("a", 1), by("b", 2)];
  view.rerender(thread());
  await waitFor(() => expect(asked()).toEqual(["a", "ab"]));
});
