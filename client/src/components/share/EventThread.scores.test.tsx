// @vitest-environment jsdom
/** Comments arrive a few at a time; each commenter's personal score is asked for once. */
import { expect, it, vi } from "vitest";
import { act, render, waitFor } from "@testing-library/react";

const h = vi.hoisted(() => ({
  events: [] as unknown[],
  asked: [] as string[],
  answer: [] as (() => void)[],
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
    getUserOverview: (pk: string) => {
      h.asked.push(pk[0]);
      return new Promise((done) => h.answer.push(() => done({ data: { influence: 0.5 } })));
    },
  },
}));
vi.mock("@/components/share/EmbeddedNoteCard", () => ({ EmbeddedNoteCard: () => null }));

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

it("doesn't ask again for a score that is on its way", async () => {
  const thread = () => <EventThread eventId={ROOT} authorNpub="npub1x" relayHints={[]} />;
  h.events = [by("a", 1)];
  const view = render(thread());
  await waitFor(() => expect(h.asked).toEqual(["a"]));
  h.events = [by("a", 1), by("b", 2)];
  view.rerender(thread());
  await waitFor(() => expect(h.asked).toContain("b"));
  expect(h.asked).toEqual(["a", "b"]);
  await act(async () => h.answer.forEach((answer) => answer()));
  expect(h.asked).toEqual(["a", "b"]);
});
