// @vitest-environment node
/**
 * Where an OpenFumes claim's zap receipts are looked for (ADR 0003): the
 * default relays, the search relay among them, about every claim on screen at
 * once, and the INBOX (NIP-65 read relays) of each claim's reporter and author,
 * each inbox relay only about the claims whose people read there — one REQ per
 * relay for a whole grid. A claim's answer is whole only when the search relay
 * and every inbox relay it was routed to reached EOSE short of a full page.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Observable } from "rxjs";
import type { NostrEvent } from "nostr-tools";

const { FLOOR, SEARCH, held, script, reqs } = vi.hoisted(() => ({
  FLOOR: "wss://floor.example/",
  SEARCH: "wss://search.example/",
  held: new Map<string, unknown>(),
  /** Per relay: what it sends back. `silent` never answers (dead, or slow past the deadline). */
  script: new Map<string, { receipts?: { tags: string[][] }[]; silent?: boolean }>(),
  /** Every REQ: the relays asked, and the filter each one got. */
  reqs: [] as Record<string, { kinds: number[]; "#e": string[]; limit: number }>[],
}));
vi.mock("@/lib/eventStore", () => ({
  isDeleted: () => false,
  deletions$: { subscribe: () => ({ unsubscribe: () => {} }) },
  eventStore: {
    add: (event: NostrEvent) => event,
    getReplaceable: (k: number, p: string) => held.get(`${k}:${p}`),
  },
}));
vi.mock("@/lib/eventCache", () => ({ whenHydrated: async () => {} }));
vi.mock("@/lib/loaders", () => ({ loadReplaceable: async () => undefined }));
vi.mock("@/lib/relays", () => ({
  PROFILE_RELAYS: [FLOOR, SEARCH],
  CONTENT_RELAYS: [FLOOR, SEARCH],
  SEARCH_RELAY: SEARCH,
}));

type Filter = { kinds: number[]; "#e": string[]; limit: number };
vi.mock("@/lib/relayPool", () => ({
  pool: {
    req: (relays: string[], input: Filter | ((relay: { url: string }) => Filter)) => {
      const filters = Object.fromEntries(
        relays.map((url) => [url, typeof input === "function" ? input({ url }) : input] as const),
      );
      reqs.push(filters);
      return new Observable((sub) => {
        for (const url of relays) {
          const said = script.get(url) ?? {};
          if (said.silent) continue;
          for (const event of said.receipts ?? [])
            if (event.tags.some((t) => t[0] === "e" && filters[url]["#e"].includes(t[1])))
              sub.next({ type: "EVENT", from: url, event });
          sub.next({ type: "EOSE", from: url });
        }
        // Silent relays keep the REQ open: only the deadline ends it.
        if (relays.every((url) => !script.get(url)?.silent)) sub.complete();
      });
    },
  },
}));

import { __resetZapReceiptsBatch, fetchZapReceiptsBatched } from "./zapReceipts";
import { resetRelayRoutingCache } from "@/lib/relayRouting";

const pk = (c: string) => c.repeat(64);
const SCORER = pk("5");
const R1 = pk("a");
const R2 = pk("b");
const CLAIM_A = pk("1");
const CLAIM_B = pk("2");

const relayList = (pubkey: string, tags: string[][]): NostrEvent =>
  ({ id: pk("9"), kind: 10002, pubkey, created_at: 1, tags, content: "", sig: "s" }) as NostrEvent;
const seed = (e: NostrEvent) => held.set(`${e.kind}:${e.pubkey}`, e);

let n = 0;
const receipt = (claim: string): NostrEvent =>
  ({
    id: (n++).toString(16).padStart(64, "0"),
    kind: 9735,
    pubkey: pk("e"),
    created_at: 1,
    tags: [["e", claim]],
    content: "",
    sig: "s",
  }) as NostrEvent;

beforeEach(() => {
  vi.useFakeTimers();
  __resetZapReceiptsBatch();
  resetRelayRoutingCache();
  held.clear();
  script.clear();
  reqs.length = 0;
  // Each reporter reads on one relay and writes on another; the scorer reads on its own.
  seed(
    relayList(R1, [
      ["r", "wss://r1-inbox.example", "read"],
      ["r", "wss://r1-outbox.example", "write"],
    ]),
  );
  seed(relayList(R2, [["r", "wss://r2-inbox.example", "read"]]));
  seed(relayList(SCORER, [["r", "wss://scorer-inbox.example", "read"]]));
});
afterEach(() => {
  vi.useRealTimers();
});

