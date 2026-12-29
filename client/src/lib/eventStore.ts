/**
 * The app's one event store.
 *
 * In `lib/` beside the pool because `lib/relayRequest.ts` needs it and may not
 * import up into `services/`.
 *
 * It is deliberately NOT cleared when the Active Account changes. Its keys are
 * event ids and `(kind, pubkey, d-tag)` tuples, so identity scoping is intrinsic:
 * the per-account entries (kind-30078) are only read back with an
 * `authors: [pubkey]` filter, and are encrypted to self besides. React Query is
 * the cache that must be cleared on a switch; its keys are URLs.
 */
import { BehaviorSubject, Subject } from "rxjs";
import { EventStore } from "applesauce-core";
import type { IDeleteManager } from "applesauce-core/event-store";
import { kinds } from "applesauce-core/helpers/event";
import { matchFilters, type Filter } from "applesauce-core/helpers/filter";
import { getSeenRelays } from "applesauce-core/helpers/relays";
import { getEventHash } from "nostr-tools/pure";
import type { NostrEvent } from "nostr-tools";
import { keepTagIndex } from "./storeTagIndex";
import { loadFastVerifierWhenBusy, verifySignature } from "./verifier";
import { connectionSpeed } from "./connection";
import { blocked$, blockedPrefixes$, isOwnList, showableNow } from "./blockedAccounts";

export const eventStore = new EventStore();
// A tag filter reads an index kept as events arrive, not one built by walking the store per value.
keepTagIndex(eventStore.memory);

/**
 * Verified once per event, not once per relay that sends it.
 *
 * The store checks a signature BEFORE it looks for a duplicate (only a
 * replaceable that loses to the held copy bails out first), so a note from
 * five content relays was verified five times. An id the store already holds
 * is let through without a Schnorr check, but only when the newcomer's body
 * hashes to that id: then it IS the held event (whose signature was checked
 * on the way in), and `add` keeps the copy it has, merging only the
 * newcomer's seen-relays into it. A held id over any other body is a forgery,
 * whatever its kind, and is checked in full (and fails): left unchecked, a
 * different kind made `add` throw, and any body got its relay credited as
 * one that holds the real event. The hash is cheap next to the signature,
 * the same trade `lib/verifier`'s own memo makes. `hasEvent`, not
 * `getEvent`: it doesn't touch the LRU that pruning reads (lib/storePruning).
 *
 * A kind 5 never takes this path (see `add` below).
 */
const isHeldCopy = (event: NostrEvent): boolean => {
  if (!eventStore.hasEvent(event.id)) return false;
  try {
    return getEventHash(event) === event.id;
  } catch {
    return false;
  }
};
eventStore.verifyEvent = (event: NostrEvent) => isHeldCopy(event) || verifySignature(event);

/**
 * Two holes in applesauce-core 6.2.0's `add`, closed here rather than at
 * every caller:
 *
 * - **A kind 5 is acted on before its signature is checked.** `add` hands it
 *   straight to the delete manager, so a forged deletion — any pubkey, any
 *   created_at — removed that key's events and, dated far in the future, kept
 *   every newer genuine version of them out for the session. A kind 5 is
 *   now verified first, by `verifySignature` itself: never by the held-id
 *   shortcut above, since what a kind 5 does is read from its own body, and
 *   the store keeps no kind 5 for a genuine one to be held. Only a test that
 *   turns verification off (`verifyEvent = undefined`) turns it off here too.
 * - **A deleted event is answered with itself, not null.** Every fetcher that
 *   passes on what `add` returns (the pool's `eventStore` option among them)
 *   handed deleted events to the screen as if the store held them. Null now
 *   means "not kept", whatever the reason.
 *
 * Wrapped on the instance, not subclassed: there is one store, built above
 * (services/eventStore.singleton.test).
 */
/**
 * The store's delete manager: private in the library's typings, and the one
 * place that knows what a kind 5 has deleted. Read through `isDeleted` and
 * `deletions$`.
 */
const deletes = (eventStore as unknown as { deletes: IDeleteManager }).deletes;

/**
 * Whether its author has deleted `event` (NIP-09), by a deletion this store has seen.
 * The manager's own check looks an addressable or replaceable event up by its address
 * alone, and a deletion may name one version of it by id: asked as a plain kind's, it
 * looks by id.
 */
export const isDeleted = (event: NostrEvent): boolean =>
  deletes.check(event) || deletes.check({ id: event.id, pubkey: event.pubkey, kind: 1 } as NostrEvent);

/** Fires for each pointer a deletion lands on. */
export const deletions$ = deletes.deleted$;

/**
 * Records a deletion took down, kept aside for the kinds a reader asked for
 * (`keepRemoved`). The store drops a deleted record, and that is enough for
 * most screens, but not for a rule that must know the record was there: the
 * review contracts' section 4 takes a person's newest review across their two
 * `d` forms, and if a removal took that one down, none of theirs stands. With
 * only the store, their older review would stand in for it.
 *
 * Kept when a deletion makes the store drop a record it held, or the store
 * refuses one that arrives after its deletion (once its signature is checked:
 * a forged record set aside could hide its supposed author's real review).
 * The newest `KEPT_REMOVED_MAX` are kept.
 */
