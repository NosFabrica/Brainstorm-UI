// @vitest-environment jsdom
/**
 * Going to an event, on Nostr. Benjamin: "I don't want this to go to Google
 * — keep it Nostr." A NIP-52 RSVP (kind 31925) under the reader's own key:
 * addressable, naming the event's coordinate and id, status accepted. Other
 * clients understand it, and it is how Brainstorm remembers you're going.
 * Withdrawal is the same NIP-09 delete the vouch uses.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Observable, Subject } from "rxjs";
import type { NostrEvent } from "nostr-tools";

const ME = "e".repeat(64);
const HOST = "f".repeat(64);
let account: { pubkey: string } | undefined = { pubkey: ME };
const signAsMock = vi.fn(async (_acct: unknown, template: Record<string, unknown>) => ({
  ...template,
  id: "signed-id",
  pubkey: ME,
  sig: "sig",
  created_at: 1,
}));
// The relay HINT this publish stamps on its tags comes from a NIP-65 lookup.
// These cases are about the event's shape, so the lookup answers "nothing"
// rather than opening a real socket.
vi.mock("@/lib/loaders", () => ({
  addressLoader: () => ({ subscribe: () => ({ unsubscribe: () => {} }) }),
  idLoader: () => ({ subscribe: () => ({ unsubscribe: () => {} }) }),
  loadReplaceable: async () => undefined,
}));
vi.mock("@/accounts/signing", () => ({
  activeAccount: () => account,
  signAs: (acct: unknown, template: Record<string, unknown>) => signAsMock(acct, template),
  signingFailure: (e: unknown) => ({ success: false, error: e instanceof Error ? e.message : "Signing failed" }),
}));
const publishMock = vi.fn(async () => ({ success: true }));
vi.mock("@/services/nostr", () => ({ publishToRelays: (...a: unknown[]) => publishMock(...(a as [])) }));
let searchSubject: Subject<{ type: string; event?: NostrEvent }> | null = null;
const searchReqMock = vi.fn((_filter: unknown) => {
  searchSubject = new Subject();
  return new Observable((subscriber) => {
    const inner = searchSubject!.subscribe(subscriber);
    return () => inner.unsubscribe();
  });
});
vi.mock("@/lib/searchRelay", () => ({ searchRelay: () => ({ req: (f: unknown) => searchReqMock(f) }) }));

import { __resetRsvpCache, fetchMyRsvp, fetchMyRsvps, publishRsvp, rememberMyRsvp, withdrawRsvp } from "./rsvp";
import { eventStore } from "@/lib/eventStore";

/** What the store answers an add with: the event, kept, unless a case says otherwise. */
const storeAdd = vi.fn((e: NostrEvent): NostrEvent | null => e);

const meetup = {
  id: "1".repeat(64),
  kind: 31923,
  pubkey: HOST,
  created_at: 1_760_000_000,
  content: "",
  sig: "",
  tags: [
    ["d", "north-chicago-sep"],
    ["title", "North Chicago Bitcoin Meetup"],
    ["start", "1760400000"],
  ],
};

beforeEach(() => {
  vi.clearAllMocks();
  __resetRsvpCache();
  account = { pubkey: ME };
  publishMock.mockResolvedValue({ success: true });
  searchSubject = null;
});

describe("publishRsvp", () => {
  it("signs a NIP-52 RSVP that names the event by coordinate and id", async () => {
    const res = await publishRsvp(meetup);
    expect(res.success).toBe(true);
    const template = signAsMock.mock.calls[0][1] as { kind: number; tags: string[][]; content: string };
    expect(template.kind).toBe(31925);
    const tag = (k: string) => template.tags.find((t) => t[0] === k);
    expect(tag("a")).toEqual(["a", `31923:${HOST}:north-chicago-sep`]);
    expect(tag("e")).toEqual(["e", meetup.id]);
    expect(tag("status")).toEqual(["status", "accepted"]);
    expect(tag("p")).toEqual(["p", HOST]);
    expect(tag("d")?.[1]).toMatch(/^[\w-]{8,}$/);
    expect(publishMock).toHaveBeenCalledTimes(1);
    expect(res.mine).toMatchObject({ id: "signed-id", status: "accepted" });
  });

  it("changes the answer given rather than give a second one, and is newer than it", async () => {
    const at = Math.floor(Date.now() / 1000) + 5;
    await publishRsvp(meetup, "tentative", { id: "r1", d: "first", status: "accepted", at });
    const template = signAsMock.mock.calls[0][1] as { tags: string[][]; created_at: number };
    expect(template.tags).toContainEqual(["d", "first"]);
    expect(template.tags).toContainEqual(["status", "tentative"]);
    expect(template.created_at).toBe(at + 1);
  });

  it("refuses a signed-out reader and the event's own host, without touching the signer", async () => {
    account = undefined;
    expect(await publishRsvp(meetup)).toMatchObject({ success: false, error: /log/i });
    account = { pubkey: HOST };
    expect(await publishRsvp(meetup)).toMatchObject({ success: false, error: /your own event/i });
    expect(signAsMock).not.toHaveBeenCalled();
  });
});