/** A grid of two claims, each asking from its own card. */
async function grid() {
  const a = fetchZapReceiptsBatched([{ id: CLAIM_A, to: [R1, SCORER] }]);
  const b = fetchZapReceiptsBatched([{ id: CLAIM_B, to: [R2, SCORER] }]);
  await vi.advanceTimersByTimeAsync(40);
  return { a, b };
}

describe("fetchZapReceiptsBatched — routing", () => {
  it("asks the default relays (search among them) about every claim, and each inbox relay only about its own claims", async () => {
    const { a, b } = await grid();
    await Promise.all([a, b]);

    // One REQ for the floor, one for the inboxes: a grid, never one per card.
    expect(reqs).toHaveLength(2);
    expect(reqs[0]).toEqual({
      [FLOOR]: expect.objectContaining({ kinds: [9735], "#e": [CLAIM_A, CLAIM_B] }),
      [SEARCH]: expect.objectContaining({ kinds: [9735], "#e": [CLAIM_A, CLAIM_B] }),
    });
    const inboxes = reqs[1];
    expect(Object.keys(inboxes).sort()).toEqual(
      ["wss://r1-inbox.example/", "wss://r2-inbox.example/", "wss://scorer-inbox.example/"].sort(),
    );
    expect(inboxes["wss://r1-inbox.example/"]["#e"]).toEqual([CLAIM_A]);
    expect(inboxes["wss://r2-inbox.example/"]["#e"]).toEqual([CLAIM_B]);
    expect(inboxes["wss://scorer-inbox.example/"]["#e"]).toEqual([CLAIM_A, CLAIM_B]);
    // A receipt is sent TO the reporter: their outbox is not where it goes.
    expect(inboxes["wss://r1-outbox.example/"]).toBeUndefined();
  });

  it("a person with no relay list is looked for on the default relays alone", async () => {
    const lone = pk("c");
    const pending = fetchZapReceiptsBatched([{ id: CLAIM_A, to: [lone] }]);
    await vi.advanceTimersByTimeAsync(40);
    expect(await pending).toEqual({ events: [], complete: true });
    expect(reqs).toHaveLength(1);
    expect(Object.keys(reqs[0]).sort()).toEqual([FLOOR, SEARCH].sort());
  });

  it("hands each card its own receipts, from whichever relay had them, and a whole answer when every relay finished", async () => {
    script.set("wss://r1-inbox.example/", { receipts: [receipt(CLAIM_A)] });
    const { a, b } = await grid();
    expect(await a).toEqual({ events: [expect.objectContaining({ kind: 9735 })], complete: true });
    expect(await b).toEqual({ events: [], complete: true });
  });

  it("a silent inbox relay leaves its own claims unknown — not unpaid — and the others whole", async () => {
    script.set("wss://r1-inbox.example/", { silent: true });
    const { a, b } = await grid();
    await vi.advanceTimersByTimeAsync(6_000);
    expect(await a).toEqual({ events: [], complete: false });
    expect(await b).toEqual({ events: [], complete: true });
  });

  it("the search relay not answering leaves every claim unknown", async () => {
    script.set(SEARCH, { silent: true });
    const { a, b } = await grid();
    await vi.advanceTimersByTimeAsync(6_000);
    expect((await a).complete).toBe(false);
    expect((await b).complete).toBe(false);
  });

  it("a default relay other than search does not decide: it may not carry receipts at all", async () => {
    script.set(FLOOR, { silent: true });
    const { a } = await grid();
    await vi.advanceTimersByTimeAsync(6_000);
    expect((await a).complete).toBe(true);
  });

  it("a full page is not a whole answer: the relay may hold more", async () => {
    // One claim asks 20 receipts a relay; twenty back may be only the first page.
    script.set(SEARCH, { receipts: Array.from({ length: 20 }, () => receipt(CLAIM_A)) });
    const pending = fetchZapReceiptsBatched([{ id: CLAIM_A, to: [R1] }]);
    await vi.advanceTimersByTimeAsync(40);
    const answer = await pending;
    expect(answer.events).toHaveLength(20);
    expect(answer.complete).toBe(false);
  });
});
