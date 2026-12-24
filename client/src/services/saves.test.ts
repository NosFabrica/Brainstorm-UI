// @vitest-environment jsdom
/**
 * What a person saved: private, on the standard Nostr bookmarks list (kind 10003), which other apps
 * write too. The one rule above the rest: a list that couldn't be read is never written over.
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
const lock = (tags: unknown) => `locked:${btoa(JSON.stringify(tags))}`;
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
import { __forgetSaves, heldSaves, isSaved, lookAtSaves, openSaves, setSaved } from "./saves";

const post = { id: "1".repeat(64), pubkey: "a".repeat(64), kind: 1, content: "Hi", tags: [], created_at: 5, sig: "s" };
const article = { ...post, id: "2".repeat(64), kind: 30023, tags: [["d", "trams"]] };
const other = ["e", "9".repeat(64)];
const ADDRESS = `30023:${article.pubkey}:trams`;
let n = 0;
const theirs = (over: object = {}) =>
  ({
    id: `b${++n}`.padStart(64, "0"),
    pubkey: signer.me,
    kind: 10003,
    content: "",
    tags: [],
    created_at: 1000,
    sig: "s",
    ...over,
  }) as NostrEvent;
const sent = () => relay.sent.at(-1) as NostrEvent;
const locked = () => JSON.parse(unlock(sent().content)) as string[][];

beforeEach(() => {
  localStorage.clear();
  __forgetSaves();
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

describe("saving something", () => {
  it("puts it on their bookmarks list where only they can read it: a post by id, an article by address", async () => {
    expect((await setSaved(post, true)).success).toBe(true);
    await setSaved(article, true);
    expect(sent().kind).toBe(10003);
    expect(sent().tags).toEqual([]);
    expect(locked().map((t) => t.slice(0, 2))).toEqual([
      ["e", post.id],
      ["a", ADDRESS],
    ]);
    expect(isSaved(signer.me, post)).toBe(true);
    expect(isSaved(signer.me, article)).toBe(true);
  });

  it("keeps everything another app put there, open and locked, in its order", async () => {
    const open = [["title", "Mine"], other, ["t", "trams"]];
    relay.list = theirs({
      tags: open,
      content: lock([
        ["e", "8".repeat(64), "wss://x.example", "z"],
        ["r", "https://a.example"],
      ]),
    });
    await setSaved(post, true);
    expect(sent().tags).toEqual(open);
    expect(locked()).toEqual([
      ["e", "8".repeat(64), "wss://x.example", "z"],
      ["r", "https://a.example"],
      ["e", post.id, "wss://hint.example/"],
    ]);
    expect(sent().created_at).toBeGreaterThan(1000);
  });

  it("locks an older app's list the way it was, so that app still opens it", async () => {
    relay.list = theirs({ content: `old:${btoa(JSON.stringify([other]))}?iv=x` });
    await setSaved(post, true);
    expect(sent().content).toMatch(/^old:.*\?iv=/);
    expect(locked()).toHaveLength(2);
  });

  it("builds on the newest copy anyone has", async () => {
    relay.list = theirs({ created_at: 1000 });
    relay.index = theirs({ created_at: 2000, tags: [other] });
    await setSaved(post, true);
    expect(sent().tags).toEqual([other]);
  });

  it("says nothing new where it was saved already", async () => {
    relay.list = theirs({ tags: [["e", post.id]] });
    expect((await setSaved(post, true)).success).toBe(true);
    expect(relay.sent).toHaveLength(0);
    expect(isSaved(signer.me, post)).toBe(true);
  });

  it("does two at once one after the other, and loses neither", async () => {
    await Promise.all([setSaved(post, true), setSaved(article, true)]);
    expect(locked()).toHaveLength(2);
  });
});

describe("a list that can't be read", () => {
  const untouched = async (why: string) => {
    const r = await setSaved(post, true);
    expect(r).toMatchObject({ success: false, why });
    expect(relay.sent).toHaveLength(0);
    expect(signer.signed).toBe(0);
    expect(isSaved(signer.me, post)).toBe(false);
  };
  it("is left alone where too few relays answered, even with an older copy in hand", async () => {
    vi.mocked(eventStore.getReplaceable).mockReturnValue(theirs({ tags: [other] }) as never);
    relay.answers = false;
    await untouched("unread");
  });
  it("is left alone where nothing says there is none: no relay list of theirs, and no answer from the index", async () => {
    known.relays = false;
    relay.indexAnswers = false;
    await untouched("unread");
  });
  it("is left alone where this key can't open the locked part", async () => {
    relay.list = theirs({ content: lock([other]) });
    signer.broken = true;
    await untouched("sealed");
  });
  it("is left alone where what is locked isn't a list", async () => {
    relay.list = theirs({ content: lock({ not: "a list" }) });
    await untouched("sealed");
  });
  it("is left alone, and nobody is told off, where the person said no to their signer", async () => {
    relay.list = theirs({ content: lock([other]) });
    signer.outside = true;
    signer.refuses = true;
    await untouched("declined");
  });
});

describe("taking it back", () => {
  it("takes off only that, wherever it is", async () => {
    relay.list = theirs({
      tags: [other, ["e", post.id]],
      content: lock([
        ["e", post.id],
        ["a", ADDRESS],
      ]),
    });
    await setSaved(post, false);
    expect(sent().tags).toEqual([other]);
    expect(locked()).toEqual([["a", ADDRESS]]);
    expect(isSaved(signer.me, post)).toBe(false);
  });

  it("is as it was where it couldn't be sent", async () => {
    await setSaved(post, true);
    relay.takes = false;
    expect(await setSaved(post, false)).toMatchObject({ success: false, why: "unsent" });
    expect(isSaved(signer.me, post)).toBe(true);
  });
});

describe("knowing what is saved", () => {
  it("is shown at once, while it is being sent", async () => {
    const going = setSaved(post, true);
    expect(isSaved(signer.me, post)).toBe(true);
    await going;
  });

  it("opens the locked part by itself with a key held here, and never asks an outside signer to", async () => {
    relay.list = theirs({ tags: [other], content: lock([["e", post.id]]) });
    await lookAtSaves(signer.me);
    expect(isSaved(signer.me, post)).toBe(true);
    __forgetSaves();
    localStorage.clear();
    signer.outside = true;
    signer.opened = 0;
    await lookAtSaves(signer.me);
    expect(signer.opened).toBe(0);
    expect(isSaved(signer.me, post)).toBe(false);
    expect(isSaved(signer.me, { ...post, id: other[1] })).toBe(true);
  });

  it("is remembered on this device after a reload, without the signer and without saying what", async () => {
    signer.outside = true;
    await setSaved(post, true);
    __forgetSaves();
    signer.opened = 0;
    await lookAtSaves(signer.me);
    expect(isSaved(signer.me, post)).toBe(true);
    expect(signer.opened).toBe(0);
    expect(JSON.stringify({ ...localStorage })).not.toContain(post.id);
  });

  it("lists them newest first, and says which anyone can see", async () => {
    relay.list = theirs({
      tags: [["title", "x"], other],
      content: lock([
        ["e", post.id],
        ["a", ADDRESS],
      ]),
    });
    expect(await openSaves(signer.me)).toEqual({
      success: true,
      saved: [
        { target: ADDRESS, open: false },
        { target: post.id, open: false },
        { target: other[1], open: true },
      ],
    });
  });

  it("holds the opened list for the next look, for this person only, and edits still read the relays", async () => {
    const me = signer.me;
    expect(heldSaves(me)).toBeNull();
    relay.list = theirs({ content: lock([["e", post.id]]) });
    await openSaves(me);
    expect(heldSaves(me)).toEqual([{ target: post.id, open: false }]);

    // Changed on another device since: what is added goes on top of that list, not the held one.
    relay.list = theirs({ content: lock([["e", post.id], other]), created_at: 2000 });
    await setSaved(article, true);
    expect(locked().map((t) => t[1])).toEqual([post.id, other[1], ADDRESS]);
    expect(heldSaves(me)?.map((s) => s.target)).toContain(ADDRESS);

    signer.me = "c".repeat(64);
    expect(heldSaves(me)).toBeNull();
  });

  it("holds nothing to show for a list with nothing on it", async () => {
    relay.list = theirs();
    await openSaves(signer.me);
    expect(heldSaves(signer.me)).toBeNull();
  });
});
