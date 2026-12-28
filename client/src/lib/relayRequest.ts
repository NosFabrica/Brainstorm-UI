/**
 * Relay reads, over the pool's own machinery — its timeout, its de-duplication,
 * its teardown.
 *
 * Three shapes rather than one with flags: callers want the first answer, the
 * newest across relays, or all of them, and those differ in how the deadline is
 * spent.
 */
import {
  EMPTY,
  catchError,
  lastValueFrom,
  map,
  merge,
  reduce,
  scan,
  take,
  takeUntil,
  takeWhile,
  tap,
  timer,
} from "rxjs";
import type { Observable } from "rxjs";
import type { NostrEvent } from "nostr-tools";

import { createFilterMap } from "applesauce-core/helpers/relay-selection";
import { matchFilter, type Filter as NostrFilter } from "applesauce-core/helpers/filter";

import { pool } from "./relayPool";
import { eventStore } from "./eventStore";
import type { OutboxPlan } from "./relayRouting";
// `dedupeRelays` stands in for the `uniqueRelays` main used here, which this
// branch removed. It normalizes through `mergeRelaySets`, so its output is the
// `normalizeURL` form `RelayPool` keys connections by — which is exactly the
// form `requestNewestWithReach` needs to match a frame's `from` against what
// it asked for.
import { dedupeRelays } from "./relayList";

/** What `pool.req` emits, per relay: the frames `pool.request` hides. */
type RelayMessage = { type?: string; from?: string; event?: unknown };

type Filter = Parameters<typeof pool.request>[1];

/**
 * `timeout` is `{ first: … }` inside the pool, not a total deadline — it fires
 * only if *nothing* arrives, which is exactly the dead-relay case every one of
 * these wants to give up on. Capping the overall collection window is a separate
 * job, and the collectors below do it with `takeUntil` so that what they already
 * gathered survives the deadline instead of being thrown away with an error.
 */
const options = (timeoutMs: number) => ({ timeout: timeoutMs, eventStore });

/** NIP-01: newer wins, and on a tie the lexicographically lower id wins. */
export function beats(candidate: NostrEvent, incumbent: NostrEvent | undefined): boolean {
  if (!incumbent) return true;
  if (candidate.created_at !== incumbent.created_at) return candidate.created_at > incumbent.created_at;
  return candidate.id < incumbent.id;
}

/**
 * Whichever relay answers first, or undefined if none does in time.
 *
 * For a replaceable kind this can be a stale version — the store settles that,
 * since `add` returns the winning copy it already holds rather than the incoming
 * one. Where a call site cares enough to wait out the window for the true
 * newest, it wants `requestNewest` instead.
 */
export function requestOne(relays: string[], filter: Filter, timeoutMs: number): Promise<NostrEvent | undefined> {
  return lastValueFrom(
    pool.request(relays, filter, options(timeoutMs)).pipe(
      catchError(() => EMPTY),
      take(1),
    ),
    { defaultValue: undefined },
  );
}

/**
 * The newest event across every relay that answers inside the window.
 *
 * Addressable and replaceable kinds are the reason: different relays hold
 * different versions, and taking whichever answered first hydrates from an
 * arbitrary one. `reduce` emits once, on completion, so a source that fails or
 * finds nothing still yields the seed rather than throwing.
 */
export function requestNewest(relays: string[], filter: Filter, timeoutMs: number): Promise<NostrEvent | undefined> {
  return lastValueFrom(
    pool.request(relays, filter, options(timeoutMs)).pipe(
      catchError(() => EMPTY),
      takeUntil(timer(timeoutMs)),
      reduce<NostrEvent, NostrEvent | undefined>((best, event) => (beats(event, best) ? event : best), undefined),
    ),
  );
}

/**
 * The newest event from an UNTRUSTED relay — one the user typed, not one we
 * ship. Differs from `requestNewest` in exactly the two ways trust demands:
 *
 * - No `eventStore`. The caller verifies, then `add`s — explicitly, rather
 *   than leaning on the store's own signature check (applesauce's default
 *   `verifyEvent`), because a forged replaceable from a relay the user typed
 *   (a fake kind-10002 would even steer where we publish) must never get in.
 * - No `catchError`. A multi-relay fan-out shrugs off one dead relay; here the
 *   relay IS the query, and "couldn't connect" must reach the caller as a
 *   rejection, distinct from "connected, found nothing" (undefined).
 *
 * The collection cap sits at twice the first-event deadline on purpose: were
 * the two equal, a relay that never answers would race the pool's error against
 * the cap's graceful completion, and "dead" could read as "empty". The pool's
 * timeout always loses to the cap, so no-answer is reliably a rejection; the
 * cap only exists for a relay that keeps dribbling events without EOSE.
 */
export function requestNewestRaw(relays: string[], filter: Filter, timeoutMs: number): Promise<NostrEvent | undefined> {
  return lastValueFrom(
    pool.request(relays, filter, { timeout: timeoutMs }).pipe(
      takeUntil(timer(timeoutMs * 2)),
      reduce<NostrEvent, NostrEvent | undefined>((best, event) => (beats(event, best) ? event : best), undefined),
    ),
  );
}

