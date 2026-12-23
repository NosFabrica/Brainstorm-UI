// @vitest-environment jsdom
/**
 * The searches on a person's dashboard: private, one list for all their devices. A list that couldn't
 * be read is never written over; what is on it shows on this device without asking their signer.
 */
import type { NostrEvent } from "nostr-tools";
import { beforeEach, describe, expect, it, vi } from "vitest";

const relay = vi.hoisted(() => ({
  list: undefined as unknown,
  index: undefined as unknown,
  answers: true,
  indexAnswers: true,
  takes: true,
  sent: [] as unknown[],
}));
const signer = vi.hoisted(() => ({
  me: "",
  outside: false,
  silent: true,
  refuses: false,
  broken: false,
  opened: 0,
  signed: 0,
}));
const known = vi.hoisted(() => ({ relays: true }));

vi.mock("@/lib/relayRouting", () => ({
  outboxRelays: async () => ["wss://one.example", "wss://two.example"],
  relayHintFor: () => "wss://hint.example/",
  relayListFromDb: () => (known.relays ? { read: [], write: ["wss://one.example"] } : null),
  tagWithHint: (name: string, value: string, hint?: string) => (hint ? [name, value, hint] : [name, value]),
}));
vi.mock("@/lib/relayRequest", async (original) => ({
  ...(await original<object>()),
  requestNewestWithReach: async (asked: string[]) => ({
    newest: relay.answers ? relay.list : undefined,
    reach: { asked, answered: relay.answers ? asked : asked.slice(0, 1) },
    sentBy: {},
  }),
}));
vi.mock("@/lib/searchOnce", () => ({
  searchOnce: async () => ({ events: relay.index ? [relay.index] : [], answered: relay.indexAnswers }),
}));
vi.mock("@/services/nostr", () => ({
  publishToRelays: async (event: NostrEvent) => {
    if (!relay.takes) return { success: false, error: "All relays failed" };
    relay.sent.push(event);
    relay.list = event;
    return { success: true, accepted: 2 };
  },
}));
const unlock = (s: string) => atob(s.replace("locked:", "").replace("old:", "").split("?iv=")[0]);
vi.mock("@/accounts/signing", async (original) => {
  const refuse = () => {
    if (signer.refuses) throw new Error("User rejected");
  };
  const open = (_: string, locked: string) => {
    refuse();
    signer.opened++;
    if (signer.broken) throw new Error("invalid MAC");
    return Promise.resolve(unlock(locked));
  };
  const account = () => ({
    pubkey: signer.me,
    nip44: {
      encrypt: async (_: string, plain: string) => (refuse(), `locked:${btoa(plain)}`),
      decrypt: async (a: string, b: string) => open(a, b),
    },
    nip04: {
      encrypt: async (_: string, plain: string) => (refuse(), `old:${btoa(plain)}?iv=x`),
      decrypt: async (a: string, b: string) => open(a, b),
    },
  });
  let n = 0;
  return {
    ...(await original<object>()),
    activeAccount: () => (signer.me ? account() : undefined),
    hasExternalSigner: () => signer.outside,
    canSignUnasked: async () => !signer.outside && signer.silent,
    signAs: async (_: unknown, t: object) => (
      refuse(),
      signer.signed++,
      { ...t, pubkey: signer.me, id: `f${++n}`.padStart(64, "0"), sig: "s" }
    ),
  };
});

import { eventStore } from "@/lib/eventStore";
import {
  __forgetSearches,
  isSearchSaved,
  lookAtSearches,
  markLooked,
  openSearches,
  savedSearches,
  searchesLocked,
  setSearchSaved,
} from "./savedSearches";

const honey = { query: "honey", tab: "all" } as const;
const trams = { query: "trams", tab: "notes" } as const;
let n = 0;
const lockList = (searches: unknown) => `locked:${btoa(JSON.stringify({ searches }))}`;
const theirs = (searches: unknown, over: object = {}) =>
  ({
    id: `b${++n}`.padStart(64, "0"),
    pubkey: signer.me,
    kind: 30078,
    content: lockList(searches),
    tags: [["d", "brainstorm/searches"]],
    created_at: 1000,
    sig: "s",
    ...over,
  }) as NostrEvent;
const sent = () => relay.sent.at(-1) as NostrEvent;
const locked = () => (JSON.parse(unlock(sent().content)) as { searches: { query: string }[] }).searches;
const words = () => savedSearches(signer.me).map((s) => s.query);

