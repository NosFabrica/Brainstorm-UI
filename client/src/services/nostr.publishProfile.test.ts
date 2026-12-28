// @vitest-environment node
/**
 * `publishProfile` retries because propagation is often thin — a kind-0 that only
 * one relay accepted may as well not exist to the clients that read from the
 * others. The retry is about the relays, so it must not drag the signer back in
 * with it: re-signing meant a profile save against an unresponsive bunker cost
 * three approval prompts and three 30-second deadlines before it gave up.
 *
 * Node, not jsdom: the events are really signed so the store will verify them,
 * and jsdom's foreign-realm Uint8Array fails @noble's checks (see `test/setup.ts`).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EMPTY } from "rxjs";
import { finalizeEvent, getPublicKey } from "nostr-tools/pure";

/** A send to a set of relays: the pool's own, or one round of publishToRelays' sends, one relay each. */
const publish = vi.fn();
const signAs = vi.fn();
const activeAccount = vi.fn();
const cachedFor: { pubkey?: string } = {};

vi.mock("@/lib/relayPool", () => ({
  // `request` answers nothing rather than being absent: the relay-list lookup
  // this file's flows make goes through the address loader, and a pool without
  // it throws from inside the loading sequence rather than returning empty.
  pool: {
    publish: (...args: unknown[]) => publish(...args),
    relay: (url: string) => ({ publish: (event: unknown) => sendTo(url, event) }),
    request: () => EMPTY,
  },
}));

vi.mock("@/accounts/signing", async (original) => ({
  ...(await original<typeof import("@/accounts/signing")>()),
  activeAccount: () => activeAccount(),
  signAs: (...args: unknown[]) => signAs(...args),
}));

/** Really signed: what the publish stores has to survive the store's own verify. */
const SECRET = new Uint8Array(32).fill(1);
const PUBKEY = getPublicKey(SECRET);
const OTHER = "b".repeat(64);

/** What the relays answer: one relay accepting is "thin", two is enough. */
const accepted = (n: number) => Array.from({ length: 3 }, (_, i) => ({ ok: i < n, from: `wss://r${i}`, message: "" }));

/** One relay's turn in a round: the round is recorded once, and its nth relay gets the nth answer. */
let round: { event: unknown; urls: string[]; answers: Promise<unknown> } | null = null;
async function sendTo(url: string, event: unknown) {
  if (!round || round.event !== event || round.urls.includes(url)) {
    const urls: string[] = [];
    round = { event, urls, answers: Promise.resolve(publish(urls, event)) };
  }
  const { urls, answers } = round;
  const at = urls.push(url) - 1;
  return ((await answers) as unknown[])[at] ?? { ok: false, from: url, message: "" };
}

let nostr: typeof import("./nostr");

beforeEach(async () => {
  vi.clearAllMocks();
  vi.resetModules();
  vi.useFakeTimers();
  round = null;
  delete cachedFor.pubkey;
  activeAccount.mockReturnValue({ pubkey: PUBKEY, type: "test" });
  signAs.mockImplementation(async (_account: unknown, template: { kind: number }) =>
    finalizeEvent({ created_at: 0, tags: [], content: "", ...template } as never, SECRET),
  );
  nostr = await import("./nostr");
});
afterEach(() => vi.useRealTimers());

/**
 * Only the kind-0. A successful save also refreshes the NIP-65 outbox list, which
 * is its own event and its own signature — counting both would measure the wrong
 * thing.
 */
const ofKind = (calls: unknown[][], kind: number) =>
  calls.filter((call) => (call[1] as { kind: number })?.kind === kind);
const profilePublishes = () => ofKind(publish.mock.calls, 0);
const profileSignings = () => ofKind(signAs.mock.calls, 0);

/** Run the publish out, letting the backoff timers fire. */
async function settle<T>(pending: Promise<T>): Promise<T> {
  await vi.runAllTimersAsync();
  return pending;
}

