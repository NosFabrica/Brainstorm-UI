// @vitest-environment jsdom
/** Comments under the ones they answer: how far in, what is folded away, and what the filter leaves. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "@/test/utils";

const relay = vi.hoisted(() => ({ thread: [] as unknown[], under: [] as unknown[], session: true }));

vi.mock("@/hooks/useHasSession", () => ({ useHasSession: () => relay.session }));
vi.mock("@/hooks/useActiveAccountDisplay", () => ({ useActiveAccountDisplay: () => null }));
vi.mock("@/hooks/useVerifiedNoFollows", () => ({ useVerifiedNoFollows: () => "unknown" }));
vi.mock("@/hooks/useCanSearchMywot", () => ({ useCanSearchMywot: () => ({ canUseMywot: false }) }));
vi.mock("@/hooks/useActivePerspective", () => ({ useActivePerspective: () => ["house", () => {}] }));
vi.mock("@/hooks/useLiveProfile", () => ({
  useLiveProfiles: (pubkeys: string[]) => new Map(pubkeys.map((pk) => [pk, { name: `name-${pk[0]}` }])),
}));
vi.mock("@/hooks/useStoreEvents", () => ({
  useStoreEvents: (key: string | null) => {
    if (key?.startsWith("thread-replies")) return { events: relay.thread, loading: false, settled: true };
    if (key?.startsWith("thread-under")) return { events: relay.under, loading: false, settled: true };
    return { events: [], loading: false, settled: true };
  },
}));
vi.mock("@/services/trustAnchor", () => ({ triggerScoringAndAnchor: vi.fn() }));
vi.mock("@/services/api", async (original) => {
  const api = await original<typeof import("@/services/api")>();
  const getTrustSignals = async (people: string[]) =>
    new Map(people.map((pk) => [pk, { influence: pk.startsWith("f") ? 0.001 : 0.9, flagged: false }]));
  return { ...api, apiClient: { ...api.apiClient, getTrustSignals } };
});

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
/** Drawn, and its commenters' scores in. */
const show = async () => {
  renderWithProviders(<EventThread eventId={ROOT} authorNpub="npub1x" relayHints={[]} />);
  await waitFor(() => expect(screen.queryByText(/Scoring commenters/)).toBeNull());
};
const reply = (n: number, by: string, to: number) => says(n, by, [toRoot, ["e", id(to), "", "reply"]]);
/** The comments drawn, in order, each with how many lines it sits behind. */
const drawn = () =>
  screen.getAllByTestId(/^thread-comment(-hidden)?$/).map((el) => {
    let deep = 0;
    for (let at = el.parentElement; at; at = at.parentElement) if (at.dataset.testid === "thread-replies") deep++;
    return `${deep}:${el.textContent?.match(/comment (\d)/)?.[1] ?? "hidden"}`;
  });

beforeEach(() => {
  relay.session = true;
  relay.thread = [];
  relay.under = [];
});