/** Which relays a read asked, and which of them proved they answered. */
export interface RelayReach {
  asked: string[];
  /** Relays that reached EOSE. A relay that errored, or never spoke, is absent. */
  answered: string[];
}

/**
 * The newest event, plus who actually answered.
 *
 * The other shapes here cannot tell "no relay answered" from "the relays
 * answered and nobody has it", because `pool.request` turns a failed relay into
 * an ERROR message and then filters it away — even `requestNewestRaw`, whose
 * doc claims otherwise, resolves undefined against a dead host (verified
 * against a real relay, 2026-09-21). For most reads that is the right shrug.
 * For "does this key have a follow list yet?" the difference is the whole
 * answer: absence of evidence is not evidence of absence (issue #72).
 *
 * `pool.req` is the only API that surfaces the per-relay EOSE/ERROR frames, so
 * this shape listens to them directly. It therefore also has to feed the store
 * itself — `req` has no `eventStore` option to do it on the way past.
 *
 * `sentBy` names, for each event id, the relays that sent it: whether the newest copy is
 * on most of them, or only on the one that took a write the rest turned away.
 *
 * `settleOn` names the relays whose answer IS the answer — an author's own write relays,
 * for their own event. The promise settles once every one of them has finished (EOSE, or
 * refused or failed), with what they and anyone faster sent; the rest are asked at the
 * same time and keep going in the background until they finish or the deadline passes,
 * and whatever they find lands in the store, where store-backed screens pick it up. So a
 * fallback relay that never connects delays nobody, and a copy only it holds still
 * arrives. `reach` and `sentBy` are as they stood when the promise settled. Without
 * `settleOn` (or with none of its relays among those asked), every relay asked decides.
 *
 * `enough`: how many of the deciding relays answering (EOSE) is enough. Once that many
 * have, the rest get `graceMs` more (default 1000) and the promise settles then, or sooner
 * if they all finish: one relay that connects and never speaks costs a second, not the
 * whole deadline. As with `settleOn`, the ones still out keep going in the background, and
 * whatever they send lands in the store. Without it, every deciding relay must finish.
 */
export function requestNewestWithReach(
  relays: string[],
  filter: Filter,
  timeoutMs: number,
  { settleOn, enough, graceMs = 1000 }: { settleOn?: string[]; enough?: number; graceMs?: number } = {},
): Promise<{ newest: NostrEvent | undefined; reach: RelayReach; sentBy: Record<string, string[]> }> {
  const asked = dedupeRelays(relays);
  const answered = new Set<string>();
  const settled = new Set<string>();
  // Which relays sent each event: a copy only some of them hold is one the rest may lack.
  const sentBy: Record<string, string[]> = {};
  let newest: NostrEvent | undefined;
  // The pool spells a relay its own way (a trailing slash it added, the host
  // lower-cased), so match on the same normalized form we asked with.
  const normalize = (url: unknown) => dedupeRelays([String(url ?? "")])[0] ?? "";
  const own = settleOn ? dedupeRelays(settleOn).filter((url) => asked.includes(url)) : [];
  const deciding = own.length ? own : asked;

  return new Promise((resolve) => {
    let done = false;
    let grace: ReturnType<typeof setTimeout> | null = null;
    const finish = () => {
      if (done) return;
      done = true;
      if (grace) clearTimeout(grace);
      resolve({
        newest,
        reach: { asked, answered: asked.filter((url) => answered.has(url)) },
        sentBy: Object.fromEntries(Object.entries(sentBy).map(([id, from]) => [id, [...from]])),
      });
    };
    // `req` takes no deadline of its own — the `takeUntil` below is the only
    // thing that ends a relay that opens and then never speaks.
    (pool.req(relays, filter) as unknown as Observable<RelayMessage>)
      .pipe(
        tap((message) => {
          const from = normalize(message?.from);
          if (message?.type === "EVENT" && message.event) {
            // The store answers null for an event it refused: a bad signature, or one
            // already expired. That copy is dropped, never read: a forged 34817 or 10002
            // with a later created_at would otherwise be the base the next edit builds on.
            const stored = eventStore.add(message.event as NostrEvent);
            // And only what the REQ asked for: a relay can answer with another author's
            // validly signed event, or another kind, and the newest of those is no read of
            // this one's schedule, relay list or keys.
            if (stored && matchFilter(filter as NostrFilter, stored)) {
              const id = (message.event as NostrEvent).id;
              if (typeof id === "string" && !(sentBy[id] ??= []).includes(from)) sentBy[id].push(from);
              if (beats(stored, newest)) newest = stored;
            }
          } else if (message?.type === "EOSE") {
            answered.add(from);
            settled.add(from);
          } else if (message?.type === "ERROR" || message?.type === "CLOSED") {
            settled.add(from);
          }
        }),
        // Every relay accounted for ends the read early; the deadline is the
        // backstop for the ones that simply never speak.
        takeWhile(() => asked.some((url) => !settled.has(url)), true),
        takeUntil(timer(timeoutMs)),
        catchError(() => EMPTY),
      )
      .subscribe({
        next: () => {
          if (deciding.every((url) => settled.has(url))) finish();
          else if (
            enough !== undefined &&
            !grace &&
            deciding.filter((url) => answered.has(url)).length >= Math.max(1, enough)
          ) {
            grace = setTimeout(finish, graceMs);
          }
        },
        complete: finish,
        error: finish,
      });
  });
}

