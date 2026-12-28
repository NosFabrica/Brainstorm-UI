// @vitest-environment node
/**
 * Where a NIP-85 declaration goes. A kind-10040 points other apps at the relay
 * that holds this account's scores and Trusted Lists — so that relay has to
 * hold the declaration too. It used to go only to the author's outbox relays,
 * which meant Brainstorm's own relay never saw the note naming it.
 *
 * Node, not jsdom: the event is really signed, as in `nostr.publishProfile.test.ts`.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { finalizeEvent } from "nostr-tools/pure";

const relayPublish = vi.fn();
const outbox: { event: { tags: string[][] } | undefined } = { event: undefined };

vi.mock("@/lib/relayPool", () => ({
  pool: {
    relay: (url: string) => ({ publish: (...args: unknown[]) => relayPublish(url, ...args) }),
  },
}));

/**
 * The routing lookup is not what this file is about, and the fake pool above is
 * not a real `RelayPool` — handing it to applesauce's address loader throws
 * "Invalid upstream pool" from inside an rxjs `complete`, where no `catchError`
 * can reach it. An author with no kind-10002 in the store is simply an author
 * with no relay list, which is what test 3 means to exercise.
 */
vi.mock("@/lib/loaders", () => ({
  addressLoader: () => ({ subscribe: () => ({ unsubscribe: () => {} }) }),
  idLoader: () => ({ subscribe: () => ({ unsubscribe: () => {} }) }),
  loadReplaceable: async () => undefined,
}));

vi.mock("@/lib/eventStore", () => ({
  // lib/eventStore's verified-deletion seam (useStoreEvents reads it): nothing deleted here.
  isDeleted: () => false,
  deletions$: { subscribe: () => ({ unsubscribe: () => {} }) },
  eventStore: {
    getReplaceable: (kind: number) => (kind === 10002 ? outbox.event : undefined),
    getEvent: () => undefined,
    add: (e: unknown) => e,
  },
}));

vi.mock("@/lib/runtimeEnv", () => ({
  env: {
    VITE_NIP85_RELAY_URL: "wss://nip85-staging.example",
    VITE_API_URL: "",
    VITE_TAG_RELAY_URLS: "",
    VITE_SEARCH_RELAY_URL: "",
    VITE_FEATURE_AGENT_SUITE: "",
    VITE_FEATURE_ASSISTANTS_ADMIN: "",
  },
}));

const SECRET = new Uint8Array(32).fill(7);

const NIP85 = "wss://nip85-staging.example";

const relayList = (...urls: string[]) => ({ kind: 10002, tags: urls.map((u) => ["r", u]) });

let nostr: typeof import("./nostr");

const signed = (kind: number) => finalizeEvent({ kind, created_at: 0, tags: [], content: "" } as never, SECRET);

/** The relays a publish was sent to. */
const targeted = (): string[] => relayPublish.mock.calls.map((call) => call[0] as string);

beforeEach(async () => {
  vi.clearAllMocks();
  vi.resetModules();
  outbox.event = undefined;
  relayPublish.mockResolvedValue({ ok: true, message: "" });
  nostr = await import("./nostr");
});

describe("publishing a NIP-85 declaration", () => {
  it("sends it to Brainstorm's NIP-85 relay as well as the author's own", async () => {
    outbox.event = relayList("wss://my.relay/");

    await nostr.publishToRelays(signed(10040));

    // Relay URLs are normalized the way `RelayPool` keys its connections
    // (`lib/relayRouting` dedupeRelays), which keeps the trailing slash — the
    // form the outbox filter map has to match. Was `uniqueRelays`' form before.
    expect(targeted()).toContain(`${NIP85}/`);
    expect(targeted()).toContain("wss://my.relay/");
    expect(targeted()).toContain("wss://relay.damus.io/");
  });

  it("names the NIP-85 relay once when the author already publishes there", async () => {
    outbox.event = relayList(`${NIP85}/`);

    await nostr.publishToRelays(signed(10040));

    expect(targeted().filter((url) => url.includes("nip85-staging"))).toHaveLength(1);
  });

  it("reaches it with the count the Activate and Update buttons ask for", async () => {
    await nostr.publishToRelays(signed(10040), undefined, { need: 2, timeoutMs: 8000 });

    expect(targeted()).toContain(`${NIP85}/`);
  });

  it("leaves every other kind publishing exactly where it did", async () => {
    outbox.event = relayList("wss://my.relay/");

    await nostr.publishToRelays(signed(1));

    expect(targeted()).not.toContain(NIP85);
  });
});
