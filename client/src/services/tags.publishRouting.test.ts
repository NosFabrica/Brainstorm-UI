import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NostrEvent } from "nostr-tools";

/**
 * Where a TAG PUBLISH goes: the hub ∪ the author's own write relays, per the
 * kit's routing rule, and nothing else.
 *
 * The app's general publish path floors every event with `PROFILE_RELAYS`.
 * That floor is right for a note and wrong here — it scatters assertions
 * across five general relays no tag reader queries, and it overrides a user
 * who narrowed their set in Settings.
 */

const VIEWER = "a".repeat(64);
const HUB = "wss://hub.example/";

const published = vi.hoisted(() => ({
  relays: [] as string[],
  /** What a relay answers, when not an OK: a refusal, or a promise that never comes. */
  answers: {} as Record<string, unknown>,
}));
const store = vi.hoisted(() => ({ held: new Map<string, unknown>(), added: [] as unknown[] }));

// Reads that must be answered go through the same fake relay (services/tags/answered).
vi.mock("@/services/tags/answered", async () => ({
  fetchAnswered: (await import("@/services/nostr")).fetchEventsByFilter,
}));
vi.mock("@/services/nostr", () => ({
  pool: {
    publish: async (relays: string[]) => {
      published.relays.push(...relays);
      return Promise.all(relays.map((from) => published.answers[from] ?? { ok: true, from, message: "" }));
    },
  },
  fetchEventsByFilter: async () => [],
  fetchProfileMap: async () => new Map(),
  hasLocalSecretKey: () => false,
  publishToRelays: async () => ({ success: true }),
}));

vi.mock("@/accounts/signing", () => ({
  activeAccount: () => ({ pubkey: VIEWER }),
  requireActiveAccount: () => ({ pubkey: VIEWER }),
  signAs: async (_a: unknown, t: Record<string, unknown>) => ({ ...t, pubkey: VIEWER, id: "e".repeat(64) }),
}));

vi.mock("@/config/tagging", async (original) => ({
  ...(await original<typeof import("@/config/tagging")>()),
  tagRelays: () => [HUB],
}));

vi.mock("@/lib/eventStore", () => ({
  // lib/eventStore's verified-deletion seam (useStoreEvents reads it): nothing deleted here.
  isDeleted: () => false,
  deletions$: { subscribe: () => ({ unsubscribe: () => {} }) },
  eventStore: {
    getReplaceable: (kind: number, pubkey: string) => store.held.get(`${kind}:${pubkey}`),
    getEvent: () => undefined,
    add: (event: unknown) => (store.added.push(event), event),
    getByFilters: () => [],
    getTimeline: () => [],
  },
}));
vi.mock("@/lib/loaders", () => ({
  addressLoader: () => ({ subscribe: () => ({ unsubscribe() {} }) }),
  idLoader: () => ({ subscribe: () => ({ unsubscribe() {} }) }),
  loadReplaceable: async () => undefined,
}));
vi.mock("@/lib/relays", () => ({
  PROFILE_RELAYS: ["wss://default-one.example/", "wss://default-two.example/"],
  CONTENT_RELAYS: ["wss://default-one.example/"],
}));

const relayList = (): NostrEvent =>
  ({
    id: "1".repeat(64),
    kind: 10002,
    pubkey: VIEWER,
    created_at: 1,
    content: "",
    sig: "s",
    tags: [["r", "wss://mine.example", "write"]],
  }) as NostrEvent;

async function pin() {
  const { pinTag } = await import("./tags");
  const { resetRelayRoutingCache } = await import("@/lib/relayRouting");
  resetRelayRoutingCache();
  await pinTag({ authorPubkey: VIEWER, slug: "musician", tagEventId: "f".repeat(64) });
  return published.relays;
}

beforeEach(() => {
  vi.clearAllMocks();
  published.relays = [];
  published.answers = {};
  store.held.clear();
  store.added = [];
});

describe("which relays a tag publish reaches", () => {
  it("is the hub plus the author's own write relays", async () => {
    store.held.set(`10002:${VIEWER}`, relayList());

    const relays = await pin();

    expect(relays).toContain(HUB);
    expect(relays).toContain("wss://mine.example/");
  });

  /** The floor the general publish path adds has no business on this surface. */
  it("does not scatter the assertion across the app's default relays", async () => {
    store.held.set(`10002:${VIEWER}`, relayList());

    const relays = await pin();

    expect(relays).not.toContain("wss://default-one.example/");
    expect(relays).not.toContain("wss://default-two.example/");
  });

  /** A user who narrowed their set in Settings must not be widened past it. */
  it("is the hub alone for an author with no relay list", async () => {
    expect(await pin()).toEqual([HUB]);
  });
});

describe("how long a tag publish is waited for", () => {
  const never = new Promise(() => {});
  const refused = { ok: false, message: "blocked: not here" };
  const listOf = (...urls: string[]) => ({ ...relayList(), tags: urls.map((url) => ["r", url, "write"]) });

  it("ends with the hub and one of the author's relays; a silent one is still sent to", async () => {
    store.held.set(`10002:${VIEWER}`, listOf("wss://mine.example", "wss://slow.example"));
    published.answers["wss://slow.example/"] = never;
    expect(await pin()).toContain("wss://slow.example/");
    expect(store.added).toHaveLength(1);
  });

  it("is not done while the hub, which every reader asks, hasn't answered", async () => {
    store.held.set(`10002:${VIEWER}`, relayList());
    let answer: (a: unknown) => void = () => {};
    published.answers[HUB] = new Promise((r) => (answer = r));
    let done = false;
    const pinned = pin().then(() => (done = true));
    await new Promise((r) => setTimeout(r, 20));
    expect(done).toBe(false);
    answer({ ok: true });
    await pinned;
  });

  it("succeeds when one side refuses, and fails, storing nothing, when nobody takes it", async () => {
    store.held.set(`10002:${VIEWER}`, relayList());
    published.answers[HUB] = refused;
    await pin();
    store.added = [];
    published.answers["wss://mine.example/"] = refused;
    await expect(pin()).rejects.toThrow("blocked: not here");
    expect(store.added).toHaveLength(0);
  });
});

// A review (kind 34259) is not a list event: the hub refuses it. It goes to the reviewer's own write
// relays and the index, where the other apps read reviews (the places and books contracts).
describe("which relays a review publish reaches", () => {
  const INDEX = "wss://search.example/";
  const review = { id: "9".repeat(64), kind: 34259, pubkey: VIEWER, created_at: 1, content: "", tags: [], sig: "s" };
  const publish = async () => {
    const { publishToOutbox } = await import("./tags");
    const { resetRelayRoutingCache } = await import("@/lib/relayRouting");
    resetRelayRoutingCache();
    await publishToOutbox(review, [INDEX]);
    return published.relays;
  };

  it("is the author's own write relays and the index, never the hub", async () => {
    store.held.set(`10002:${VIEWER}`, relayList());
    const relays = await publish();
    expect(relays).toContain("wss://mine.example/");
    expect(relays).toContain(INDEX);
    expect(relays).not.toContain(HUB);
  });

  it("is the index alone for an author with no relay list", async () => {
    expect(await publish()).toEqual([INDEX]);
  });
});
