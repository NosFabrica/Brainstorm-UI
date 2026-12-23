import { describe, expect, it, vi } from "vitest";
import { finalizeEvent, generateSecretKey, getPublicKey, verifyEvent, type NostrEvent } from "nostr-tools/pure";
import { inboxRelay } from "@/test/fakeInboxRelay";
import { expirationOf, unwrapGiftWrap } from "@/lib/dm/giftWrap";
import { messageFromRumor } from "@/lib/dm/store";
import * as nip44 from "nostr-tools/nip44";
import { checkRelays, testWrap, type RelaysAsked } from "./healthRelays";
import type { LabSocket } from "./relayLab";

const KEY = generateSecretKey();
const ME = getPublicKey(KEY);
const ANA = generateSecretKey();
const signed = (kind: number, content: string, tags: string[][] = [], key = KEY, at = 1_700_000_000) =>
  finalizeEvent({ kind, content, tags, created_at: at }, key);

const PROFILE = signed(0, '{"name":"me"}');
const FOLLOWS = signed(3, "", [["p", getPublicKey(ANA)]]);
const POST = signed(1, "gm");
const REPLY = signed(1, "hello", [["p", ME]], ANA);

/** An ordinary relay: hands out what it stores, and says of each event what `takes` does. */
function relay(
  stored: NostrEvent[],
  takes: (e: NostrEvent) => [boolean, string] = () => [true, ""],
  opts: { auth?: boolean; dead?: boolean; slow?: boolean; drops?: number } = {},
) {
  const got: NostrEvent[] = [];
  const authed: string[] = [];
  let drops = opts.drops ?? 0;
  const open = (): LabSocket => {
    let as: string | null = null;
    const say = (msg: unknown[]) => queueMicrotask(() => s.onmessage?.({ data: JSON.stringify(msg) }));
    const s: LabSocket = {
      readyState: 0,
      onopen: null,
      onmessage: null,
      onerror: null,
      onclose: null,
      close: () => {},
      send(data) {
        const [type, id, ...filters] = JSON.parse(data);
        if (type === "AUTH") {
          as = id.pubkey;
          authed.push(id.pubkey);
          say(["OK", id.id, true, ""]);
        } else if (type === "EVENT") {
          got.push(id);
          const [ok, why] = opts.auth && !as ? [false, "auth-required: who are you"] : takes(id);
          say(["OK", id.id, ok, why]);
        } else if (type === "REQ") {
          if (drops-- > 0) return queueMicrotask(() => s.onclose?.({}));
          if (opts.auth && !as) return say(["CLOSED", id, "auth-required: who are you"]);
          for (const e of stored)
            if (
              filters.some(
                (f: { kinds?: number[]; authors?: string[]; "#p"?: string[] }) =>
                  f.kinds?.includes(e.kind) &&
                  (!f.authors || f.authors.includes(e.pubkey)) &&
                  (!f["#p"] || e.tags.some((t) => t[0] === "p" && f["#p"]!.includes(t[1]))),
              )
            )
              say(["EVENT", id, e]);
          say(["EOSE", id]);
        }
      },
    };
    // A real one takes a moment to open, and what is asked meanwhile has to wait.
    const soon = opts.slow ? (f: () => void) => void setTimeout(f, 20) : queueMicrotask;
    soon(() => {
      if (opts.dead) return s.onerror?.({});
      s.readyState = 1;
      s.onopen?.({});
      if (opts.auth) say(["AUTH", "challenge"]);
    });
    return s;
  };
  return { open, got, authed };
}

const A = "wss://a.test/";
const B = "wss://b.test/";
const run = (relays: Record<string, { open: () => LabSocket }>, over: Partial<RelaysAsked>) =>
  checkRelays({
    me: ME,
    write: [],
    read: [],
    inbox: [],
    known: [],
    follows: new Set([getPublicKey(ANA)]),
    send: false,
    socket: (url) => relays[url].open(),
    limitsOf: async (urls) => urls.map(() => ({ maxMessageLength: null, maxEventTags: null })),
    signAsMe: async (t) => finalizeEvent(t, KEY),
    deleted: async () => false,
    ...over,
  });
const rowOf = (found: Awaited<ReturnType<typeof run>>, url: string) => found.rows.find((r) => r.on!.url === url)!;

