/**
 * The schedule's decrypt asks the signer (an extension prompt, a bunker round trip), so it
 * happens once per event and only while the page is shown, and one that failed can be asked
 * again. Reviewers' repro: the ask settling while the first decrypt was out started a
 * second one, with nobody having asked for either.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { finalizeEvent, getPublicKey } from "nostr-tools/pure";
import * as nip44 from "nostr-tools/nip44";

const SECRET = new Uint8Array(32).fill(7);
const PUBKEY = getPublicKey(SECRET);
const ck = nip44.getConversationKey(SECRET, PUBKEY);
const silently = vi.fn();
const unasked = vi.fn();
let decryptCalls = 0;
let failNext = false;
let release: (() => void)[] = [];
// An extension- or bunker-like account (not a LocalAccount): every decrypt is a prompt or a round trip.
const account = {
  pubkey: PUBKEY,
  nip44: {
    encrypt: async (_: string, p: string) => nip44.encrypt(p, ck),
    decrypt: (_: string, c: string) => {
      decryptCalls++;
      const fail = failNext;
      failNext = false;
      return new Promise<string>((res, rej) =>
        release.push(() => (fail ? rej(new Error("bunker went quiet")) : res(nip44.decrypt(c, ck)))),
      );
    },
  },
};
vi.mock("applesauce-react/hooks", async (o) => ({
  ...(await o<typeof import("applesauce-react/hooks")>()),
  useActiveAccount: () => account,
}));
vi.mock("@/accounts/signing", async (o) => ({
  ...(await o<typeof import("@/accounts/signing")>()),
  canSignSilently: (...a: unknown[]) => silently(...a),
  canSignUnasked: (...a: unknown[]) => unasked(...a),
}));
let held: { event: unknown; loading: boolean; settled: boolean } = { event: undefined, loading: true, settled: false };
vi.mock("@/hooks/useStoreReplaceable", () => ({ useStoreReplaceable: () => held }));
const load = vi.fn();
// When the relays last answered for it (the service knows; a timeout isn't an answer).
let answeredAt: number | null = null;
vi.mock("@/services/observerSchedule", async (o) => ({
  ...(await o<typeof import("@/services/observerSchedule")>()),
  loadObserverSchedule: (...a: unknown[]) => load(...a),
  scheduleCheckedAt: () => answeredAt,
}));

let useObserverSchedule: typeof import("./useObserverSchedule").useObserverSchedule;

const event = (createdAt = 2_000_000_000) =>
  finalizeEvent(
    {
      kind: 34817,
      created_at: createdAt,
      tags: [["d", "observer"]],
      content: nip44.encrypt(
        JSON.stringify([
          ["task", "observer"],
          ["cron", "0 6 * * *", "UTC"],
        ]),
        ck,
      ),
    },
    SECRET,
  );

const flush = () =>
  act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
const releaseAll = () =>
  act(async () => {
    const pending = release;
    release = [];
    pending.forEach((r) => r());
    await new Promise((r) => setTimeout(r, 0));
  });

/** Hidden for `awayMs`, then shown again. */
const shownAfter = (awayMs: number) =>
  act(async () => {
    Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
    vi.setSystemTime(Date.now() + awayMs);
    Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
    await new Promise((r) => setTimeout(r, 0));
  });

beforeEach(async () => {
  vi.resetModules();
  decryptCalls = 0;
  release = [];
  failNext = false;
  held = { event: undefined, loading: true, settled: false };
  load.mockReset().mockResolvedValue(undefined);
  answeredAt = Date.now();
  ({ useObserverSchedule } = await import("./useObserverSchedule"));
});

