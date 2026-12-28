import { apiClient, type TrustSignals } from "@/services/api";
import { connectionSpeed, type ConnectionSpeed } from "@/lib/connection";
import { capSettledMemo } from "@/lib/boundedMap";

/**
 * Session-level memo of each author's Trust signals — the score the tier rings
 * read and whether the network has flagged the account. Lookups made within a
 * short window go out as one batched request, concurrent lookups dedupe, and
 * the two hooks that read it (useAuthorScores, useAuthorFlags) share it.
 *
 * That one is the house's Perspective. The reader's own is a second memo of the
 * same make (services/readerScores).
 */
/**
 * How long lookups gather before they go. Results stream in bursts, and on a
 * slow connection those bursts are far enough apart that a 50ms window closed
 * eighteen times for one page (staging at 3G, 2026-09-18) — so the window
 * follows the connection, and each new author extends it until the page stops
 * producing them.
 */
const BATCH_WINDOW_MS: Record<ConnectionSpeed, number> = {
  normal: 50,
  slow: 1000,
  "very-slow": 1500,
};
/** …but rings cannot wait on a page that never stops arriving. */
const MAX_GATHER_MS = 3000;
const MAX_BATCH = 500;
const HEX_PUBKEY = /^[0-9a-f]{64}$/i;
const UNRATED: TrustSignals = { influence: null, flagged: false };
/** Authors remembered at most, oldest answered first (one still waiting is never dropped). */
const MAX_SETTLED = 10_000;

export interface TrustMemo {
  /** Never rejects: a failed request answers unrated, and is not remembered. */
  lookup(pubkey: string, opts?: { now?: boolean }): Promise<TrustSignals>;
  /** What is already known, synchronously; undefined until the lookup lands. */
  settled(pubkey: string): TrustSignals | undefined;
  /** Whether it needs no asking. */
  hasSettled(pubkey: string): boolean;
  /** The scores changed: everyone is asked about again, the old answer standing until the new one lands. */
  refresh(): void;
  /** The answers were for someone else: nothing is kept. */
  forget(): void;
  /** Test seam: as `forget`, and nothing waits to be sent. */
  reset(): void;
}

export function createTrustMemo(ask: (pubkeys: string[]) => Promise<Map<string, TrustSignals> | null>): TrustMemo {
  const cache = new Map<string, Promise<TrustSignals>>();
  const settled = new Map<string, TrustSignals>();
  /** Answers from before a refresh. */
  let before = new Map<string, TrustSignals>();
  let queued = new Map<string, (signals: TrustSignals) => void>();
  let flushTimer: ReturnType<typeof setTimeout> | undefined;
  let gatheringSince = 0;
  let generation = 0;

  function settle(pubkey: string, signals: TrustSignals, resolve: (s: TrustSignals) => void): void {
    settled.set(pubkey, signals);
    before.delete(pubkey);
    capSettledMemo(cache, settled, MAX_SETTLED);
    resolve(signals);
  }

  function flush(): void {
    flushTimer = undefined;
    gatheringSince = 0;
    const batch = [...queued];
    queued = new Map();
    // One malformed pubkey would fail the whole batch server-side.
    const valid = batch.filter(([pubkey]) => HEX_PUBKEY.test(pubkey));
    for (const [pubkey, resolve] of batch) if (!HEX_PUBKEY.test(pubkey)) settle(pubkey, UNRATED, resolve);
    const gen = generation;
    for (let i = 0; i < valid.length; i += MAX_BATCH) {
      const chunk = valid.slice(i, i + MAX_BATCH);
      void ask(chunk.map(([pubkey]) => pubkey.toLowerCase())).then((found) => {
        // Refreshed or forgotten meanwhile: whoever waits is let go, and nothing is remembered.
        if (gen !== generation) {
          for (const [, resolve] of chunk) resolve(UNRATED);
          return;
        }
        if (!found) {
          // A failed request is not a verdict: answer the waiting callers as
          // unrated, but remember nothing, so the next lookup asks again rather
          // than wearing "unrated" for the rest of the session.
          for (const [pubkey, resolve] of chunk) {
            cache.delete(pubkey);
            resolve(UNRATED);
          }
          return;
        }
        for (const [pubkey, resolve] of chunk) settle(pubkey, found.get(pubkey.toLowerCase()) ?? UNRATED, resolve);
      });
    }
  }

  function forget(): void {
    generation++;
    cache.clear();
    settled.clear();
    before.clear();
  }

  return {
    lookup(pubkey, opts) {
      let p = cache.get(pubkey);
      if (!p) {
        // Still waiting to be sent from before a refresh: that lookup is let go with this one's answer.
        const waiting = queued.get(pubkey);
        p = new Promise((resolve) =>
          queued.set(pubkey, (signals) => {
            waiting?.(signals);
            resolve(signals);
          }),
        );
        cache.set(pubkey, p);
        const now = Date.now();
        if (!gatheringSince) gatheringSince = now;
        const window = BATCH_WINDOW_MS[connectionSpeed()];
        // Extend for the next burst, but never past the ceiling.
        const wait = Math.max(0, Math.min(window, gatheringSince + MAX_GATHER_MS - now));
        if (flushTimer) clearTimeout(flushTimer);
        if (opts?.now) flush();
        else flushTimer = setTimeout(flush, wait);
      }
      return p;
    },
    settled: (pubkey) => settled.get(pubkey) ?? before.get(pubkey),
    hasSettled: (pubkey) => settled.has(pubkey),
    refresh() {
      const kept = new Map([...before, ...settled]);
      forget();
      before = kept;
    },
    forget,
    reset() {
      forget();
      gatheringSince = 0;
      clearTimeout(flushTimer);
      flushTimer = undefined;
      queued = new Map();
    },
  };
}

/** The house's, unauthenticated: what every ring and flag chip reads. */
export const houseTrust = createTrustMemo((pubkeys) => apiClient.getTrustSignals(pubkeys));

/**
 * `now`: the score is the page's subject (a profile's own ring), so it can't
 * wait behind the rows below it — send what has gathered so far, at once.
 */
export const lookupTrustSignals = houseTrust.lookup;

/** What we already know, synchronously; undefined until the lookup lands. */
export const settledTrustSignals = houseTrust.settled;

export const hasSettledTrustSignals = houseTrust.hasSettled;

/** Test seam. */
export const __resetTrustSignals = houseTrust.reset;