/**
 * Every matching event, as `requestAll` gathers them, and which relays answered (EOSE). An empty
 * answer means "none" only where a relay answered: `requestAll` answers the same `[]` when every
 * relay failed, which a caller that counts what came can't tell from nobody having said anything.
 * Every relay accounted for (EOSE, CLOSED or an error) ends the read early; the deadline is the
 * backstop for one that never speaks.
 */
export function requestAllWithReach(
  relays: string[],
  filter: Filter,
  timeoutMs: number,
): Promise<{ events: NostrEvent[]; reach: RelayReach }> {
  const asked = dedupeRelays(relays);
  const answered = new Set<string>();
  const settled = new Set<string>();
  const collected = new Map<string, NostrEvent>();
  const normalize = (url: unknown) => dedupeRelays([String(url ?? "")])[0] ?? "";
  if (!asked.length) return Promise.resolve({ events: [], reach: { asked, answered: [] } });
  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      resolve({
        events: [...collected.values()],
        reach: { asked, answered: asked.filter((url) => answered.has(url)) },
      });
    };
    (pool.req(asked, filter) as unknown as Observable<RelayMessage>)
      .pipe(
        tap((message) => {
          const from = normalize(message?.from);
          if (message?.type === "EVENT" && message.event) {
            // As requestNewestWithReach: what the store refused, or the REQ didn't ask for, is dropped.
            const stored = eventStore.add(message.event as NostrEvent);
            if (stored && matchFilter(filter as NostrFilter, stored)) collected.set(stored.id, stored);
          } else if (message?.type === "EOSE") {
            answered.add(from);
            settled.add(from);
          } else if (message?.type === "ERROR" || message?.type === "CLOSED") {
            settled.add(from);
          }
        }),
        takeWhile(() => asked.some((url) => !settled.has(url)), true),
        takeUntil(timer(timeoutMs)),
        catchError(() => EMPTY),
      )
      .subscribe({ complete: finish, error: finish });
  });
}

/**
 * The same collection, but each relay is asked only about the authors IT serves.
 *
 * `requestAll` takes one filter and sends it to every relay. For one author that
 * is right; for the hundreds in a two-hop network it means every relay receives
 * the same enormous `authors` array, nearly all of it people that relay has
 * never carried. The pool's `FilterInput` accepts a per-relay function, so the
 * outbox map becomes exactly that: one filter per connection, naming only its
 * own authors.
 *
 * A relay missing from the map is asked for nothing rather than for everything —
 * a lookup miss must not silently widen the query back out.
 */
export function requestAllByRelay(
  plan: OutboxPlan,
  filter: Omit<NostrFilter, "authors">,
  timeoutMs: number,
): Promise<NostrEvent[]> {
  if (!plan.relays.length) return Promise.resolve([]);
  const filters = createFilterMap(plan.outboxes, filter);
  return lastValueFrom(
    pool
      .request(plan.relays, (relay) => filters[relay.url] ?? { ...filter, authors: [] }, options(timeoutMs))
      .pipe(
        catchError(() => EMPTY),
        takeUntil(timer(timeoutMs)),
        scan((collected, event) => collected.set(event.id, event), new Map<string, NostrEvent>()),
        map((collected) => Array.from(collected.values())),
      ),
    { defaultValue: [] as NostrEvent[] },
  );
}

/**
 * Every matching event, de-duped by id, until the relays are done or the window
 * closes — whichever comes first.
 *
 * `enough` is the early exit some callers have: asking for six events by id and
 * getting all six means there is nothing left to wait for. It sees the map as it
 * fills, and returning true completes the request there.
 */
export function requestAll(
  relays: string[],
  filter: Filter,
  timeoutMs: number,
  {
    enough,
    stop,
  }: {
    enough?: (collected: Map<string, NostrEvent>) => boolean;
    /** Ends the request early, keeping what arrived: for an answer found elsewhere first. */
    stop?: Observable<unknown>;
  } = {},
): Promise<NostrEvent[]> {
  return lastValueFrom(
    pool.request(relays, filter, options(timeoutMs)).pipe(
      catchError(() => EMPTY),
      takeUntil(stop ? merge(timer(timeoutMs), stop) : timer(timeoutMs)),
      scan((collected, event) => collected.set(event.id, event), new Map<string, NostrEvent>()),
      // inclusive, so the event that satisfied `enough` is itself kept
      takeWhile((collected) => !enough?.(collected), true),
      map((collected) => Array.from(collected.values())),
    ),
    { defaultValue: [] as NostrEvent[] },
  );
}
