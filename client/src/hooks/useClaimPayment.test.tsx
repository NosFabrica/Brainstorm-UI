// @vitest-environment jsdom
/**
 * An OpenFumes claim is paid by a zap receipt that names it, and unpaid only
 * once its receipts were asked for, the answer came back whole with none, and
 * the 14 days to pay are over (the v1 spec's Pledges). Its age alone says
 * nothing.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import type { NostrEvent } from "nostr-tools";

const store = vi.hoisted(() => ({
  calls: [] as { key: string | null; filters: unknown; ask: () => Promise<unknown> }[],
  result: { events: [] as NostrEvent[], loading: false, settled: false, answer: undefined as unknown },
}));
vi.mock("@/hooks/useStoreEvents", () => ({
  useStoreEvents: (key: string | null, filters: unknown, ask: () => Promise<unknown>) => {
    store.calls.push({ key, filters, ask });
    return store.result;
  },
}));
const fetchZapReceiptsBatched = vi.hoisted(() => vi.fn(() => Promise.resolve({ events: [], complete: true })));
vi.mock("@/services/search/zapReceipts", () => ({ fetchZapReceiptsBatched }));

import { useClaimPayment } from "./useClaimPayment";

const CLAIM = "c".repeat(64);
const SCORER = "5".repeat(64);
const REPORTER = "7".repeat(64);
const claim = (createdAt: number) => ({ id: CLAIM, pubkey: SCORER, reporter: REPORTER, createdAt });
const NOW = Math.floor(Date.now() / 1000);
const DAY = 86_400;
const receipt = { id: "r".repeat(64), kind: 9735, tags: [["e", CLAIM]] } as unknown as NostrEvent;

afterEach(() => {
  store.calls = [];
  store.result = { events: [], loading: false, settled: false, answer: undefined };
  fetchZapReceiptsBatched.mockClear();
});

describe("useClaimPayment", () => {
  it("asks the store for the receipts that e-tag the claim, through the batched ask, routed to the reporter's and the scorer's inboxes", async () => {
    renderHook(() => useClaimPayment(claim(NOW - 15 * DAY)));
    const call = store.calls[0];
    expect(call.key).toBe(`claim-receipts:${CLAIM}`);
    expect(call.filters).toEqual([{ kinds: [9735], "#e": [CLAIM] }]);
    await call.ask();
    expect(fetchZapReceiptsBatched).toHaveBeenCalledWith([{ id: CLAIM, to: [REPORTER, SCORER] }]);
  });

  it("a claim naming no reporter is still asked of its author's inbox", async () => {
    renderHook(() => useClaimPayment({ ...claim(NOW - 15 * DAY), reporter: null }));
    await store.calls[0].ask();
    expect(fetchZapReceiptsBatched).toHaveBeenCalledWith([{ id: CLAIM, to: [SCORER] }]);
  });

  it("is paid once a receipt is held, however old the claim", () => {
    store.result = { ...store.result, events: [receipt], settled: true, answer: { complete: true } };
    expect(renderHook(() => useClaimPayment(claim(NOW - 15 * DAY))).result.current).toBe("paid");
  });

  it("is unpaid only after 14 days, when a whole answer found no receipt", () => {
    store.result = { ...store.result, settled: true, answer: { events: [], complete: true } };
    expect(renderHook(() => useClaimPayment(claim(NOW - 15 * DAY))).result.current).toBe("unpaid");
    expect(renderHook(() => useClaimPayment(claim(NOW - 3 * DAY))).result.current).toBeNull();
  });

  it("says nothing while the ask is out, or when the relay did not finish", () => {
    expect(renderHook(() => useClaimPayment(claim(NOW - 15 * DAY))).result.current).toBeNull();
    store.result = { ...store.result, settled: true, answer: { events: [], complete: false } };
    expect(renderHook(() => useClaimPayment(claim(NOW - 15 * DAY))).result.current).toBeNull();
  });

  it("inside a quote reads the store alone: it can say paid, never unpaid", () => {
    store.result = { ...store.result, settled: true, answer: { events: [], complete: true } };
    expect(renderHook(() => useClaimPayment(claim(NOW - 15 * DAY), { ask: false })).result.current).toBeNull();
    expect(store.calls.at(-1)?.key).toBeNull();
    store.result = { ...store.result, events: [receipt] };
    expect(renderHook(() => useClaimPayment(claim(NOW - 15 * DAY), { ask: false })).result.current).toBe("paid");
  });
});