describe("withdrawRsvp", () => {
  it("deletes the RSVP by id and coordinate so relays drop every version", async () => {
    const res = await withdrawRsvp({ id: "rsvp-id", d: "abc123" });
    expect(res.success).toBe(true);
    const template = signAsMock.mock.calls[0][1] as { kind: number; tags: string[][] };
    expect(template.kind).toBe(5);
    expect(template.tags).toEqual(
      expect.arrayContaining([
        ["e", "rsvp-id"],
        ["a", `31925:${ME}:abc123`],
        ["k", "31925"],
      ]),
    );
  });
});

describe("fetchMyRsvp", () => {
  beforeEach(() => {
    __resetRsvpCache();
    searchReqMock.mockClear();
    storeAdd.mockReset();
    storeAdd.mockImplementation((e) => e);
    vi.spyOn(eventStore, "add").mockImplementation((e) => storeAdd(e as NostrEvent));
  });
  const rsvpOf = (id: string, status: string, created_at: number, pubkey = ME): NostrEvent =>
    ({
      id,
      kind: 31925,
      pubkey,
      created_at,
      content: "",
      sig: "",
      tags: [
        ["a", `31923:${HOST}:north-chicago-sep`],
        ["d", id],
        ["status", status],
      ],
    }) as NostrEvent;

  // Someone else's RSVP, or one the store refused, is not mine.
  it("takes only my own RSVPs that the store kept", async () => {
    storeAdd.mockImplementation((e) => (e.id === "forged" ? null : e));
    const p = fetchMyRsvp(meetup, ME);
    await vi.waitFor(() => expect(searchReqMock).toHaveBeenCalledTimes(1));
    searchSubject!.next({ type: "EVENT", event: rsvpOf("mine", "tentative", 100) });
    searchSubject!.next({ type: "EVENT", event: rsvpOf("forged", "declined", 300) });
    searchSubject!.next({ type: "EVENT", event: rsvpOf("theirs", "declined", 400, HOST) });
    searchSubject!.next({ type: "EOSE" });
    expect(await p).toEqual({ id: "mine", d: "mine", status: "tentative", at: 100 });
  });

  it("knows an answer given here before the relay has it", async () => {
    rememberMyRsvp(meetup, ME, { id: "r2", d: "d2", status: "accepted", at: 5 });
    expect(await fetchMyRsvp(meetup, ME)).toMatchObject({ id: "r2" });
    expect(searchReqMock).not.toHaveBeenCalled();
  });

  it("reads every event I answered, by my newest answer to each", async () => {
    const other = (id: string, status: string, at: number) => {
      const e = rsvpOf(id, status, at);
      return { ...e, tags: [["a", `31922:${HOST}:fair`], ...e.tags.slice(1)] };
    };
    const p = fetchMyRsvps(ME);
    await vi.waitFor(() => expect(searchReqMock).toHaveBeenCalledTimes(1));
    for (const event of [
      rsvpOf("old", "accepted", 100),
      rsvpOf("new", "declined", 200),
      other("fair", "tentative", 50),
      rsvpOf("theirs", "accepted", 300, HOST),
    ])
      searchSubject!.next({ type: "EVENT", event });
    searchSubject!.next({ type: "EOSE" });
    expect(await p).toEqual({
      answered: true,
      byAddress: new Map([
        [`31923:${HOST}:north-chicago-sep`, "declined"],
        [`31922:${HOST}:fair`, "tentative"],
      ]),
    });
  });

  // A timeout is not "never answered": it must not be remembered for the session.
  it("asks again after an ask the relay never finished", async () => {
    vi.useFakeTimers();
    try {
      const p = fetchMyRsvp(meetup, ME, 1000);
      await vi.advanceTimersByTimeAsync(1000);
      expect(await p).toBeNull();
      void fetchMyRsvp(meetup, ME, 1000);
      expect(searchReqMock).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("asks the search relay for my RSVP to this event and returns the newest", async () => {
    const p = fetchMyRsvp(meetup, ME);
    await vi.waitFor(() => expect(searchReqMock).toHaveBeenCalledTimes(1));
    expect(searchReqMock.mock.calls[0][0]).toMatchObject({
      kinds: [31925],
      authors: [ME],
      "#a": [`31923:${HOST}:north-chicago-sep`],
      search: "include:spam",
    });
    const rsvp = (id: string, status: string, created_at: number, d: string): NostrEvent =>
      ({
        id,
        kind: 31925,
        pubkey: ME,
        created_at,
        content: "",
        sig: "",
        tags: [
          ["a", `31923:${HOST}:north-chicago-sep`],
          ["d", d],
          ["status", status],
        ],
      }) as NostrEvent;
    searchSubject!.next({ type: "EVENT", event: rsvp("old", "tentative", 100, "d1") });
    searchSubject!.next({ type: "EVENT", event: rsvp("new", "accepted", 200, "d2") });
    searchSubject!.next({ type: "EOSE" });
    expect(await p).toEqual({ id: "new", d: "d2", status: "accepted", at: 200 });
  });

  it("is null when I never answered", async () => {
    const p = fetchMyRsvp(meetup, ME);
    await vi.waitFor(() => expect(searchReqMock).toHaveBeenCalledTimes(1));
    searchSubject!.next({ type: "EOSE" });
    expect(await p).toBeNull();
  });
});
