// @vitest-environment jsdom
/**
 * The follow list is the most dangerous event this app publishes: kind 3 is
 * replaceable, so a short one overwrites a long one and the follows are gone.
 * `pickAuthoritativeBase` and the `unsafe` gate exist to make that impossible,
 * and until now neither had a test.
 *
 * These are characterisation tests. They were written against the hand-rolled tag
 * manipulation and must keep passing verbatim across the move to the library's
 * factories — that is what makes the move a swap rather than a rewrite.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Observable } from "rxjs";
import { finalizeEvent, generateSecretKey, getPublicKey } from "nostr-tools/pure";

const publishToRelays = vi.fn(async () => ({ success: true }));
const signAs = vi.fn(async (_account: unknown, template: Record<string, unknown>) => ({
  pubkey: "a".repeat(64),
  created_at: Math.floor(Date.now() / 1000),
  ...template,
  id: "e".repeat(64),
  sig: "s".repeat(128),
}));
const activeAccount = vi.fn();
const submitFollowList = vi.fn(async () => undefined);
/** What the relays answer with, per kind. */
const relayHas = new Map<number, unknown[]>();
/** Events that live ONLY on one named relay, keyed `url|kind` — the recovery target. */
const relayOnlyHas = new Map<string, unknown[]>();
/** Relays that refuse the connection outright. */
const deadRelays = new Set<string>();
/** The outbox warm — tests make it "reveal" the real list by seeding relayHas. */
const fetchOutboxRelayList = vi.fn(async () => undefined as unknown);
/** Whether the active key was minted in this app (createdInApp). */
const createdInApp = vi.fn(() => false);

/** The user's write relays, as the app resolves them. Tests can widen it. */
const relayList: string[] = ["wss://one"];

vi.mock("./nostr", () => ({
  publishToRelays: (...args: unknown[]) => publishToRelays(...(args as [])),
  fetchOutboxRelayList: (...args: unknown[]) => fetchOutboxRelayList(...(args as [])),
}));

/**
 * Write relays are resolved through `lib/relayRouting` now, not through
 * `services/nostr`, so the seam these tests steer with lives here. Both shapes
 * answer with `relayList` verbatim: the real ones normalize (`wss://one` ->
 * `wss://one/`) and add the bootstrap set, and `deadRelays` and the pool mock
 * match on the exact strings a test wrote.
 */
vi.mock("@/lib/relayRouting", () => ({
  setRelayListWarmGate: () => {},
  outboxRelays: async () => [...relayList],
  outboxRelaysFromDb: () => [...relayList],
  relayHintFor: () => undefined,
  tagWithHint: (name: string, value: string, hint?: string) => (hint ? [name, value, hint] : [name, value]),
}));

vi.mock("@/accounts/display", () => ({
  identityHas: () => createdInApp(),
}));

// The relay reads go through `lib/relayRequest` now, which reaches the pool
// directly rather than through `services/nostr`.
const poolRequest = vi.fn(
  (relays: string[], filter: { kinds: number[] }) =>
    new Observable((subscriber) => {
      const timer = setTimeout(() => {
        if (relays.some((r) => deadRelays.has(r))) {
          subscriber.error(new Error("connection refused"));
          return;
        }
        const kind = filter.kinds[0];
        const events = [
          ...(relayHas.get(kind) ?? []),
          ...relays.flatMap((r) => relayOnlyHas.get(`${r}|${kind}`) ?? []),
        ];
        for (const event of events) subscriber.next(event);
        subscriber.complete();
      }, 0);
      return () => clearTimeout(timer);
    }),
);
/**
 * `pool.req` is the message stream: OPEN, then the events, then EOSE — or ERROR
 * for a relay that can't be reached. That per-relay frame is the only place the
 * difference between "answered with nothing" and "never answered" exists, and
 * `requestNewestWithReach` reads it (#72).
 */