describe("saving a profile that the relays barely accept", () => {
  it("signs once, however many times it has to publish", async () => {
    publish.mockResolvedValue(accepted(1)); // thin, every time

    await settle(nostr.publishProfile({ name: "ana" }));

    expect(profilePublishes()).toHaveLength(3); // the first, plus both backoffs
    expect(profileSignings()).toHaveLength(1);
  });

  it("stops as soon as it has landed broadly enough", async () => {
    publish.mockResolvedValue(accepted(2));

    await settle(nostr.publishProfile({ name: "ana" }));

    expect(profilePublishes()).toHaveLength(1);
  });

  it("republishes the very event it signed, rather than a fresh one", async () => {
    publish.mockResolvedValue(accepted(1));

    await settle(nostr.publishProfile({ name: "ana" }));

    const sent = profilePublishes().map((call) => call[1]);
    expect(new Set(sent).size).toBe(1);
  });

  /**
   * The store outranks the display cache and is store-first, so a save the store
   * never hears about reverts on the next render and stays reverted until reload.
   */
  it("puts what it published in the store, for both events", async () => {
    publish.mockResolvedValue(accepted(2));

    await settle(nostr.publishProfile({ name: "ana" }));

    expect(nostr.eventStore.getReplaceable(0, PUBKEY)?.content).toContain("ana");
    expect(nostr.eventStore.getReplaceable(10002, PUBKEY)).toBeTruthy();
  });

  it("leaves the store alone when the relays all refuse", async () => {
    publish.mockResolvedValue(accepted(0));

    await settle(nostr.publishProfile({ name: "ana" }));

    expect(nostr.eventStore.getReplaceable(0, PUBKEY)).toBeUndefined();
  });

  it("gives up without publishing at all when the signer refuses", async () => {
    signAs.mockRejectedValue(new Error("User rejected"));

    const res = await settle(nostr.publishProfile({ name: "ana" }));

    expect(publish).not.toHaveBeenCalled();
    expect(res.success).toBe(false);
  });
});

/**
 * A profile save also makes sure the account has a discoverable NIP-65 list. It
 * used to do that by signing a fresh kind-10002 carrying this app's five
 * defaults — and kind 10002 is REPLACEABLE, so a user who had curated their
 * relays in another client lost that list the first time they edited their bio
 * here, and every outbox-model client then routed them to our defaults.
 */
describe("the relay list a profile save touches", () => {
  const existingList = () =>
    finalizeEvent(
      {
        kind: 10002,
        created_at: 1,
        tags: [
          ["r", "wss://theirs.example", "write"],
          ["r", "wss://theirs-in.example", "read"],
        ],
        content: "",
      } as never,
      SECRET,
    );

  it("re-broadcasts the list the user already has, rather than replacing it", async () => {
    publish.mockResolvedValue(accepted(2));
    const theirs = existingList();
    nostr.eventStore.add(theirs as never);

    await settle(nostr.publishProfile({ name: "ana" }));

    // Not signed again: same event, same id, no signer prompt, nothing lost.
    expect(ofKind(signAs.mock.calls, 10002)).toHaveLength(0);
    const sent = ofKind(publish.mock.calls, 10002).map((call) => (call[1] as { id: string }).id);
    expect(sent).toEqual([theirs.id]);
    expect(nostr.eventStore.getReplaceable(10002, PUBKEY)?.tags).toContainEqual(["r", "wss://theirs.example", "write"]);
  });

  it("re-broadcasts it to their own write relays as well as ours", async () => {
    publish.mockResolvedValue(accepted(2));
    nostr.eventStore.add(existingList() as never);

    await settle(nostr.publishProfile({ name: "ana" }));

    expect(ofKind(publish.mock.calls, 10002)[0]?.[0]).toContain("wss://theirs.example/");
  });

  it("publishes a starting list only for a user who has none", async () => {
    publish.mockResolvedValue(accepted(2));

    await settle(nostr.publishProfile({ name: "ana" }));

    expect(ofKind(signAs.mock.calls, 10002)).toHaveLength(1);
  });
});

/**
 * The backoff runs for seconds, which is long enough to switch accounts. Both the
 * signature and the cache write have to belong to whoever asked, not to whoever
 * happens to be Active when the relays finally answer.
 */
describe("switching accounts while a profile save is in flight", () => {
  it("republishes the outbox list as the same account, not the one that arrived", async () => {
    publish.mockResolvedValue(accepted(2));

    const pending = nostr.publishProfile({ name: "ana" });
    activeAccount.mockReturnValue({ pubkey: OTHER, type: "test" });
    await settle(pending);

    // the kind-10002 fires after the profile lands; it must carry the same key
    const relayListSignings = ofKind(signAs.mock.calls, 10002);
    expect(relayListSignings).toHaveLength(1);
    expect(relayListSignings[0]?.[0]).toMatchObject({ pubkey: PUBKEY });
  });

  it("signs as the account that asked, not the one that arrives mid-flight", async () => {
    publish.mockResolvedValue(accepted(1));

    const pending = nostr.publishProfile({ name: "ana" });
    activeAccount.mockReturnValue({ pubkey: OTHER, type: "test" });
    await settle(pending);

    // every signature, not just the first: the old code re-read the Active
    // Account per attempt, so the retries signed as whoever had arrived
    expect(profileSignings().map((call) => (call[0] as { pubkey: string }).pubkey)).toEqual([PUBKEY]);
  });
});
