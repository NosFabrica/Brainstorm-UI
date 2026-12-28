// @vitest-environment jsdom
/** A search result says how many answered it, on both kinds of row, and nothing where nobody has. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import type { NostrEvent } from "nostr-tools";
import { renderWithProviders } from "@/test/utils";

const h = vi.hoisted(() => ({ answers: vi.fn<(id: string, address?: string) => Promise<unknown[]>>() }));
vi.mock("@/services/replyCounts", () => ({ askAnswersTo: h.answers }));
vi.mock("@/hooks/useAuthorScores", () => ({ useAuthorScores: () => () => 0.7 }));
vi.mock("@/services/nostr", async () => ({ ...(await import("@/test/fakeNostr")).nostrReadDefaults }));
vi.mock("@/config/featureFlags", async (original) => {
  const real = await original<typeof import("@/config/featureFlags")>();
  return { ...real, FEATURES: { ...real.FEATURES, chatReplies: true, chatComments: true, chatQuotes: true } };
});

import { AllResultRow } from "./AllResultRow";
import { SerpRow } from "./SerpRow";

const POST = "e".repeat(64);
const post = (more: Partial<NostrEvent> = {}): NostrEvent => ({
  id: POST,
  kind: 1,
  pubkey: "a".repeat(64),
  tags: [],
  content: "The number 28 tram",
  created_at: 1_790_000_000,
  sig: "s",
  ...more,
});
const answers = (n: number, tag: string[]) =>
  Array.from({ length: n }, (_, i) =>
    post({ id: String(i).padStart(64, "0"), kind: tag[0] === "e" ? 1 : 1111, tags: [tag] }),
  );

beforeEach(() => void h.answers.mockReset().mockResolvedValue([]));

describe.each([
  ["a post's row", SerpRow, `serp-row-${POST}`],
  ["a row on All", AllResultRow, `all-row-${POST}`],
] as const)("%s", (_, Row, testId) => {
  it("says how many replied", async () => {
    h.answers.mockResolvedValue(answers(12, ["e", POST]));
    renderWithProviders(<Row event={post()} author={null} query="" />);
    const said = await within(screen.getByTestId(testId)).findByTestId("row-answers");
    expect(said).toHaveAccessibleName("12 replies");
    expect(said).toHaveTextContent(/^12$/);
  });

  it("says nothing where nobody has", async () => {
    renderWithProviders(<Row event={post()} author={null} query="" />);
    await waitFor(() => expect(h.answers).toHaveBeenCalled());
    expect(screen.queryByTestId("row-answers")).toBeNull();
  });

  it("calls them comments under an article", async () => {
    const address = `30023:${"a".repeat(64)}:trams`;
    h.answers.mockResolvedValue(answers(1, ["A", address]));
    renderWithProviders(<Row event={post({ kind: 30023, tags: [["d", "trams"]] })} author={null} query="" />);
    expect(await screen.findByTestId("row-answers")).toHaveAccessibleName("1 comment");
    expect(h.answers).toHaveBeenCalledWith(POST, address);
  });
});