describe("looking at the person's relays", () => {
  it("sends nothing and signs nothing", async () => {
    const [a, b] = [relay([PROFILE, FOLLOWS, POST]), relay([], undefined, { auth: true })];
    const inbox = inboxRelay(B);
    const signAsMe = vi.fn();
    await run(
      { [A]: a, "wss://c.test/": b, [B]: inbox },
      { write: [A, "wss://c.test/"], read: [A], inbox: [B], signAsMe },
    );
    expect(signAsMe).not.toHaveBeenCalled();
    expect([...a.got, ...b.got, ...inbox.stored]).toEqual([]);
  });

  it("tells a relay that has their latest from one that lacks it", async () => {
    const found = await run({ [A]: relay([PROFILE, FOLLOWS, POST]), [B]: relay([PROFILE]) }, { write: [A, B] });
    expect(rowOf(found, A)).toMatchObject({ level: "ok" });
    expect(rowOf(found, B)).toMatchObject({ level: "unknown", untested: true });
    expect(rowOf(found, B).detail).toBe("It doesn't have your follow list and latest post.");
  });

  it("calls one that is down so, and says whether any could be reached", async () => {
    const dead = relay([], undefined, { dead: true });
    const found = await run({ [A]: dead, [B]: relay([PROFILE]) }, { write: [A, B] });
    expect(rowOf(found, A).level).toBe("fix");
    const offline = await run({ [A]: dead }, { write: [A] });
    expect(offline.reached).toBe(false);
  }, 15_000);

  it("asks again where the connection dropped while it was answering", async () => {
    const found = await run({ [A]: relay([PROFILE], undefined, { drops: 1 }) }, { write: [A] });
    expect(rowOf(found, A)).toMatchObject({ level: "ok" });
  });

  it("says nothing of a list's size to a relay that couldn't be read", async () => {
    const found = await run(
      { [A]: relay([PROFILE], undefined, { auth: true }) },
      {
        write: [A],
        known: [PROFILE, FOLLOWS],
        limitsOf: async (u) => u.map(() => ({ maxMessageLength: 50, maxEventTags: null })),
      },
    );
    expect(rowOf(found, A)).toMatchObject({ level: "unknown", untested: true, about: [PROFILE.id, FOLLOWS.id] });
  });

  it("says of a follow list bigger than a relay takes", async () => {
    const found = await run(
      { [A]: relay([PROFILE, FOLLOWS, POST]), [B]: relay([PROFILE, POST]) },
      { write: [A, B], limitsOf: async (u) => u.map(() => ({ maxMessageLength: 50, maxEventTags: null })) },
    );
    // What it holds, it took, whatever it says of itself.
    expect(rowOf(found, A).level).toBe("ok");
    expect(rowOf(found, B)).toMatchObject({ level: "fix" });
    expect(rowOf(found, B).detail).toMatch(/at most 50 bytes, and your follow list/);
  });
});