const poolReq = vi.fn(
  (relays: string[], filter: { kinds: number[] }) =>
    new Observable((subscriber) => {
      const timer = setTimeout(() => {
        const kind = filter.kinds[0];
        for (const relay of relays) {
          subscriber.next({ type: "OPEN", from: relay });
          if (deadRelays.has(relay)) {
            subscriber.next({ type: "ERROR", from: relay, error: new Error("connection refused") });
            continue;
          }
          const events = [...(relayHas.get(kind) ?? []), ...(relayOnlyHas.get(`${relay}|${kind}`) ?? [])];
          for (const event of events) subscriber.next({ type: "EVENT", from: relay, id: "sub", event });
          subscriber.next({ type: "EOSE", from: relay });
        }
        subscriber.complete();
      }, 0);
      return () => clearTimeout(timer);
    }),
);
vi.mock("@/lib/relayPool", () => ({
  pool: {
    request: (...args: unknown[]) => poolRequest(...(args as [string[], { kinds: number[] }])),
    req: (...args: unknown[]) => poolReq(...(args as [string[], { kinds: number[] }])),
  },
}));
const storeAdd = vi.fn((e: unknown) => e);
// `getReplaceable` is what NIP-65 routing reads to find the author's write
// relays; these cases never seed one, so routing falls back to the defaults.
vi.mock("@/lib/eventStore", () => ({
  // lib/eventStore's verified-deletion seam (useStoreEvents reads it): nothing deleted here.
  isDeleted: () => false,
  deletions$: { subscribe: () => ({ unsubscribe: () => {} }) },
  eventStore: { add: (e: unknown) => storeAdd(e), getReplaceable: () => undefined },
}));
// Routing may go to the relays for a kind-10002. These cases are about the
// follow/mute logic, not about discovery, so the lookup answers "nothing".
vi.mock("@/lib/loaders", () => ({
  addressLoader: () => ({ subscribe: () => ({ unsubscribe: () => {} }) }),
  idLoader: () => ({ subscribe: () => ({ unsubscribe: () => {} }) }),
  loadReplaceable: async () => undefined,
}));
// The real module drags in deployment config; the recovery path only needs the shape check.
vi.mock("@/config/tagging", () => ({
  isRelayUrl: (url: string) => /^wss?:\/\/[^\s/$.?#][^\s]*$/i.test(url.trim()),
}));

vi.mock("@/accounts/signing", () => ({
  activeAccount: () => activeAccount(),
  signAs: (...args: unknown[]) => signAs(...(args as [never, never])),
  signingFailure: (e: unknown) => ({ success: false, error: String(e) }),
}));

vi.mock("./api", async () => ({
  ApiError: (await import("./api/error")).ApiError,
  apiClient: { submitFollowList: () => submitFollowList() },
}));
vi.mock("@/accounts/session", () => ({ activeHasSession: () => true }));

const ME = "a".repeat(64);
const THEM = "b".repeat(64);
const OTHER = "c".repeat(64);
const NEWER = "9".repeat(64);

function listEvent(kind: number, pubkeys: string[], created_at = 100) {
  return {
    id: `${kind}`.padStart(64, "d"),
    pubkey: ME,
    created_at,
    kind,
    tags: pubkeys.map((pk) => ["p", pk]),
    content: "",
    sig: "s".repeat(128),
  };
}

/** The tags of the event that was actually signed. */
const signedTags = () => (signAs.mock.calls.at(-1)?.[1] as { tags: string[][] })?.tags ?? [];
const signedPubkeys = () =>
  signedTags()
    .filter((t) => t[0] === "p")
    .map((t) => t[1]);

let social: typeof import("./socialActions");

beforeEach(async () => {
  vi.clearAllMocks();
  vi.resetModules();
  localStorage.clear();
  relayHas.clear();
  relayOnlyHas.clear();
  deadRelays.clear();
  relayList.length = 0;
  relayList.push("wss://one");
  activeAccount.mockReturnValue({ pubkey: ME });
  publishToRelays.mockResolvedValue({ success: true });
  createdInApp.mockReturnValue(false);
  // clearAllMocks keeps implementations — restore the inert default so a
  // test's relay-seeding warm can't leak into its neighbours.
  fetchOutboxRelayList.mockImplementation(async () => undefined);
  social = await import("./socialActions");
});

describe("following", () => {
  it("adds one contact and keeps the rest", async () => {
    const base = listEvent(3, [OTHER]);

    const res = await social.followUser(THEM, base as never);

    expect(res.success).toBe(true);
    expect(signedPubkeys()).toEqual([OTHER, THEM]);
  });

  it("is a no-op when they are already followed", async () => {
    const res = await social.followUser(THEM, listEvent(3, [THEM]) as never);

    expect(res.success).toBe(true);
    expect(signAs).not.toHaveBeenCalled();
  });

  // From-scratch without friction is reserved for keys minted in this app — the
  // only case where "no list exists anywhere" is a fact rather than a guess.
  it("publishes an empty list for an account created in this app", async () => {
    createdInApp.mockReturnValue(true);

    const res = await social.followUser(THEM, null);

    expect(res.success).toBe(true);
    expect(signedPubkeys()).toEqual([THEM]);
  });

  it("keeps the content of the list it is amending", async () => {
    const base = { ...listEvent(3, [OTHER]), content: '{"wss://relay":{"read":true}}' };

    await social.followUser(THEM, base as never);

    expect((signAs.mock.calls.at(-1)?.[1] as { content: string }).content).toBe('{"wss://relay":{"read":true}}');
  });
});

/**
 * Which copy an edit builds on. NIP-01: of a replaceable event, the newest
 * wins, so the newest copy signed by this key is the user's list, however
 * short. The longest is not: a device holding an older, longer snapshot used
 * to republish it on the next follow and bring back everyone unfollowed
 * elsewhere since.
 */
describe("the base an edit builds on", () => {
  const D = "d".repeat(64);
  const F = "f".repeat(64);

  it("builds on a newer, shorter list over an older, longer snapshot", async () => {
    const { recordFollowList } = await import("@/lib/followStore");
    recordFollowList(ME, listEvent(3, [OTHER, D, F], 100) as never, { authoritative: true });

    const res = await social.followUser(THEM, listEvent(3, [OTHER], 200) as never);

    expect(res.success).toBe(true);
    expect(signedPubkeys()).toEqual([OTHER, THEM]); // D and F were unfollowed elsewhere: they stay unfollowed
  });

  it("builds on the stored snapshot when it is the newer one", async () => {
    const { recordFollowList } = await import("@/lib/followStore");
    recordFollowList(ME, listEvent(3, [OTHER, D, F], 200) as never, { authoritative: true });

    const res = await social.unfollowUser(OTHER, listEvent(3, [OTHER], 100) as never);

    expect(res.success).toBe(true);
    expect(signedPubkeys()).toEqual([D, F]);
  });

  /** The screen's copy is the store's, which the device restores at boot: it can be as old as the last visit. */
  it("builds on the relays' list when it is newer than the one the screen holds", async () => {
    relayHas.set(3, [listEvent(3, [OTHER], 200)]);

    const res = await social.followUser(THEM, listEvent(3, [OTHER, D, F], 100) as never);

    expect(res.success).toBe(true);
    expect(signedPubkeys()).toEqual([OTHER, THEM]);
  });

  it("never builds on a list someone else signed", async () => {
    const foreign = { ...listEvent(3, [OTHER, D, F], 300), pubkey: NEWER, id: "f".repeat(64) };

    const res = await social.followUser(THEM, foreign as never);

    // Not ours, so not a base: the relays answered that we have none, and the list starts empty.
    expect(res.success).toBe(true);
    expect(signedPubkeys()).toEqual([THEM]);
  });

  it("ignores a foreign list the relays hand back, and builds on ours", async () => {
    relayHas.set(3, [listEvent(3, [OTHER], 100), { ...listEvent(3, [OTHER, D, F], 300), pubkey: NEWER, id: F }]);

    const res = await social.followUser(THEM);

    expect(res.success).toBe(true);
    expect(signedPubkeys()).toEqual([OTHER, THEM]);
  });

  it("publishes past the base, so relays keep the edit even within the same second", async () => {
    const future = Math.floor(Date.now() / 1000) + 600;

    await social.followUser(THEM, listEvent(3, [OTHER], future) as never);

    expect((signAs.mock.calls.at(-1)?.[1] as { created_at: number }).created_at).toBe(future + 1);
  });

  it("the stored snapshot only moves forward", async () => {
    const { recordFollowList, loadKnownFollowList } = await import("@/lib/followStore");
    recordFollowList(ME, listEvent(3, [OTHER], 200) as never);
    recordFollowList(ME, listEvent(3, [OTHER, D, F], 100) as never);
    expect(loadKnownFollowList(ME)?.count).toBe(1);
    recordFollowList(ME, { ...listEvent(3, [OTHER, D], 300), pubkey: NEWER, id: F } as never);
    expect(loadKnownFollowList(ME)?.count).toBe(1);
  });
});

/**
 * Edits to one list run one after another, each on what the last one
 * published. A follow and a quick unfollow used to read their bases at once:
 * the unfollow saw nobody to remove and did nothing, then the follow landed.
 */
describe("edits in quick succession", () => {
  it("a follow then an unfollow of the same account leaves them unfollowed", async () => {
    const stale = listEvent(3, [OTHER], 100);

    const [follow, unfollow] = await Promise.all([
      social.followUser(THEM, stale as never),
      social.unfollowUser(THEM, stale as never),
    ]);

    expect(follow.success && unfollow.success).toBe(true);
    expect(signAs).toHaveBeenCalledTimes(2);
    expect(signedPubkeys()).toEqual([OTHER]);
    const [first, second] = signAs.mock.calls.map((c) => (c[1] as { created_at: number }).created_at);
    expect(second).toBeGreaterThan(first);
  });

  it("two mutes in a row both stick", async () => {
    relayHas.set(10000, [listEvent(10000, [OTHER], 100)]);

    await Promise.all([social.muteUser(THEM), social.muteUser(NEWER)]);

    expect(signAs).toHaveBeenCalledTimes(2);
    expect(signedPubkeys()).toEqual([OTHER, THEM, NEWER]);
  });
});

describe("unfollowing", () => {
  it("removes only the named contact", async () => {
    const res = await social.unfollowUser(THEM, listEvent(3, [OTHER, THEM]) as never);

    expect(res.success).toBe(true);
    expect(signedPubkeys()).toEqual([OTHER]);
  });

  it("is a no-op when they are not followed", async () => {
    const res = await social.unfollowUser(THEM, listEvent(3, [OTHER]) as never);

    expect(res.success).toBe(true);
    expect(signAs).not.toHaveBeenCalled();
  });

  it("refuses when there is no base at all — an unfollow cannot create a list", async () => {
    const res = await social.unfollowUser(THEM, null);

    expect(res.success).toBe(false);
    expect(signAs).not.toHaveBeenCalled();
  });
});

/**
 * The from-scratch guard. A missing base for an imported key is ambiguous —
 * "no list exists" and "no relay answered" look identical — and publishing a
 * fresh kind-3 on a guess is how a real list gets replaced. Only a key minted
 * in this app, or an explicit user confirmation, may create a first list.
 */
describe("creating a first follow list", () => {
  it("refuses for an imported key when no relay answered at all", async () => {
    deadRelays.add("wss://one");

    const res = await social.followPubkeys([THEM]);

    expect(res.success).toBe(false);
    expect(res.needsBaseConfirmation).toBe(true);
    expect(signAs).not.toHaveBeenCalled();
  });

  /**
   * Issue #72: the refusal above is right only while "no list exists" and "no
   * relay answered" look alike. When the relays DO answer and none of them has
   * a list for this key, that is proof, not silence — the first list is safe to
   * create, and asking would strand a new user on a dialog they can't answer.
   */
  it("creates the first list when the relays answered and none has one", async () => {
    const res = await social.followPubkeys([THEM]);

    expect(res.needsBaseConfirmation).toBeUndefined();
    expect(res.success).toBe(true);
    expect(signedPubkeys()).toEqual([THEM]);
  });

  it("still asks when more relays stayed silent than answered", async () => {
    // Two of three unreachable: what the one answer didn't see is exactly what
    // a from-scratch publish would wipe.
    relayList.push("wss://two", "wss://three");
    deadRelays.add("wss://two");
    deadRelays.add("wss://three");

    const res = await social.followPubkeys([THEM]);

    expect(res.needsBaseConfirmation).toBe(true);
    expect(signAs).not.toHaveBeenCalled();
  });

  it("merges onto a list only the answering relay holds, rather than replacing it", async () => {
    relayList.push("wss://two");
    deadRelays.add("wss://two");
    relayOnlyHas.set("wss://one|3", [listEvent(3, [OTHER])]);

    const res = await social.followPubkeys([THEM]);

    expect(res.success).toBe(true);
    expect(signedPubkeys()).toEqual([OTHER, THEM]);
  });

  it("warms the outbox list and retries before giving up", async () => {
    // The first fetch (hardcoded profile relays) finds nothing; the warm makes
    // the user's real write relays reachable, and the retry finds the list.
    fetchOutboxRelayList.mockImplementationOnce(async () => {
      relayHas.set(3, [listEvent(3, [OTHER])]);
      return undefined;
    });

    const res = await social.followPubkeys([THEM]);

    expect(fetchOutboxRelayList).toHaveBeenCalledTimes(1);
    expect(res.success).toBe(true);
    expect(signedPubkeys()).toEqual([OTHER, THEM]); // merged, not from scratch
  });

  it("creates the list once the user has explicitly confirmed", async () => {
    const res = await social.followPubkeys([THEM], { allowFromScratch: true });

    expect(res.success).toBe(true);
    expect(signedPubkeys()).toEqual([THEM]);
  });

  it("never asks a key created in this app for confirmation", async () => {
    createdInApp.mockReturnValue(true);

    const res = await social.followPubkeys([THEM]);

    expect(res.success).toBe(true);
    expect(res.needsBaseConfirmation).toBeUndefined();
    expect(fetchOutboxRelayList).not.toHaveBeenCalled();
    expect(signedPubkeys()).toEqual([THEM]);
  });

  it("applies the same guard to a single follow", async () => {
    deadRelays.add("wss://one");
    const refused = await social.followUser(THEM, null);
    deadRelays.clear();
    expect(refused.success).toBe(false);
    expect(refused.needsBaseConfirmation).toBe(true);
    expect(signAs).not.toHaveBeenCalled();

    const confirmed = await social.followUser(THEM, null, { allowFromScratch: true });
    expect(confirmed.success).toBe(true);
    expect(signedPubkeys()).toEqual([THEM]);
  });

  it("merges onto a recovered base handed in as cachedBase, even with quiet relays", async () => {
    // The relays answer nothing and the floor write may have failed — the
    // explicitly-passed base alone must be enough to avoid the dialog loop.
    const res = await social.followPubkeys([THEM], { cachedBase: listEvent(3, [OTHER]) as never });

    expect(res.success).toBe(true);
    expect(res.needsBaseConfirmation).toBeUndefined();
    expect(signedPubkeys()).toEqual([OTHER, THEM]);
  });

  it("a known floor still beats everything — refusal, not a dialog", async () => {
    // The store has a count but no usable event (corrupt row): unsafe wins and
    // the outcome is a retryable failure, never a from-scratch confirmation.
    localStorage.setItem(
      `brainstorm_known_follows:${ME}`,
      JSON.stringify({ event: { tags: [["p", OTHER]] }, count: 5, updated_at: 1 }),
    );

    const res = await social.followPubkeys([THEM]);

    expect(res.success).toBe(false);
    expect(res.needsBaseConfirmation).toBeUndefined();
    expect(signAs).not.toHaveBeenCalled();
  });
});

describe("following several at once", () => {
  it("merges them into the base in one signed event", async () => {
    relayHas.set(3, [listEvent(3, [OTHER])]);

    const res = await social.followPubkeys([THEM, "d".repeat(64)]);

    expect(res.success).toBe(true);
    expect(signAs).toHaveBeenCalledTimes(1);
    expect(signedPubkeys()).toEqual([OTHER, THEM, "d".repeat(64)]);
  });

  it("skips the ones already there", async () => {
    relayHas.set(3, [listEvent(3, [OTHER, THEM])]);

    await social.followPubkeys([THEM, "d".repeat(64)]);

    expect(signedPubkeys()).toEqual([OTHER, THEM, "d".repeat(64)]);
  });

  it("reports that the server took the list in", async () => {
    relayHas.set(3, [listEvent(3, [OTHER])]);

    const res = await social.followPubkeys([THEM]);

    expect(await res.followList).toBe("ingested");
  });

  it("says nothing new reached the server when every pick is already followed", async () => {
    relayHas.set(3, [listEvent(3, [OTHER, THEM])]);

    const res = await social.followPubkeys([THEM]);

    expect(res.success).toBe(true);
    expect(await res.followList).toBe("unchanged");
    expect(signAs).not.toHaveBeenCalled();
    expect(submitFollowList).not.toHaveBeenCalled();
  });

  it("answers once the relays took the list, while the server is still taking it in", async () => {
    relayHas.set(3, [listEvent(3, [OTHER])]);
    let take!: () => void;
    submitFollowList.mockReturnValueOnce(new Promise((resolve) => (take = () => resolve(undefined))));

    const res = await social.followPubkeys([THEM]);
    expect(res.success).toBe(true);
    const settled = vi.fn();
    void res.followList!.then(settled);
    await new Promise((r) => setTimeout(r, 0));
    expect(settled).not.toHaveBeenCalled();

    take();
    expect(await res.followList).toBe("ingested");
  });

  it("a rate-limited ingest is a failed one, tried once", async () => {
    relayHas.set(3, [listEvent(3, [OTHER])]);
    const { ApiError } = await import("@/services/api"); // the fresh instance after resetModules
    submitFollowList.mockRejectedValueOnce(new ApiError("slow down", 429));

    const res = await social.followPubkeys([THEM]);

    expect(res.success).toBe(true);
    expect(await res.followList).toBe("notIngested");
    expect(submitFollowList).toHaveBeenCalledTimes(1);
  });
});

/**
 * Recovery from a user-named relay — the one path where events enter the app
 * from a relay the user typed rather than one we ship. Nothing may be kept
 * unless it cryptographically proves to be the Account's own list, which is why
 * these events are signed for real instead of carrying the file's fake sigs.
 */
describe("recovering a follow list from a named relay", () => {
  const MY_RELAY = "wss://my.relay";
  const sk = generateSecretKey();
  const PK = getPublicKey(sk);

  const signList = (kind: number, pubkeys: string[], key = sk, created_at = 100) =>
    finalizeEvent({ kind, created_at, tags: pubkeys.map((pk) => ["p", pk]), content: "" }, key);

  /** The fire-and-forget backend ingest needs a tick to land before asserting. */
  const settle = () => new Promise((r) => setTimeout(r, 0));

  it("recovers a verified list: floor + store + backend ingest, and no publish", async () => {
    relayOnlyHas.set(`${MY_RELAY}|3`, [signList(3, [OTHER, THEM])]);

    const res = await social.recoverFollowListFromRelay(PK, MY_RELAY);

    expect(res).toMatchObject({ found: true, follows: 2 });
    const { loadKnownFollowList } = await import("@/lib/followStore");
    expect(loadKnownFollowList(PK)?.count).toBe(2);
    expect(storeAdd).toHaveBeenCalledWith(expect.objectContaining({ kind: 3 }));
    await settle();
    expect(submitFollowList).toHaveBeenCalledTimes(1);
    // API submit only — recovery never publishes; the merge that follows does.
    expect(publishToRelays).not.toHaveBeenCalled();
    expect(signAs).not.toHaveBeenCalled();
  });

  it("normalizes the typed URL before asking the pool", async () => {
    relayOnlyHas.set(`${MY_RELAY}|3`, [signList(3, [OTHER])]);

    const res = await social.recoverFollowListFromRelay(PK, `  ${MY_RELAY}/  `);

    expect(res).toMatchObject({ found: true, follows: 1 });
  });

  it("rejects a forged copy and keeps nothing", async () => {
    // Off the wire, as a relay sends it: JSON carries no mark from having been signed here.
    relayOnlyHas.set(`${MY_RELAY}|3`, [JSON.parse(JSON.stringify({ ...signList(3, [OTHER]), sig: "f".repeat(128) }))]);

    const res = await social.recoverFollowListFromRelay(PK, MY_RELAY);

    expect(res).toMatchObject({ found: false, error: expect.stringContaining("invalid copy") });
    const { loadKnownFollowList } = await import("@/lib/followStore");
    expect(loadKnownFollowList(PK)).toBeNull();
    expect(storeAdd).not.toHaveBeenCalled();
    await settle();
    expect(submitFollowList).not.toHaveBeenCalled();
  });

  it("rejects a validly-signed list that belongs to someone else", async () => {
    // The `authors` filter is a request; a hostile relay answers with whatever
    // it likes. A stranger's real signature must not count as ours.
    relayOnlyHas.set(`${MY_RELAY}|3`, [signList(3, [OTHER], generateSecretKey())]);

    const res = await social.recoverFollowListFromRelay(PK, MY_RELAY);

    expect(res).toMatchObject({ found: false, error: expect.stringContaining("invalid copy") });
    expect(storeAdd).not.toHaveBeenCalled();
  });

  it("reads an answering-but-empty relay as not-found, with no error", async () => {
    const res = await social.recoverFollowListFromRelay(PK, MY_RELAY);

    expect(res).toEqual({ found: false });
  });

  it("reads a refused connection as an error, distinct from not-found", async () => {
    deadRelays.add(MY_RELAY);

    const res = await social.recoverFollowListFromRelay(PK, MY_RELAY);

    expect(res).toMatchObject({ found: false, error: expect.stringContaining("reach") });
  });

  it("refuses a non-relay URL without touching the network", async () => {
    const res = await social.recoverFollowListFromRelay(PK, "https://not-a.relay");

    expect(res).toMatchObject({ found: false, error: expect.stringContaining("wss://") });
    expect(poolRequest).not.toHaveBeenCalled();
  });

  it("treats a signed empty list as found — proof the from-scratch shape is safe", async () => {
    relayOnlyHas.set(`${MY_RELAY}|3`, [signList(3, [])]);

    const res = await social.recoverFollowListFromRelay(PK, MY_RELAY);

    expect(res).toMatchObject({ found: true, follows: 0 });
  });

  it("keeps a verified kind-10002 riding along, so the merge finds the real write relays", async () => {
    relayOnlyHas.set(`${MY_RELAY}|3`, [signList(3, [OTHER])]);
    relayOnlyHas.set(`${MY_RELAY}|10002`, [
      finalizeEvent({ kind: 10002, created_at: 100, tags: [["r", "wss://mine"]], content: "" }, sk),
    ]);

    await social.recoverFollowListFromRelay(PK, MY_RELAY);

    expect(storeAdd).toHaveBeenCalledWith(expect.objectContaining({ kind: 10002 }));
  });

  it("drops a forged kind-10002 even when the kind-3 is genuine", async () => {
    relayOnlyHas.set(`${MY_RELAY}|3`, [signList(3, [OTHER])]);
    relayOnlyHas.set(`${MY_RELAY}|10002`, [
      finalizeEvent({ kind: 10002, created_at: 100, tags: [["r", "wss://evil"]], content: "" }, generateSecretKey()),
    ]);

    const res = await social.recoverFollowListFromRelay(PK, MY_RELAY);

    expect(res).toMatchObject({ found: true });
    expect(storeAdd).not.toHaveBeenCalledWith(expect.objectContaining({ kind: 10002 }));
  });
});

describe("unfollowing several at once", () => {
  it("takes them off in one signed event and leaves the rest", async () => {
    relayHas.set(3, [listEvent(3, [OTHER, THEM, NEWER])]);
    const res = await social.unfollowPubkeys([OTHER, NEWER, "8".repeat(64)]);
    expect(res).toMatchObject({ success: true, changed: [OTHER, NEWER] });
    expect(signedPubkeys()).toEqual([THEM]);
    expect(signAs).toHaveBeenCalledTimes(1);
  });

  it("hands back the tags it took, and following by them puts the name and the relay back", async () => {
    const theirs = ["p", THEM, "wss://her.example/", "Annie"];
    const list = { ...listEvent(3, [OTHER]), tags: [["p", OTHER], theirs] };
    relayHas.set(3, [list as never]);
    const { removed } = await social.unfollowPubkeys([THEM]);
    expect(removed).toEqual([theirs]);
    signAs.mockClear();
    relayHas.set(3, [listEvent(3, [OTHER])]);
    await social.followPubkeys([THEM], { tags: removed });
    expect((signAs.mock.calls[0] as unknown as [unknown, { tags: string[][] }])[1].tags).toContainEqual(theirs);
  });
});

describe("muting", () => {
  it("mutes and unmutes several in one signed event each, and says whom it changed", async () => {
    relayHas.set(10000, [listEvent(10000, [OTHER])]);
    expect(await social.mutePubkeys([OTHER, THEM, NEWER])).toMatchObject({ success: true, changed: [THEM, NEWER] });
    expect(signedPubkeys()).toEqual([OTHER, THEM, NEWER]);
    expect(await social.unmutePubkeys([OTHER, "8".repeat(64)])).toMatchObject({ success: true, changed: [OTHER] });
    expect(signAs).toHaveBeenCalledTimes(2);
  });

  it("adds a pubkey to the existing list", async () => {
    relayHas.set(10000, [listEvent(10000, [OTHER])]);

    const res = await social.muteUser(THEM);

    expect(res.success).toBe(true);
    expect(signedPubkeys()).toEqual([OTHER, THEM]);
  });

  it("removes one on unmute", async () => {
    relayHas.set(10000, [listEvent(10000, [OTHER, THEM])]);

    const res = await social.unmuteUser(THEM);

    expect(res.success).toBe(true);
    expect(signedPubkeys()).toEqual([OTHER]);
  });

  /**
   * The list the screen holds can be the one restored from the device at boot —
   * as old as the last visit. Building on it would publish over the newer list
   * on the relays and undo every mute made elsewhere since.
   */
  it("builds on the relays' list when it is newer than the one the screen holds", async () => {
    relayHas.set(10000, [listEvent(10000, [OTHER, NEWER], 200)]);

    const res = await social.muteUser(THEM, listEvent(10000, [OTHER], 100) as never);

    expect(res.success).toBe(true);
    expect(signedPubkeys()).toEqual([OTHER, NEWER, THEM]);
  });

  it("and on unmute", async () => {
    relayHas.set(10000, [listEvent(10000, [OTHER, NEWER, THEM], 200)]);

    const res = await social.unmuteUser(THEM, listEvent(10000, [OTHER, THEM], 100) as never);

    expect(res.success).toBe(true);
    expect(signedPubkeys()).toEqual([OTHER, NEWER]);
  });

  it("keeps the screen's list when it is the newer one — our own publish, relays not caught up", async () => {
    relayHas.set(10000, [listEvent(10000, [OTHER], 100)]);

    await social.muteUser(THEM, listEvent(10000, [OTHER, NEWER], 200) as never);

    expect(signedPubkeys()).toEqual([OTHER, NEWER, THEM]);
  });

  it("refuses when the mute list could not be read, rather than replacing it", async () => {
    deadRelays.add("wss://one");

    const res = await social.muteUser(THEM);

    expect(res.success).toBe(false);
    expect(signAs).not.toHaveBeenCalled();
  });

  /**
   * A brand-new account has no kind-10000 anywhere. When the relays answer and
   * none holds one, that is proof rather than silence, as for a first follow list:
   * the first mute list starts empty.
   */
  it("creates the first mute list when the relays answered and none has one", async () => {
    const res = await social.muteUser(THEM);

    expect(res.success).toBe(true);
    expect(signedPubkeys()).toEqual([THEM]);
  });

  it("creates the first mute list for a key minted here, even with the relays down", async () => {
    deadRelays.add("wss://one");
    createdInApp.mockReturnValue(true);

    const res = await social.muteUser(THEM);

    expect(res.success).toBe(true);
    expect(signedPubkeys()).toEqual([THEM]);
  });

  it("still refuses when more relays stayed silent than answered", async () => {
    relayList.push("wss://two", "wss://three");
    deadRelays.add("wss://two");
    deadRelays.add("wss://three");

    const res = await social.muteUser(THEM);

    expect(res.success).toBe(false);
    expect(signAs).not.toHaveBeenCalled();
  });

  /**
   * A kind-10000 carries more than `p` tags — muted threads, words and hashtags
   * live there too, and a wholesale replace that only understood `p` would drop
   * every one of them.
   */
  it("leaves muted words and threads alone", async () => {
    const withExtras = {
      ...listEvent(10000, [OTHER]),
      tags: [
        ["p", OTHER],
        ["word", "spam"],
        ["t", "nsfw"],
        ["e", "f".repeat(64)],
      ],
    };
    relayHas.set(10000, [withExtras]);

    await social.muteUser(THEM);

    expect(signedTags()).toEqual(
      expect.arrayContaining([
        ["word", "spam"],
        ["t", "nsfw"],
        ["e", "f".repeat(64)],
      ]),
    );
  });
});
