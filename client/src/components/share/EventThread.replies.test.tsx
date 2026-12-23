// @vitest-environment jsdom
/** Which comments were answered: said under each, with who by, and the way to read them. */
import { describe, expect, it, vi } from "vitest";
import { screen, within } from "@testing-library/react";
import { renderWithProviders } from "@/test/utils";

const relay = vi.hoisted(() => ({ thread: [] as unknown[], under: [] as unknown[], asked: [] as string[] }));

vi.mock("@/hooks/useHasSession", () => ({ useHasSession: () => true }));
vi.mock("@/hooks/useActiveAccountDisplay", () => ({ useActiveAccountDisplay: () => null }));
vi.mock("@/hooks/useVerifiedNoFollows", () => ({ useVerifiedNoFollows: () => "unknown" }));
vi.mock("@/hooks/useCanSearchMywot", () => ({ useCanSearchMywot: () => ({ canUseMywot: false }) }));
vi.mock("@/hooks/useActivePerspective", () => ({ useActivePerspective: () => ["house", () => {}] }));
vi.mock("@/hooks/useLiveProfile", () => ({
  useLiveProfiles: (pubkeys: string[]) => new Map(pubkeys.map((pk) => [pk, { name: `name-${pk[0]}` }])),
}));
vi.mock("@/hooks/useStoreEvents", () => ({
  useStoreEvents: (key: string | null) => {
    if (key) relay.asked.push(key);
    if (key?.startsWith("thread-replies")) return { events: relay.thread, loading: false };
    if (key?.startsWith("thread-under")) return { events: relay.under, loading: false };
    return { events: [], loading: false };
  },
}));
vi.mock("@/services/trustAnchor", () => ({ triggerScoringAndAnchor: vi.fn() }));
vi.mock("@/services/trustSignals", async (original) => ({
  ...(await original<typeof import("@/services/trustSignals")>()),
  lookupTrustSignals: async () => ({ influence: 0.9 }),
}));

import { EventThread } from "./EventThread";

const ROOT = "e".repeat(64);
const id = (n: number) => String(n).repeat(64);
const says = (n: number, by: string, tags: string[][], kind = 1) => ({
  id: id(n),
  kind,
  pubkey: by.repeat(64),
  created_at: n,
  content: `comment ${n}`,
  tags,
});
const toRoot = ["e", ROOT, "", "root"];
const show = () => renderWithProviders(<EventThread eventId={ROOT} authorNpub="npub1x" relayHints={[]} />);
const row = (n: number) =>
  screen.getAllByTestId("thread-comment").find((el) => el.textContent?.includes(`comment ${n}`))!;
const under = (n: number) => within(row(n)).queryByTestId("comment-replies");

describe("a comment that was answered", () => {
  it("says how many replies it has, and leads to them", () => {
    relay.thread = [says(1, "a", [toRoot]), says(2, "b", [toRoot, ["e", id(1), "", "reply"]])];
    relay.under = [];
    show();
    expect(under(1)).toHaveTextContent("1 reply");
    expect(under(1)).toHaveAttribute("href", expect.stringMatching(/^\/e\/nevent1/));
  });

  it("says nothing of one nobody answered", () => {
    relay.thread = [says(1, "a", [toRoot])];
    relay.under = [];
    show();
    expect(under(1)).toBeNull();
  });

  it("counts those that name only the comment, which the post's own thread never brings", () => {
    relay.thread = [says(1, "a", [toRoot]), says(2, "b", [toRoot, ["e", id(1), "", "reply"]])];
    relay.under = [says(2, "b", [toRoot, ["e", id(1), "", "reply"]]), says(3, "c", [["e", id(1), "", "root"]])];
    show();
    expect(under(1)).toHaveTextContent("2 replies");
  });

  it("counts comments on a comment, as an article's are", () => {
    relay.thread = [
      says(
        1,
        "a",
        [
          ["E", ROOT],
          ["e", ROOT],
        ],
        1111,
      ),
      says(
        2,
        "b",
        [
          ["E", ROOT],
          ["e", id(1)],
        ],
        1111,
      ),
    ];
    relay.under = [];
    show();
    expect(under(1)).toHaveTextContent("1 reply");
  });

  it("names who answered, once each", () => {
    relay.thread = [says(1, "a", [toRoot])];
    relay.under = [2, 3, 4].map((n) => says(n, n === 4 ? "c" : "b", [["e", id(1), "", "reply"]]));
    show();
    expect(under(1)).toHaveAccessibleName("3 replies to name-a, from name-b and name-c");
    expect(within(under(1)!).getAllByTestId("comment-replies-face")).toHaveLength(2);
  });
});