describe("testing what they take", () => {
  it("sends each only what it lacks of theirs, as it was signed, and gives a refusal in its own words", async () => {
    const a = relay([PROFILE, FOLLOWS, POST]);
    const b = relay([PROFILE], (e) => (e.kind === 3 ? [false, "blocked: too many tags"] : [true, ""]));
    const found = await run({ [A]: a, [B]: b }, { write: [A, B], send: true });
    expect(a.got).toEqual([]);
    expect(b.got.map((e) => e.id)).toEqual([FOLLOWS.id, POST.id]);
    expect(rowOf(found, A).level).toBe("ok");
    expect(rowOf(found, B)).toMatchObject({
      level: "fix",
      detail: "It refused your follow list: “blocked: too many tags”.",
    });
  });

  it("never sends a post they deleted, or one no one else may send on", async () => {
    const gone = signed(1, "oops", [], KEY, 1_700_000_100);
    const mine = signed(1, "mine", [["-"]], KEY, 1_700_000_200);
    const [a, b] = [relay([PROFILE, gone, mine, signed(5, "", [["e", gone.id]])]), relay([PROFILE])];
    await run({ [A]: a, [B]: b }, { write: [A, B], send: true });
    expect(b.got).toEqual([]);
  });

  it("never sends an older version in place of one that may not be sent on", async () => {
    const newer = signed(0, '{"name":"new"}', [["-"]], KEY, 1_700_000_500);
    const b = relay([]);
    await run({ [A]: relay([newer]), [B]: b }, { write: [A, B], known: [PROFILE], send: true });
    expect(b.got).toEqual([]);
  });

  it("signs in as the person where asked to, and stops asking a signer that said no", async () => {
    const a = relay([PROFILE], undefined, { auth: true });
    const found = await run({ [A]: a }, { write: [A], known: [PROFILE, FOLLOWS], send: true });
    expect(a.authed[0]).toBe(ME);
    expect(rowOf(found, A)).toMatchObject({ level: "ok" });

    const signAsMe = vi.fn(async () => Promise.reject(new Error("no")));
    const two = await run(
      { [A]: relay([PROFILE], undefined, { auth: true }), [B]: relay([PROFILE], undefined, { auth: true }) },
      { write: [A, B], send: true, signAsMe },
    );
    expect(two.rows.map((r) => r.level)).toEqual(["unknown", "unknown"]);
    expect(signAsMe.mock.calls.length).toBeLessThanOrEqual(2);
  });

  it("keeps what one relay took where the person's signer said no to another", async () => {
    const [a, b] = [relay([], undefined, { auth: true }), relay([], undefined, { auth: true })];
    const signAsMe = vi.fn(async (t: Parameters<typeof finalizeEvent>[0]) => {
      if (t.tags.some((tag) => tag[1]?.includes("b.test"))) throw new Error("no");
      return finalizeEvent(t, KEY);
    });
    const known = [PROFILE, FOLLOWS];
    const found = await run({ [A]: a, [B]: b }, { write: [A, B], known, send: true, signAsMe });
    expect(rowOf(found, A)).toMatchObject({ level: "ok" });
    expect(rowOf(found, B)).toMatchObject({ level: "unknown", untested: true });
  });

  it("sends no post whose deletion couldn't be looked up, and none that was deleted", async () => {
    for (const gone of [undefined, true]) {
      const b = relay([PROFILE]);
      const found = await run(
        { [A]: relay([PROFILE, POST]), [B]: b },
        { write: [A, B], send: true, deleted: async () => gone },
      );
      expect(b.got).toEqual([]);
      expect(rowOf(found, B).level).toBe(gone ? "ok" : "unknown");
    }
  });

  it("sends nothing more to a relay that asked to be sent less", async () => {
    const a = relay([], (e) => (e.kind === 0 ? [false, "rate-limited: slow down"] : [true, ""]));
    const found = await run({ [A]: a }, { write: [A], known: [PROFILE, FOLLOWS], send: true });
    expect(a.got.map((e) => e.id)).toEqual([PROFILE.id]);
    expect(rowOf(found, A)).toMatchObject({ level: "unknown", untested: true });
  });

  it("tries a reading relay with a reply from someone they follow, still up, and nothing else", async () => {
    const stranger = signed(1, "spam", [["p", ME]], generateSecretKey());
    const b = relay([]);
    const relays = { [A]: relay([REPLY, stranger]), [B]: b };
    const found = await run(relays, { read: [A, B], send: true });
    expect(b.got.map((e) => e.id)).toEqual([REPLY.id]);
    expect(rowOf(found, B)).toMatchObject({ level: "ok", detail: "It takes replies to you." });

    b.got.length = 0;
    const without = await run(relays, { read: [A, B], send: true, deleted: async () => true });
    expect(b.got).toEqual([]);
    expect(rowOf(without, B)).toMatchObject({ level: "unknown" });
  });

  it("finds the test message in an inbox as its owner, after nobody else could", async () => {
    const inbox = inboxRelay(A);
    const found = await run({ [A]: inbox }, { inbox: [A], send: true });
    expect(rowOf(found, A)).toMatchObject({ level: "ok" });
    expect(rowOf(found, A).detail).toMatch(/only you can read/);
    expect(inbox.stored).toHaveLength(1);
    expect(inbox.stored[0].pubkey).not.toBe(ME);
  });

  it("reaches a relay that is on both lists, on one socket, and signs in to it once", async () => {
    const both = relay([], undefined, { auth: true, slow: true });
    const open = vi.fn(both.open);
    const looked = await run({ [A]: { open } }, { write: [A], read: [A], inbox: [A], known: [PROFILE] });
    expect(looked.rows.map((r) => r.detail).join()).not.toMatch(/reached/);
    expect(open).toHaveBeenCalledTimes(1);

    const signAsMe = vi.fn(async (t: Parameters<typeof finalizeEvent>[0]) => finalizeEvent(t, KEY));
    await run({ [A]: both }, { write: [A], read: [A], inbox: [A], known: [PROFILE], send: true, signAsMe });
    expect(signAsMe).toHaveBeenCalledTimes(1);
  });

  it("says when an inbox takes a message and won't let its owner in", async () => {
    const inbox = inboxRelay(A, { refuseAuth: true });
    const found = await run({ [A]: inbox }, { inbox: [A], send: true });
    expect(rowOf(found, A)).toMatchObject({ level: "fix" });
    expect(rowOf(found, A).detail).toMatch(/wouldn't let you in/);
  });
});

it("the test message is from no one, expires, and shows in no inbox", async () => {
  const now = Math.floor(Date.now() / 1000);
  const wrap = await testWrap(ME, now);
  expect(verifyEvent(wrap)).toBe(true);
  expect(expirationOf(wrap)).toBe(now + 3600);
  const { rumor } = await unwrapGiftWrap(wrap, async (from, text) =>
    nip44.decrypt(text, nip44.getConversationKey(KEY, from)),
  );
  expect(rumor.pubkey).not.toBe(ME);
  expect(messageFromRumor(rumor, wrap, [])).toBeNull();
});