describe("a conversation's replies", () => {
  it("keeps a back-and-forth at one indent, apart from the comments around it", async () => {
    relay.thread = [
      says(1, "a", [toRoot]),
      says(2, "c", [toRoot]),
      reply(3, "b", 1),
      reply(4, "a", 3),
      reply(5, "b", 4),
    ];
    await show();
    expect(drawn()).toEqual(["0:1", "1:3", "1:4", "1:5", "0:2"]);
    expect(screen.getAllByTestId("thread-joined")).toHaveLength(2);
  });

  it("goes further in where it branches", async () => {
    relay.thread = [says(1, "a", [toRoot]), reply(2, "b", 1), reply(3, "c", 1), reply(4, "a", 2)];
    await show();
    expect(drawn()).toEqual(["0:1", "1:2", "2:4", "1:3"]);
    expect(screen.queryByTestId("thread-joined")).toBeNull();
  });

  it("nests what names only the comment, and comments on a comment, as an article's are", async () => {
    const on = (e: string) => [
      ["E", ROOT],
      ["e", e],
    ];
    relay.thread = [says(1, "a", on(ROOT), 1111), says(2, "b", on(id(1)), 1111)];
    relay.under = [says(3, "c", [["e", id(2), "", "root"]])];
    await show();
    expect(drawn()).toEqual(["0:1", "1:2", "1:3"]);
    expect(screen.getByText("(3)")).toBeInTheDocument();
  });

  it("past the deepest indent, leads to the comment's own page", async () => {
    relay.thread = [
      says(1, "a", [toRoot]),
      ...[reply(2, "b", 1), reply(3, "b", 1), reply(4, "b", 2), reply(5, "b", 2)],
      ...[reply(6, "b", 4), reply(7, "b", 4), reply(8, "c", 6), reply(9, "b", 8)],
    ];
    await show();
    expect(drawn()).toEqual(["0:1", "1:2", "2:4", "3:6", "3:7", "2:5", "1:3"]);
    const on = screen.getByRole("link", { name: "Continue this thread: 2 replies to name-b, from name-c and name-b" });
    expect(on).toHaveAttribute("href", expect.stringMatching(/^\/e\/nevent1/));
  });

  it("shows the first few of many, and the rest when asked", async () => {
    relay.thread = [says(1, "a", [toRoot]), ...[2, 3, 4, 5, 6].map((n) => reply(n, "b", 1)), reply(7, "c", 6)];
    await show();
    expect(drawn()).toEqual(["0:1", "1:2", "1:3", "1:4"]);
    await userEvent.click(screen.getByRole("button", { name: "Show 3 more replies" }));
    expect(drawn()).toEqual(["0:1", "1:2", "1:3", "1:4", "1:5", "1:6", "2:7"]);
  });

  it("counts all that a long back-and-forth leaves out", async () => {
    relay.thread = [says(1, "a", [toRoot]), ...[2, 3, 4, 5, 6, 7].map((n) => reply(n, "b", n - 1))];
    await show();
    expect(drawn()).toEqual(["0:1", "1:2", "1:3", "1:4"]);
    expect(screen.getByRole("button", { name: "Show 3 more replies" })).toBeInTheDocument();
  });

  it("folds a branch by its line, and opens it again", async () => {
    relay.thread = [says(1, "a", [toRoot]), reply(2, "b", 1), reply(3, "c", 2)];
    await show();
    await userEvent.click(screen.getByRole("button", { name: "Hide replies to name-a" }));
    expect(drawn()).toEqual(["0:1"]);
    expect(screen.getByTestId("comment-replies")).toHaveFocus();
    await userEvent.click(screen.getByRole("button", { name: "Show 2 replies to name-a, from name-b and name-c" }));
    expect(drawn()).toEqual(["0:1", "1:2", "1:3"]);
    expect(screen.getByTestId("thread-fold")).toHaveFocus();
  });

  it("says so where the comment answered couldn't be found", async () => {
    relay.thread = [says(1, "a", [toRoot]), reply(2, "b", 9)];
    await show();
    expect(drawn()).toEqual(["0:1", "0:2"]);
    expect(screen.getAllByTestId("thread-comment-lost")).toHaveLength(1);
  });

  it("filtered, keeps the place of a hidden comment only where something under it stays", async () => {
    relay.thread = [says(1, "f", [toRoot]), reply(2, "a", 1), says(3, "f", [toRoot]), reply(4, "f", 3)];
    await show();
    expect(drawn()).toEqual(["0:hidden", "1:2"]);
    expect(screen.getByTestId("thread-filter-status")).toHaveTextContent("3 comments hidden");
    const choices = within(screen.getByTestId("thread-trust-filter")).getAllByRole("button");
    expect(choices.map((b) => b.textContent)).toEqual(["Curated", "All"]);
    await userEvent.click(screen.getByTestId("thread-filter-all"));
    expect(drawn()).toEqual(["0:1", "1:2", "0:3", "1:4"]);
    expect(screen.queryByTestId("thread-filter-status")).toBeNull();
  });

  it("signed out, shows the first five as they are read", async () => {
    relay.session = false;
    relay.thread = [
      ...[says(1, "a", [toRoot]), says(2, "c", [toRoot]), says(3, "c", [toRoot])],
      ...[reply(4, "b", 1), reply(5, "a", 4), reply(6, "b", 5)],
    ];
    await show();
    expect(drawn()).toEqual(["0:1", "1:4", "1:5", "1:6", "0:2"]);
    expect(within(screen.getByTestId("thread-gate")).getByText(/all 6 comments/)).toBeInTheDocument();
  });

  it("signed out, leaves unverified people out of the first five, and out of what is behind the gate", async () => {
    relay.session = false;
    relay.thread = [...[1, 2, 3].map((n) => says(n, "f", [toRoot])), reply(4, "a", 3), says(5, "b", [toRoot])];
    await show();
    expect(drawn()).toEqual(["0:hidden", "1:4", "0:5"]);
    expect(screen.queryByTestId("thread-gate")).toBeNull();
    await userEvent.click(screen.getByTestId("thread-filter-all"));
    expect(drawn()).toEqual(["0:1", "0:2", "0:3", "1:4", "0:5"]);
  });
});