beforeEach(() => {
  localStorage.clear();
  __forgetSearches();
  vi.spyOn(eventStore, "getReplaceable").mockReturnValue(undefined);
  Object.assign(relay, { list: undefined, index: undefined, answers: true, indexAnswers: true, takes: true, sent: [] });
  Object.assign(signer, {
    me: (++n).toString(16).padStart(64, "c"),
    outside: false,
    silent: true,
    refuses: false,
    broken: false,
    opened: 0,
    signed: 0,
  });
  known.relays = true;
});

describe("saving a search", () => {
  it("puts it on a list only they can read, and on this device", async () => {
    expect(await setSearchSaved(honey, true)).toEqual({ success: true });
    expect(sent().kind).toBe(30078);
    expect(sent().tags).toEqual([["d", "brainstorm/searches"]]);
    expect(sent().content).not.toContain("honey");
    expect(locked().map((s) => s.query)).toEqual(["honey"]);
    expect(words()).toEqual(["honey"]);
    expect(isSearchSaved(signer.me, honey)).toBe(true);
  });

  it("keeps what another device put there, and takes off only what was asked", async () => {
    relay.list = theirs([{ ...trams, at: 5 }]);
    await setSearchSaved(honey, true);
    expect(locked().map((s) => s.query)).toEqual(["honey", "trams"]);
    await setSearchSaved(honey, false);
    expect(locked().map((s) => s.query)).toEqual(["trams"]);
    expect(isSearchSaved(signer.me, honey)).toBe(false);
  });

  it("changes nothing where their list couldn't be read", async () => {
    relay.answers = false;
    expect(await setSearchSaved(honey, true)).toEqual({ success: false, why: "unread" });
    relay.answers = true;
    relay.list = theirs([]);
    signer.broken = true;
    expect(await setSearchSaved(honey, true)).toEqual({ success: false, why: "sealed" });
    signer.broken = false;
    relay.list = theirs([], { content: `locked:${btoa("[1]")}` });
    expect(await setSearchSaved(honey, true)).toEqual({ success: false, why: "sealed" });
    expect(relay.sent).toEqual([]);
    expect(words()).toEqual([]);
  });

  it("changes nothing where no relay took it, it is full, or they said no", async () => {
    relay.takes = false;
    expect(await setSearchSaved(honey, true)).toEqual({ success: false, why: "unsent" });
    relay.takes = true;
    relay.list = theirs(Array.from({ length: 12 }, (_, i) => ({ query: `w${i}`, tab: "all", at: i })));
    expect(await setSearchSaved(honey, true)).toEqual({ success: false, why: "full" });
    signer.refuses = true;
    signer.outside = true;
    __forgetSearches();
    expect(await setSearchSaved(honey, true)).toEqual({ success: false, why: "declined" });
    expect(isSearchSaved(signer.me, honey)).toBe(false);
  });
});

describe("looking at them", () => {
  it("shows what this device has at once, and what another device changed since", async () => {
    await setSearchSaved(honey, true);
    __forgetSearches();
    expect(words()).toEqual(["honey"]);
    relay.list = theirs([{ ...trams, at: 5 }], { created_at: 9_999_999_999 });
    await lookAtSearches(signer.me);
    expect(words()).toEqual(["trams"]);
  });

  it("never asks an outside signer by itself: says there are some to open, and opens them when asked", async () => {
    signer.outside = true;
    relay.list = theirs([{ ...trams, at: 5 }]);
    await lookAtSearches(signer.me);
    expect(signer.opened).toBe(0);
    expect(searchesLocked(signer.me)).toBe(true);
    expect(await openSearches(signer.me)).toEqual({ success: true });
    expect(words()).toEqual(["trams"]);
    expect(searchesLocked(signer.me)).toBe(false);
    // Nothing changed since: not asked again on the next visit.
    __forgetSearches();
    await lookAtSearches(signer.me);
    expect(searchesLocked(signer.me)).toBe(false);
    expect(signer.opened).toBe(1);
  });

  it("remembers here when each was last looked at, from when it was saved", async () => {
    await setSearchSaved(honey, true);
    const [saved] = savedSearches(signer.me);
    expect(saved.looked).toBe(saved.at);
    markLooked(signer.me, honey, saved.at + 60);
    markLooked(signer.me, honey, saved.at + 30);
    __forgetSearches();
    expect(savedSearches(signer.me)[0].looked).toBe(saved.at + 60);
    expect(relay.sent).toHaveLength(1);
  });

  it("counts from now where this device first meets one saved elsewhere", async () => {
    relay.list = theirs([{ ...trams, at: 5 }]);
    await lookAtSearches(signer.me);
    expect(savedSearches(signer.me)[0].looked).toBeGreaterThan(1_700_000_000);
  });
});
