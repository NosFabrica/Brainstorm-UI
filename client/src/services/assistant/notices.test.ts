/** What the chat reads of a person's notifications: by the page's own rules of whose count. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NostrEvent } from "nostr-tools";

const h = vi.hoisted(() => ({
  notices: vi.fn(),
  theirs: vi.fn(),
  contacts: vi.fn(),
  scores: {} as Record<string, number | null>,
  seenAt: undefined as number | undefined,
}));
vi.mock("@/services/notices", () => ({ fetchNotices: h.notices }));
vi.mock("@/services/nostr", () => ({
  fetchEventsByAuthors: h.theirs,
  fetchProfileMap: async () => new Map([["a".repeat(64), { name: "Ana" }]]),
}));
vi.mock("@/services/socialActions", () => ({
  fetchContactList: h.contacts,
  fetchMuteList: async () => ({ tags: [["p", "e".repeat(64)]] }),
  getFollowedPubkeys: (e: { tags: string[][] } | null) => new Set((e?.tags ?? []).map((t) => t[1])),
  getMutedPubkeys: (e: { tags: string[][] } | null) => new Set((e?.tags ?? []).map((t) => t[1])),
}));
vi.mock("@/services/readerScores", async (actual) => ({
  ...(await actual<typeof import("@/services/readerScores")>()),
  readerTrustNow: () => ({ lookup: async (pk: string) => ({ influence: h.scores[pk] ?? null, flagged: false }) }),
}));
vi.mock("@/lib/noticePrefs", () => ({ readNoticePrefs: () => ({ device: false, seenAt: h.seenAt }) }));

import { readNotices } from "./notices";

const ME = "0".repeat(64);
const [ANA, VERIFIED, STRANGER, MUTED] = ["a", "b", "c", "e"].map((c) => c.repeat(64));
const mine = { id: "1".repeat(64), pubkey: ME, kind: 1, created_at: 1, content: "Trams?", tags: [], sig: "s" };
let n = 0;
const said = (pubkey: string, at: number, kind = 1, tags = [["e", mine.id, "", "root"]]): NostrEvent => ({
  id: (++n).toString(16).padStart(64, "d"),
  pubkey,
  kind,
  created_at: at,
  content: kind === 6 ? "" : "Yes",
  tags: [...tags, ["p", ME]],
  sig: "s",
});

beforeEach(() => {
  h.theirs.mockReset().mockResolvedValue([mine]);
  h.contacts.mockReset().mockResolvedValue({ tags: [["p", ANA]] });
  h.scores = { [VERIFIED]: 0.9, [STRANGER]: null };
  h.seenAt = undefined;
});

describe("reading notifications for the chat", () => {
  it("lists whom they follow and who is verified, counts the others, and never someone muted", async () => {
    h.notices.mockResolvedValue([said(ANA, 10), said(VERIFIED, 30), said(STRANGER, 40), said(MUTED, 50)]);
    const read = await readNotices(ME, { limit: 10, answersOnly: false });
    expect(read.shown.map((s) => s.row.event.pubkey)).toEqual([VERIFIED, ANA]);
    expect(read.others).toBe(1);
    expect(read.shown[1]).toMatchObject({ who: ["Ana"], about: { content: "Trams?" }, row: { what: "reply" } });
  });

  it("leaves reposts out when only answers are asked for, and says how many more there are", async () => {
    h.notices.mockResolvedValue([
      said(ANA, 10),
      said(ANA, 20),
      said(ANA, 30, 6, [["e", mine.id, "", ME]]),
      said(ANA, 40),
    ]);
    const read = await readNotices(ME, { limit: 2, answersOnly: true });
    expect(read.shown.map((s) => s.row.at)).toEqual([40, 20]);
    expect(read.more).toBe(1);
  });

  it("marks what came since they last looked, and nothing on a device that never has", async () => {
    h.notices.mockResolvedValue([said(ANA, 10), said(ANA, 30)]);
    expect((await readNotices(ME, { limit: 9, answersOnly: false })).shown.map((s) => s.fresh)).toEqual([false, false]);
    h.seenAt = 20;
    expect((await readNotices(ME, { limit: 9, answersOnly: false })).shown.map((s) => s.fresh)).toEqual([true, false]);
  });
});
