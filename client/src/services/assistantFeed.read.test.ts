/**
 * Reading the feed (services/assistantFeed `readFeed`): a follow list nobody answered for is not
 * "they follow no one".
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ contacts: vi.fn(), probe: vi.fn(), events: vi.fn() }));
vi.mock("@/services/socialActions", () => ({
  fetchContactList: h.contacts,
  fetchMuteList: async () => null,
  getFollowedPubkeys: (e: { tags: string[][] } | null) => new Set((e?.tags ?? []).map((t) => t[1])),
  getMutedPubkeys: () => new Set<string>(),
}));
vi.mock("@/lib/replaceableDraft", () => ({ probeReplaceable: h.probe }));
vi.mock("@/services/nostr", () => ({ fetchEventsByAuthors: h.events, fetchProfileMap: async () => new Map() }));

import { readFeed } from "./assistantFeed";

const ME = "a".repeat(64);

beforeEach(() => {
  vi.clearAllMocks();
  h.contacts.mockResolvedValue(null);
  h.events.mockResolvedValue([]);
});

describe("reading the feed", () => {
  it("says the follow list couldn't be read when no relay answered for it", async () => {
    h.probe.mockResolvedValue({ event: undefined, provenAbsent: false });
    await expect(readFeed(ME, { limit: 10 })).rejects.toThrow(/couldn't be read/);
  });

  it("says they follow no one only when the relays say there is no list", async () => {
    h.probe.mockResolvedValue({ event: undefined, provenAbsent: true });
    await expect(readFeed(ME, { limit: 10 })).resolves.toEqual({ notes: [], follows: 0 });
  });

  it("reads the follows of a list the probe found", async () => {
    h.probe.mockResolvedValue({ event: { tags: [["p", "b".repeat(64)]] }, provenAbsent: false });
    await expect(readFeed(ME, { limit: 10 })).resolves.toEqual({ notes: [], follows: 1 });
    expect(h.events).toHaveBeenCalledWith(["b".repeat(64)], expect.objectContaining({ kinds: [1] }));
  });
});
