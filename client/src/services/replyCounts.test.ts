/** Who answered the posts on a page of cards: one ask for all of them, each given its own answers. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NostrEvent } from "nostr-tools";

const h = vi.hoisted(() => ({
  relays: vi.fn<(relays: string[], filters: Record<string, unknown>[], ms?: number) => Promise<unknown[]>>(),
  index: vi.fn<(filters: Record<string, unknown>[], ms?: number) => Promise<unknown[]>>(),
}));
vi.unmock("@/services/replyCounts");
vi.mock("@/lib/relayRequest", () => ({ requestAll: h.relays }));
vi.mock("@/services/nostr", () => ({ fetchFromSearchRelayByFilters: h.index }));

import { askAnswersTo, ASKED_AT_ONCE } from "./replyCounts";

const POST = "a".repeat(64);
const OTHER = "b".repeat(64);
const ARTICLE = "c".repeat(64);
const COORD = `30023:${"d".repeat(64)}:trams`;
const answer = (id: string, tags: string[][], kind = 1) =>
  ({ id, kind, tags, pubkey: "e".repeat(64), created_at: 1, content: "yes", sig: "" }) as NostrEvent;
const ids = (events: NostrEvent[]) => events.map((e) => e.id).sort();

beforeEach(() => {
  h.relays.mockReset().mockResolvedValue([]);
  h.index.mockReset().mockResolvedValue([]);
});

describe("asking who answered the posts on a page", () => {
  it("asks for all of them together, and gives each its own", async () => {
    h.index.mockResolvedValue([
      answer("1", [["e", POST]]),
      answer("2", [["e", OTHER]]),
      answer("3", [
        ["e", POST],
        ["e", OTHER],
      ]),
    ]);
    const [post, other] = await Promise.all([askAnswersTo(POST), askAnswersTo(OTHER)]);
    expect(ids(post)).toEqual(["1", "3"]);
    expect(ids(other)).toEqual(["2", "3"]);
    expect(h.index).toHaveBeenCalledTimes(1);
  });

  it("finds an article's comments, which name its address, and those further down a conversation", async () => {
    h.index.mockResolvedValue([
      answer("1", [["A", COORD]], 1111),
      answer("2", [["a", COORD]], 1111),
      answer(
        "3",
        [
          ["E", POST],
          ["e", "9".repeat(64)],
        ],
        1111,
      ),
    ]);
    const [article, post] = await Promise.all([askAnswersTo(ARTICLE, COORD), askAnswersTo(POST)]);
    expect(ids(article)).toEqual(["1", "2"]);
    expect(ids(post)).toEqual(["3"]);
    const asked = JSON.stringify(h.index.mock.calls[0][0]);
    expect(asked).toContain(`"#A":["${COORD}"]`);
    expect(asked).toContain(`"#E":["${ARTICLE}","${POST}"]`);
  });

  it("asks about a long page in parts", async () => {
    const posts = Array.from({ length: ASKED_AT_ONCE + 1 }, (_, i) => String(i).padStart(64, "0"));
    await Promise.all(posts.map((id) => askAnswersTo(id)));
    expect(h.index).toHaveBeenCalledTimes(2);
  });

  it("has what one source knew when the other fails", async () => {
    h.relays.mockRejectedValue(new Error("down"));
    h.index.mockResolvedValue([answer("1", [["e", POST]])]);
    expect(ids(await askAnswersTo(POST))).toEqual(["1"]);
  });
});