describe("useObserverSchedule", () => {
  it("opens by itself for an extension or bunker, once, even as the ask settles", async () => {
    silently.mockResolvedValue(true);
    const ev = event();
    const { result, rerender } = renderHook(() => useObserverSchedule());
    expect(result.current.status).toBe("loading");
    held = { event: ev, loading: false, settled: false };
    rerender();
    await flush();
    // Still being opened (the extension's prompt may be up): never said to be locked.
    expect(result.current.status).toBe("loading");
    held = { event: ev, loading: false, settled: true };
    rerender();
    await flush();
    await releaseAll();
    expect(result.current.status).toBe("ready");
    expect(decryptCalls).toBe(1);
  });

  it("waits to be asked where opening it would raise our own unlock", async () => {
    silently.mockResolvedValue(false);
    held = { event: event(2_000_000_020), loading: false, settled: true };
    const { result } = renderHook(() => useObserverSchedule());
    await flush();
    expect(result.current.status).toBe("locked");
    expect(decryptCalls).toBe(0);

    act(() => result.current.reveal());
    await flush();
    await releaseAll();
    expect(result.current.status).toBe("ready");
    expect(decryptCalls).toBe(1);
  });

  it("on a page that isn't about the paper, asks no extension or bunker until it is pressed", async () => {
    silently.mockResolvedValue(true);
    unasked.mockResolvedValue(false);
    held = { event: event(2_000_000_021), loading: false, settled: true };
    const { result } = renderHook(() => useObserverSchedule({ mayAsk: false }));
    await flush();
    expect(result.current.status).toBe("locked");
    expect(decryptCalls).toBe(0);

    act(() => result.current.reveal());
    await flush();
    await releaseAll();
    expect(result.current.status).toBe("ready");
  });

  it("on such a page, still opens by itself where nobody would be asked", async () => {
    unasked.mockResolvedValue(true);
    held = { event: event(2_000_000_022), loading: false, settled: true };
    const { result } = renderHook(() => useObserverSchedule({ mayAsk: false }));
    await flush();
    await releaseAll();
    expect(result.current.status).toBe("ready");
    expect(decryptCalls).toBe(1);
  });

  it("decrypts a key held here once on load, even when the ask settles while it is out", async () => {
    silently.mockResolvedValue(true);
    const ev = event(2_000_000_001);
    const { result, rerender } = renderHook(() => useObserverSchedule());
    held = { event: ev, loading: false, settled: false };
    rerender();
    await flush();
    held = { event: ev, loading: false, settled: true };
    rerender();
    await flush();
    await releaseAll();
    expect(result.current).toMatchObject({ status: "ready", eventId: ev.id, createdAt: ev.created_at });
    expect(decryptCalls).toBe(1);
  });

  it("offers a retry when the signer fails, and asks again only then", async () => {
    silently.mockResolvedValue(true);
    failNext = true;
    const ev = event(2_000_000_002);
    const { result, rerender } = renderHook(() => useObserverSchedule());
    held = { event: ev, loading: false, settled: true };
    rerender();
    await flush();
    await releaseAll();
    expect(result.current.status).toBe("failed");
    expect(decryptCalls).toBe(1);

    act(() => result.current.reveal());
    await flush();
    await releaseAll();
    expect(result.current.status).toBe("ready");
    expect(decryptCalls).toBe(2);
  });

  it("asks the relays again when the page is shown again after a minute away, at most once a minute", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(Date.UTC(2026, 10, 11, 22));
      silently.mockResolvedValue(true);
      held = { event: undefined, loading: false, settled: true };
      const { result } = renderHook(() => useObserverSchedule());
      await flush();
      expect(result.current.status).toBe("none");
      expect(result.current.checkedAt).not.toBeNull();
      await shownAfter(90_000);
      expect(load).toHaveBeenCalledTimes(1);
      await shownAfter(70_000);
      expect(load).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("doesn't ask again on a quick tab switch (audit, 2026-11-12)", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(Date.UTC(2026, 10, 11, 22));
      held = { event: undefined, loading: false, settled: true };
      renderHook(() => useObserverSchedule());
      await flush();
      // Two minutes on the page, then five seconds on another tab.
      vi.setSystemTime(Date.UTC(2026, 10, 11, 22, 2));
      await shownAfter(5_000);
      expect(load).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("moves checkedAt only when the relays answered, not when an ask timed out (audit, 2026-11-12)", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(Date.UTC(2026, 10, 11, 22));
      // The answer the first settle carries came in an hour before this mount (askOnce's window).
      answeredAt = Date.UTC(2026, 10, 11, 21);
      held = { event: undefined, loading: false, settled: true };
      const { result } = renderHook(() => useObserverSchedule());
      await flush();
      expect(result.current.checkedAt).toBe(Date.UTC(2026, 10, 11, 21));
      // Next morning (shown again at 10:00), back online, every relay silent: the service
      // records no answer.
      await shownAfter(12 * 3_600_000);
      expect(load).toHaveBeenCalledTimes(1);
      expect(result.current.checkedAt).toBe(Date.UTC(2026, 10, 11, 21));
      // They answer the next time, at 11:00: now it moves.
      load.mockImplementation(async () => {
        answeredAt = Date.now();
      });
      await shownAfter(3_600_000);
      expect(load).toHaveBeenCalledTimes(2);
      expect(result.current.checkedAt).toBe(Date.UTC(2026, 10, 12, 11));
    } finally {
      vi.useRealTimers();
    }
  });

  it("asks nothing of a signer while the page is hidden: a newer one is opened when it is shown again", async () => {
    silently.mockResolvedValue(true);
    held = { event: event(2_000_000_010), loading: false, settled: true };
    const { result, rerender } = renderHook(() => useObserverSchedule());
    await flush();
    await releaseAll();
    expect(result.current).toMatchObject({ status: "ready", createdAt: 2_000_000_010 });

    Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
    held = { event: event(2_000_000_011), loading: false, settled: true };
    rerender();
    await flush();
    expect(decryptCalls).toBe(1);
    // What was open stays open meanwhile.
    expect(result.current).toMatchObject({ status: "ready", createdAt: 2_000_000_010 });

    await shownAfter(0);
    await releaseAll();
    expect(result.current).toMatchObject({ status: "ready", createdAt: 2_000_000_011 });
    expect(decryptCalls).toBe(2);
  });

  it("keeps its answer's identity until something in it changes", async () => {
    silently.mockResolvedValue(true);
    held = { event: event(), loading: false, settled: true };
    const { result, rerender } = renderHook(() => useObserverSchedule());
    await flush();
    await releaseAll();
    expect(result.current.status).toBe("ready");
    const first = result.current;
    rerender();
    rerender();
    expect(result.current).toBe(first);

    held = { event: undefined, loading: true, settled: false };
    rerender();
    const loading = result.current;
    expect(loading.status).toBe("loading");
    rerender();
    expect(result.current).toBe(loading);
  });
});
