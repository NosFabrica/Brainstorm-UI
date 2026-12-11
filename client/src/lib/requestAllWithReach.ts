/**
 * Every matching event, plus which relays proved they gave their whole answer.
 *
 * `requestAll` cannot tell "nobody has it" from "nobody answered": the pool
 * drops a failed relay quietly. A read whose ABSENCE means something — no zap
 * receipt, so a claim is unpaid — needs that difference, so this listens to the
 * per-relay EOSE frames as `requestNewestWithReach` does (and, like it, feeds the
 * store itself: `pool.req` has no store option).
 *
 * A relay is `complete` when it reached EOSE having sent fewer events than a
 * full page — `limit`, or the 500 many relays cap any REQ at, whichever is
 * lower. A relay that filled the page may hold more, so it is not.
 *
 * `filter` may be one per relay (the pool's own `FilterInput` function form),
 * for a batch where each relay is asked only about what it is responsible for.
 *
 * Its own module, beside lib/relayRequest rather than in it: only lazily
 * loaded code asks this, and relayRequest is in the entry chunk.
 */
import { EMPTY, catchError, takeUntil, takeWhile, tap, timer } from "rxjs";
import type { Observable } from "rxjs";
import type { NostrEvent } from "nostr-tools";
import { matchFilter, type Filter } from "applesauce-core/helpers/filter";

import { pool } from "./relayPool";
import { eventStore } from "./eventStore";
import { dedupeRelays } from "./relayList";

type RelayMessage = { type?: string; from?: string; event?: unknown };

/** The most events many relays send for one REQ, whatever limit was asked (strfry's default, among others). */
export const RELAY_PAGE_CAP = 500;

export interface ReachAnswer {
  events: NostrEvent[];
  /** Relays (in `normalizeURL` form) that reached EOSE short of a full page. */
  complete: string[];
}

export function requestAllWithReach(
  relays: string[],
  filter: Filter | ((relay: string) => Filter),
  timeoutMs: number,
): Promise<ReachAnswer> {
  const asked = dedupeRelays(relays);
  if (!asked.length) return Promise.resolve({ events: [], complete: [] });
  const normalize = (url: unknown) => dedupeRelays([String(url ?? "")])[0] ?? "";
  const filterFor = (url: string): Filter => (typeof filter === "function" ? filter(url) : filter);
  const found = new Map<string, NostrEvent>();
  const sent = new Map<string, number>();
  const eose = new Set<string>();
  const settled = new Set<string>();

  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      const complete = asked.filter((url) => {
        if (!eose.has(url)) return false;
        const limit = filterFor(url).limit;
        const page = Math.min(typeof limit === "number" ? limit : Infinity, RELAY_PAGE_CAP);
        return (sent.get(url) ?? 0) < page;
      });
      resolve({ events: [...found.values()], complete });
    };
    const input =
      typeof filter === "function" ? (relay: { url: string }) => filter(normalize(relay.url)) : (filter as Filter);
    (pool.req(asked, input as Parameters<typeof pool.req>[1]) as unknown as Observable<RelayMessage>)
      .pipe(
        tap((message) => {
          const from = normalize(message?.from);
          if (message?.type === "EVENT" && message.event) {
            // The store answers null for an event it refused (a bad signature); and
            // only what this relay was asked for counts.
            const stored = eventStore.add(message.event as NostrEvent) as NostrEvent | null;
            if (stored && matchFilter(filterFor(from), stored)) {
              found.set(stored.id, stored);
              sent.set(from, (sent.get(from) ?? 0) + 1);
            }
          } else if (message?.type === "EOSE") {
            eose.add(from);
            settled.add(from);
          } else if (message?.type === "ERROR" || message?.type === "CLOSED") {
            settled.add(from);
          }
        }),
        // Every relay accounted for ends the read; the deadline is the backstop.
        takeWhile(() => asked.some((url) => !settled.has(url)), true),
        takeUntil(timer(timeoutMs)),
        catchError(() => EMPTY),
      )
      .subscribe({ complete: finish, error: finish });
  });
}
