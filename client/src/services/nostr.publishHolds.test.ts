/**
 * What we publish, we hold: a successful publish lands in the EventStore, so a
 * store-first read in the same session sees our own write, not the copy it
 * loaded earlier.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NostrEvent } from "nostr-tools";

type Ok = { ok: boolean; from: string; message: string };
const relayPublish = vi.fn(async (url: string, _opts?: { timeout?: number }): Promise<Ok> => ({
  ok: true,
  from: url,
  message: "",
}));
const add = vi.fn((e: unknown) => e);

vi.mock("@/lib/relayPool", () => ({
  pool: {
    relay: (url: string) => ({
      publish: (_e: unknown, opts?: { timeout?: number }) => (opts ? relayPublish(url, opts) : relayPublish(url)),
    }),
  },
}));
vi.mock("@/lib/eventStore", () => ({
  // lib/eventStore's verified-deletion seam (useStoreEvents reads it): nothing deleted here.
  isDeleted: () => false,
  deletions$: { subscribe: () => ({ unsubscribe: () => {} }) },
  eventStore: {
    getReplaceable: () => undefined,
    getEvent: () => undefined,
    add: (e: unknown) => add(e),
  },
}));
vi.mock("@/lib/loaders", () => ({
  addressLoader: () => ({ subscribe: () => ({ unsubscribe: () => {} }) }),
  idLoader: () => ({ subscribe: () => ({ unsubscribe: () => {} }) }),
  loadReplaceable: async () => undefined,
}));
vi.mock("@/lib/relays", () => ({
  PROFILE_RELAYS: ["wss://one.example/", "wss://two.example/"],
  CONTENT_RELAYS: ["wss://one.example/"],
  SEARCH_RELAY: "wss://search.example/",
}));

import { publishToRelays } from "./nostr";
import { resetRelayRoutingCache } from "@/lib/relayRouting";

const signed = {
  id: "2".repeat(64),
  kind: 30078,
  pubkey: "a".repeat(64),
  created_at: 1,
  tags: [["d", "x"]],
  content: "{}",
  sig: "s",
} as NostrEvent;

const fail = (from: string): Ok => ({ ok: false, from, message: "blocked" });

beforeEach(() => {
  vi.clearAllMocks();
  relayPublish.mockReset();
  relayPublish.mockImplementation(async (from) => ({ ok: true, from, message: "" }));
  resetRelayRoutingCache();
});

describe("publishToRelays holds what it published", () => {
  it("adds the event once a relay accepts it", async () => {
    expect((await publishToRelays(signed)).success).toBe(true);
    expect(add).toHaveBeenCalledWith(signed);
  });

  it("adds nothing when every relay refuses", async () => {
    relayPublish.mockImplementation(async (url) => fail(url));
    expect((await publishToRelays(signed)).success).toBe(false);
    expect(add).not.toHaveBeenCalled();
  });

  it("adds nothing when every send throws", async () => {
    relayPublish.mockRejectedValue(new Error("down"));
    expect((await publishToRelays(signed)).success).toBe(false);
    expect(add).not.toHaveBeenCalled();
  });

  it("adds the event with a caller's own count too", async () => {
    expect((await publishToRelays(signed, [], { need: 1, timeoutMs: 50 })).success).toBe(true);
    expect(add).toHaveBeenCalledWith(signed);
  });

  it("tells a no from no answer", async () => {
    relayPublish.mockImplementation(async (url) => fail(url));
    expect((await publishToRelays(signed, [], { need: 1, timeoutMs: 50 })).unanswered).toBe(false);
    relayPublish.mockImplementation(() => new Promise(() => {}));
    expect(await publishToRelays(signed, [], { need: 1, timeoutMs: 50 })).toMatchObject({
      success: false,
      unanswered: true,
    });
  });

  /** One relay that takes it, and others that never say a word. */
  const silentBut = (...taking: string[]) =>
    relayPublish.mockImplementation((from) =>
      taking.includes(from) ? Promise.resolve({ ok: true, from, message: "" }) : new Promise(() => {}),
    );

  it("answers, and holds it, once two relays took it, whatever the slowest does", async () => {
    silentBut("wss://one.example/", "wss://two.example/");
    const sent = await publishToRelays(signed, ["wss://silent.example/"]);
    expect(sent).toMatchObject({ success: true, accepted: 2, total: 3 });
    expect(add).toHaveBeenCalledWith(signed);
    expect(relayPublish).toHaveBeenCalledWith("wss://silent.example/", { timeout: 30_000 }); // still sent it
  });

  // Passed the wait as the library's own timeout, a relay still connecting at 8 s was never sent it.
  it("stops waiting without cutting the send short, and says it may still go through", async () => {
    silentBut();
    const sent = await publishToRelays(signed, [], { timeoutMs: 20 });
    expect(sent).toMatchObject({ success: false, unanswered: true });
    expect(sent.error).toMatch(/may still go through/);
    for (const [, opts] of relayPublish.mock.calls) expect(opts?.timeout).toBe(30_000);
  });

  it("gives silent relays eight seconds where fewer than two took it", async () => {
    vi.useFakeTimers();
    try {
      silentBut("wss://one.example/");
      const settled = vi.fn();
      const sending = publishToRelays(signed).then((r) => (settled(), r));
      await vi.advanceTimersByTimeAsync(7900);
      expect(settled).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(200);
      expect(await sending).toMatchObject({ success: true, accepted: 1, total: 2 });
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("a slow relay is not a failure", () => {
  const after = (ms: number, ok: Ok) => new Promise<Ok>((r) => setTimeout(() => r(ok), ms));
  const answered = async (sending: ReturnType<typeof publishToRelays>, ms: number) => {
    let out: Awaited<typeof sending> | undefined;
    void sending.then((r) => (out = r));
    await vi.advanceTimersByTimeAsync(ms);
    return out;
  };
  beforeEach(() => {
    vi.useFakeTimers();
    return () => vi.useRealTimers();
  });

  it("nothing is said while none has answered, and the first to take it after 8 s is a success", async () => {
    relayPublish.mockImplementation((url) => after(12_000, { ok: true, from: url, message: "" }));
    const sending = publishToRelays(signed);
    expect(await answered(sending, 9000)).toBeUndefined();
    expect(await answered(sending, 3500)).toMatchObject({ success: true });
    expect(add).toHaveBeenCalledWith(signed);
  });

  it("no answer at all is unanswered, the relay library's own timeout included", async () => {
    relayPublish.mockImplementation((url) => after(10_000, { ok: false, from: url, message: "Timeout" }));
    const out = await answered(publishToRelays(signed), 10_500);
    expect(out).toMatchObject({ success: false, unanswered: true });
    expect(out!.error).toMatch(/haven't answered yet/);
  });

  it("a caller with its own limit hears by then", async () => {
    relayPublish.mockImplementation(() => new Promise(() => {}));
    expect(await answered(publishToRelays(signed, [], { need: 2, timeoutMs: 6000 }), 6100)).toMatchObject({
      success: false,
      unanswered: true,
    });
  });
});