const keptKinds = new Set<number>();
const keptRemoved = new Map<string, NostrEvent>();
const KEPT_REMOVED_MAX = 1000;

/** Bumped each time a record is kept aside, for a reader to read `removedRecords` again. */
export const removedRecords$ = new BehaviorSubject(0);

/** Keep aside the records of `kind` that a deletion takes down, for `removedRecords`. */
export function keepRemoved(kind: number): void {
  keptKinds.add(kind);
}

/** The kept-aside records a deletion took down that match `filters`. Never shown: for rules that weigh them. */
export function removedRecords(filters: Filter[]): NostrEvent[] {
  const out: NostrEvent[] = [];
  for (const e of keptRemoved.values()) if (matchFilters(filters, e)) out.push(e);
  return out;
}

function setAside(event: NostrEvent): void {
  if (!keptKinds.has(event.kind) || keptRemoved.has(event.id)) return;
  keptRemoved.set(event.id, event);
  if (keptRemoved.size > KEPT_REMOVED_MAX) keptRemoved.delete(keptRemoved.keys().next().value!);
  removedRecords$.next(removedRecords$.value + 1);
}

/**
 * The held records of a kept kind that a deletion names: by id, or by address
 * when dated no later than it, and by its own author. Looked up before the
 * store acts on it, since the store's check of an addressable record reads
 * only its address, while it drops one an `e` names too.
 */
function heldRecordsNamedBy(deletion: NostrEvent): NostrEvent[] {
  const out: NostrEvent[] = [];
  for (const [name, value] of deletion.tags) {
    if (name === "e" && value) {
      const held = eventStore.getEvent(value);
      if (held && keptKinds.has(held.kind) && held.pubkey === deletion.pubkey) out.push(held);
    } else if (name === "a" && value) {
      const [kind, pubkey, ...d] = value.split(":");
      if (!keptKinds.has(Number(kind)) || pubkey !== deletion.pubkey) continue;
      for (const held of eventStore.getReplaceableHistory(Number(kind), pubkey, d.join(":")) ?? [])
        if (held.created_at <= deletion.created_at) out.push(held);
    }
  }
  return out;
}

/**
 * A relay sent an event the store already holds: that very one, not another
 * version of it. `insert$` says nothing of it, and `update$` can't tell it from
 * a relay still on an older version, or from a copy read off the device.
 */
export const relayConfirmed$ = new Subject<NostrEvent>();

const libraryAdd = eventStore.add.bind(eventStore);
eventStore.add = (event: NostrEvent, fromRelay?: string) => {
  // Whatever way it came in: a relay, the device's cache, the search head start.
  if (!isOwnList(event) && !showableNow(event.pubkey)) return null;
  if (event.kind === kinds.EventDeletion) {
    if (eventStore.verifyEvent && !verifySignature(event)) return null;
    if (!keptKinds.size) return libraryAdd(event, fromRelay);
    const named = heldRecordsNamedBy(event);
    const added = libraryAdd(event, fromRelay);
    for (const held of named) if (!eventStore.hasEvent(held.id)) setAside(held);
    return added;
  } else if (isDeleted(event)) {
    if (keptKinds.has(event.kind) && (!eventStore.verifyEvent || eventStore.verifyEvent(event))) setAside(event);
    return null;
  }
  const kept = libraryAdd(event, fromRelay);
  if (kept && kept !== event && kept.id === event.id && getSeenRelays(event)?.size) relayConfirmed$.next(kept);
  return kept;
};

/**
 * An account we don't show was let in before we knew, so a page may hold a copy of
 * its own (search keeps its results in its components): the app rebuilds the page.
 */
export const blockedLate$ = new Subject<void>();

/** Let go of everything held from an account we turn out not to show (lib/blockedAccounts). */
blocked$.subscribe((pubkey) => {
  let held = false;
  for (const event of [...eventStore.getByFilters({ authors: [pubkey] })])
    if (!isOwnList(event)) held = eventStore.remove(event) || held;
  if (held) blockedLate$.next();
});
// Held before the prefixes were known: asked about now, and dropped above if blocked.
blockedPrefixes$.subscribe(() => {
  const authors = new Set<string>();
  for (const event of eventStore.getByFilters({})) authors.add(event.pubkey);
  for (const pubkey of authors) showableNow(pubkey);
});

// The wasm verifier loads once there is real verifying to do — a results
// page's first frames — never at boot in front of the first screen
// (lib/verifier). On a slow link it takes more to be worth its ~120 KB.
// Not under test: each file would compile its own copy.
if (import.meta.env.MODE !== "test") loadFastVerifierWhenBusy(connectionSpeed() === "normal" ? 30 : 150);
