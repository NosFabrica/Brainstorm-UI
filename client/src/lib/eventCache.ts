/**
 * The events this device keeps between visits, in one place.
 *
 * Two things live here because they are the same mechanism with different
 * settings, not two ideas:
 *
 * - **Profiles (kind 0).** Names and avatars, so a reload does not ask the
 *   relay for sixty kind-0s it already had. A young copy answers on its own;
 *   an older one — however old — is still shown while the relay is asked as
 *   well. Any name beats a spinner, and the relay's answer replaces it.
 * - **Routing (kinds 3, 10002, 10040, 10050).** Where reads and publishes GO —
 *   10050 being where a private message to someone may go at all. Kept,
 *   like profiles, until evicted: a young copy answers alone, an older one
 *   answers while the relays are asked after it. This is
 *   the half that has to be here BEFORE a signature: routing is needed the
 *   moment an event is published, and a lookup at that moment is dead air
 *   before the signer prompt — or a race the publish loses quietly, landing on
 *   the default relays and missing the inbox it was for. `warmRelayLists`
 *   fills this while the reader is still reading (docs/adr/0003).
 * - **The signed-in account's mute list (kind 10000).** So the screens that
 *   hide muted people have the list on the first render instead of after a
 *   relay round trip. Theirs ONLY: other people's arrive in the store too (a
 *   profile's "muted by" reads dozens), and a mute list can run to thousands
 *   of entries — they would crowd the profiles and routing out of the cache.
 * - **The signed-in account's Blossom servers (kind 10063) and Observer site
 *   (kind 35128, `d=observer`).** So the front page lists the reader's earlier
 *   papers, and knows where to fetch them, on the first render instead of
 *   after a relay read. Theirs ONLY, like the mute list: other people's are
 *   unbounded and nothing here waits on them. The one exception is the site
 *   their runner prints for them (NIP-FB: their Brainstorm Assistant's own
 *   kind 35128, `["p", reader]`): one row, by the runner their own signed
 *   schedule last named (`rememberObserverRunner`), tagging them.
 * - **The signed-in account's morning schedule (kind 34817, `d=observer`) and
 *   AI keys list (kind 12000).** So the Observer's card and the AI model
 *   settings show what the reader set on the first render, while the relays
 *   are asked behind them. Theirs ONLY. Both are encrypted to the reader (the
 *   schedule to their Assistant too, when it prints), so what sits here is the
 *   same ciphertext their relays hold, never the decrypted tags or keys; it is
 *   dropped on sign-out with the rest, and an edit still reads the relays
 *   before it builds on a copy (services/observerSchedule).
 *
 * - **What the reader opened** (articles, list headers, public list sets, recent notes), only
 *   while signed in: lib/openedCache, in the same database under the same quotas.
 *
 * What may NOT be kept: kind 30078. It is per-account data encrypted to self
 * and scoped by an `authors` filter alone, so persisting it would carry one
 * account's ciphertext across a switch into shared browser storage. (The
 * schedule and keys list are kept as the mute list is: one coordinate each, for
 * the account being hydrated only, and hydrated for that account alone.) Anything
 * else new is unbounded, or nothing waits on it.
 *
 * The copy is advisory, never authoritative: these are replaceable kinds, so a
 * newer `created_at` always wins, and everything the app learns is written back
 * (`startEventCacheSync`) so a held copy cannot sit here uncorrected.
 */
import type { NostrEvent } from "nostr-tools";

import { getSeenRelays } from "applesauce-core/helpers/relays";

import { onOneConnection, openDb as openIdb } from "./idb";
import { eventStore, relayConfirmed$ } from "./eventStore";
import { loadKnownFollowList } from "./followStore";
import { parseRelayList } from "./relayList";
import { askOnce, replaceableAskKey, REPLACEABLE_ASK_WINDOW } from "./askOnce";
import { requestNewest } from "./relayRequest";
import { PROFILE_RELAYS } from "./relays";
import { verifySignature } from "./verifier";
import { whenIdle } from "./idle";
import { capMap } from "./boundedMap";

const DB_NAME = "brainstorm-events";
const STORE = "events";

/** Kind 0's own database, before profiles and routing shared one. */
const LEGACY_PROFILE_DB = "brainstorm-profiles";

/**
 * How long a held profile answers without the relay being asked as well. There
 * is no second age: an older copy is shown for as long as the device keeps it
 * (its kind's quota bounds that), and asked after every time.
 */
export const PROFILE_FRESH_MS = 60 * 60 * 1000;

/**
 * How long a held routing event answers without the relays being asked as
 * well. Past it the copy still answers — an hours-old relay list routes far
 * better than the default set a miss falls back to — and is refreshed behind
 * it (`refreshStale`).
 */
const ROUTING_FRESH_MS = 30 * 60 * 1000;

/** How long writes are gathered before they go to the device. */
const WRITE_BATCH_MS = 2000;

/**
 * A row's last use is written again only once it is this old: eviction needs to
 * know this week's people from last month's, not the order of one page's names.
 */
const USE_GRAIN_MS = 60 * 60 * 1000;

/** NIP-B7 Blossom server list. */
const BLOSSOM_SERVER_LIST_KIND = 10063;
/** The Observer site's manifest and its one `d` — restated, as RELAY_LIST_KIND is, to keep this module a leaf. */
const OBSERVER_SITE_KIND = 35128;
const OBSERVER_D = "observer";

/** NIP-FB scheduled task (the morning schedule, `d=observer`) and NIP-FA AI keys list, restated likewise. */
const SCHEDULE_KIND = 34817;
const AGENT_KEYS_KIND = 12000;

/** Kinds worth a disk read. Everything else is unbounded or nobody waits on it. */
export const CACHED_KINDS = [
  0,
  3,
  10000,
  10002,
  10040,
  10050,
  BLOSSOM_SERVER_LIST_KIND,
  OBSERVER_SITE_KIND,
  SCHEDULE_KIND,
  AGENT_KEYS_KIND,
];
const CACHED = new Set(CACHED_KINDS);

/**
 * How many rows of each kind the device holds; past it, the least recently used
 * of THAT kind go. One count for the lot let a crowd of strangers' relay lists
 * push out the names of people the reader sees every day. Follow lists run to
 * 200 KB apiece, so few are kept.
 */
const QUOTA: Record<number, number> = {
  0: 2000,
  3: 200,
  10002: 1000,
  10040: 300,
  10050: 300,
  // What was opened (lib/openedCache).
  30023: 200,
  30040: 100,
  39998: 300,
  30000: 100,
  30003: 100,
  30004: 100,
  1: 700,
  1111: 300,
};
/** Notes and comments: kept by id, having no coordinate. */
export const NOTE_KINDS: ReadonlySet<number> = new Set([1, 1111]);
/** The account's own kinds: one row per account that signed in here. */
const OWN_QUOTA = 50;
export const quotaOf = (kind: number): number => QUOTA[kind] ?? OWN_QUOTA;

/** Cached for the account being hydrated only — see the module comment. */
const OWN_ONLY = new Set([10000, BLOSSOM_SERVER_LIST_KIND, OBSERVER_SITE_KIND, SCHEDULE_KIND, AGENT_KEYS_KIND]);

/** The one `d` kept for an addressable kind. A replaceable kind's `d`, if it has one, means nothing. */
const KEPT_D: Record<number, string> = { [OBSERVER_SITE_KIND]: OBSERVER_D, [SCHEDULE_KIND]: OBSERVER_D };

const dOf = (event: NostrEvent) => event.tags.find((tag) => tag[0] === "d")?.[1] ?? "";

/** Whether this is the one address kept of its kind — always, for a replaceable kind. */
const keptAddress = (event: NostrEvent) => !(event.kind in KEPT_D) || KEPT_D[event.kind] === dOf(event);

/** Whether this event belongs on the device at all — kind, whose, and which address. */
function keepable(event: NostrEvent): boolean {
  if (!CACHED.has(event.kind)) return false;
  if (OWN_ONLY.has(event.kind) && event.pubkey !== hydratingFor && !isRunnerSite(event)) return false;
  return keptAddress(event);
}

/** Where the runner each reader's schedule names is remembered (lib/accountStorage). */
const OBSERVER_RUNNER_NS = "brainstorm_observer_runner";
const HEX_KEY = /^[0-9a-f]{64}$/;
/** This session's reads of it: `keepable` runs on every store insert. */
const runners = new Map<string, string | null>();

/**
 * The runner `reader`'s own signed schedule last named (NIP-FB, Runner), as this device
 * remembers it — whose Observer site for them is kept here, and put in the store at boot
 * so their paper is on the first render. Null when none is remembered.
 */
export function rememberedObserverRunner(reader: string): string | null {
  if (runners.has(reader)) return runners.get(reader)!;
  let runner: string | null = null;
  try {
    const raw = localStorage.getItem(`${OBSERVER_RUNNER_NS}:${reader}`);
    runner = raw && HEX_KEY.test(raw) && raw !== reader ? raw : null;
  } catch {
    /* no storage: nothing remembered */
  }
  runners.set(reader, runner);
  return runner;
}

/**
 * Remember the runner `reader`'s own signed schedule names, or (null) that it names none.
 * Only ever from that schedule: a key a site names for itself is never trusted here.
 */
/** Every reader's remembered runner, on this device: sign-out, with the rest of the cache. */
function forgetRememberedRunners(): void {
  try {
    const prefix = `${OBSERVER_RUNNER_NS}:`;
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key?.startsWith(prefix)) keys.push(key);
    }
    for (const key of keys) localStorage.removeItem(key);
  } catch {
    /* no storage: nothing was remembered there */
  }
}

export function rememberObserverRunner(reader: string, runner: string | null): void {
  const next = runner && HEX_KEY.test(runner) && runner !== reader ? runner : null;
  if (rememberedObserverRunner(reader) === next) return;
  runners.set(reader, next);
  try {
    if (next) localStorage.setItem(`${OBSERVER_RUNNER_NS}:${reader}`, next);
    else localStorage.removeItem(`${OBSERVER_RUNNER_NS}:${reader}`);
  } catch {
    /* no storage: kept for this session only */
  }
  // Kept from now on: the copy the store already holds goes to the device too.
  if (next) {
    const held = eventStore.getReplaceable(OBSERVER_SITE_KIND, next, OBSERVER_D) as NostrEvent | undefined;
    if (held) void writeEvents([held]);
  }
}

/** The signed-in reader's runner's site for them: the one other author's 35128 kept. */
function isRunnerSite(event: NostrEvent): boolean {
  if (event.kind !== OBSERVER_SITE_KIND || !hydratingFor) return false;
  const runner = rememberedObserverRunner(hydratingFor);
  return !!runner && event.pubkey === runner && event.tags.some((tag) => tag[0] === "p" && tag[1] === hydratingFor);
}

/** NIP-65, restated so this module needs no import from the routing one. */
const RELAY_LIST_KIND = 10002;

const freshLimit = (kind: number) => (kind === 0 ? PROFILE_FRESH_MS : ROUTING_FRESH_MS);

export interface CachedRow {
  /** `kind:pubkey:d` — one row per replaceable coordinate. */
  addr: string;
  pubkey: string;
  kind: number;
  event: NostrEvent;
  /** When this copy was last learned, or confirmed by a relay: its age. */
  at: number;
}

/**
 * The row as the device keeps it. There `at` is when it was last USED, the
 * eviction order (and what the indexes are over), and `learned` is its age. One
 * from before the two were told apart has only `at`, which was both.
 */
export interface StoredRow extends CachedRow {
  learned?: number;
}

/** A change to a held row's times, made only while it still holds the event `id`. */
export interface RowTouch {
  addr: string;
  id: string;
  used: number;
  /** Set when a relay confirmed the copy; its age is otherwise left alone. */
  learned?: number;
}

export function coordinate(event: NostrEvent): string {
  const d = event.tags.find((tag) => tag[0] === "d")?.[1] ?? "";
  return `${event.kind}:${event.pubkey}:${d}`;
}

/** The row an event is kept under: its coordinate, or `e:<id>` for a note. */
export const rowAddress = (event: NostrEvent): string =>
  NOTE_KINDS.has(event.kind) ? `e:${event.id}` : coordinate(event);

/** What this module needs of the device's storage. */
export interface CacheStore {
  get: (addrs: string[]) => Promise<CachedRow[]>;
  put: (rows: CachedRow[]) => Promise<void>;
  touch: (touches: RowTouch[]) => Promise<void>;
  count: (kind: number) => Promise<number>;
  /** The `n` least recently used of one kind. */
  oldest: (kind: number, n: number) => Promise<string[]>;
  /** The `n` most recently used of one kind that are `wanted`, looking through `look` rows at most. */
  newest: (kind: number, n: number, wanted?: (row: CachedRow) => boolean, look?: number) => Promise<CachedRow[]>;
  /** The rows of one kind no relay has sent since `before`. */
  unconfirmed: (kind: number, before: number) => Promise<string[]>;
  remove: (addrs: string[]) => Promise<void>;
  clear: () => Promise<void>;
}

let store: CacheStore | null | undefined;

/** Rows by kind, least recently used first: what a kind's quota counts and evicts by. */
const BY_KIND = "kind_at";

function build(db: IDBDatabase, upgrade: IDBTransaction | null): void {
  let events: IDBObjectStore | undefined;
  if (db.objectStoreNames.contains(STORE)) events = upgrade?.objectStore(STORE);
  else {
    events = db.createObjectStore(STORE, { keyPath: "addr" });
    // Unread now; a tab still running an earlier build evicts by it.
    events.createIndex("at", "at");
    events.createIndex("pubkey", "pubkey");
  }
  // Filled from the rows already there: both its fields were always on them.
  if (events && !events.indexNames.contains(BY_KIND)) events.createIndex(BY_KIND, ["kind", "at"]);
}

/** Whether this database is as `build` makes it. */
function built(db: IDBDatabase): boolean {
  return (
    db.objectStoreNames.contains(STORE) &&
    db.transaction(STORE, "readonly").objectStore(STORE).indexNames.contains(BY_KIND)
  );
}

/**
 * The database, with its store and index guaranteed.
 *
 * Opened WITHOUT a version on purpose. Two things can leave the store missing:
 * a first run (nothing exists yet) and anything that opened
 * `brainstorm-events` versionless before we did, which creates it at version 1
 * with no object store — and `onupgradeneeded` never fires again at that
 * version, so every transaction would throw, be swallowed by the guards that
 * make a missing cache survivable, and the cache would be silently dead. A
 * third, a device from before the per-kind index, is stepped forward the same
 * way, with its rows.
 *
 * A versionless open adopts whatever is there, so the repair below can step
 * PAST it. Naming a fixed version here instead would work exactly once: the
 * repair moves the database to 2, and every later open at 1 then fails with a
 * VersionError — the cache dead for good rather than for a session.
 */
async function open(): Promise<IDBDatabase> {
  const db = await openIdb(DB_NAME, undefined, build);
  if (built(db)) return db;
  const version = db.version + 1;
  db.close();
  return openIdb(DB_NAME, version, build);
}

/** Every row of one kind, in the `BY_KIND` index. */
const ofKind = (kind: number) => IDBKeyRange.bound([kind], [kind, []]);

function indexedDbStore(): CacheStore | null {
  if (typeof indexedDB === "undefined") return null;
  // Every loader batch, author-queue batch and write batch comes through here.
  const run = onOneConnection(open, STORE);

  return {
    // One transaction for the whole set, one lookup per coordinate inside it:
    // the requests are pipelined, not serialized, and only the rows asked about
    // are read — not every cached kind of every author, someone's 200 KB
    // follow list deserialised to answer a lookup for their name.
    get: async (addrs) =>
      (await run<CachedRow[]>("readonly", (s, keep) => {
        const found: CachedRow[] = [];
        keep(found);
        for (const addr of addrs) {
          const req = s.get(addr);
          req.onsuccess = () => req.result && found.push(req.result as CachedRow);
        }
      })) ?? [],

    put: async (rows) => {
      await run("readwrite", (s) => rows.forEach((row) => s.put(row)));
    },

    // Read and written in one transaction, so a newer copy written meanwhile is never undone.
    touch: async (touches) => {
      await run("readwrite", (s) => {
        for (const { addr, id, used, learned } of touches) {
          const req = s.get(addr);
          req.onsuccess = () => {
            const row = req.result as StoredRow | undefined;
            if (row?.event?.id !== id) return;
            s.put({ ...row, at: used, learned: learned ?? row.learned ?? row.at } satisfies StoredRow);
          };
        }
      });
    },

    count: async (kind) =>
      (await run<number>("readonly", (s, keep) => {
        const req = s.index(BY_KIND).count(ofKind(kind));
        req.onsuccess = () => keep(req.result);
      })) ?? 0,

    oldest: async (kind, n) =>
      (await run<string[]>("readonly", (s, keep) => {
        const keys: string[] = [];
        keep(keys);
        const cursor = s.index(BY_KIND).openKeyCursor(ofKind(kind));
        cursor.onsuccess = () => {
          const c = cursor.result;
          if (!c || keys.length >= n) return;
          keys.push(String(c.primaryKey));
          c.continue();
        };
      })) ?? [],

    newest: async (kind, n, wanted = () => true, look = Infinity) =>
      (await run<CachedRow[]>("readonly", (s, keep) => {
        const rows: CachedRow[] = [];
        let left = look;
        keep(rows);
        const cursor = s.index(BY_KIND).openCursor(ofKind(kind), "prev");
        cursor.onsuccess = () => {
          const c = cursor.result;
          if (!c) return;
          const row = c.value as CachedRow;
          if (wanted(row)) rows.push(row);
          if (rows.length < n && --left > 0) c.continue();
        };
      })) ?? [],

    // Read through a row at a time: the index knows when one was last used, not how old it is.
    unconfirmed: async (kind, before) =>
      (await run<string[]>("readonly", (s, keep) => {
        const addrs: string[] = [];
        keep(addrs);
        const cursor = s.index(BY_KIND).openCursor(ofKind(kind));
        cursor.onsuccess = () => {
          const c = cursor.result;
          if (!c) return;
          const row = c.value as StoredRow;
          if ((row.learned ?? row.at) <= before) addrs.push(row.addr);
          c.continue();
        };
      })) ?? [],

    remove: async (addrs) => {
      await run("readwrite", (s) => addrs.forEach((addr) => s.delete(addr)));
    },

    clear: async () => {
      await run("readwrite", (s) => s.clear());
    },
  };
}

export function device(): CacheStore | null {
  if (store === undefined) {
    try {
      store = indexedDbStore();
    } catch {
      store = null;
    }
  }
  return store;
}

/**
 * A cached event is only as trustworthy as the disk it came from, and
 * IndexedDB is writable by anything that can run script on this origin.
 *
 * The ROUTING kinds are verified, because a forged kind-10002 steers where we
 * PUBLISH. Kind 0 is not checked here: it is display only, the store verifies
 * it on the way in anyway, and the one place a profile field is acted on —
 * `getVerifiedProfileLud16`, before paying — verifies the event itself.
 * Through the shared verifier (lib/verifier), so a row checked here and then
 * added to the store is verified once, not twice, and a row read again later
 * in the session is not verified again at all.
 */
function trustworthy(row: CachedRow | undefined): row is CachedRow {
  const event = row?.event;
  if (!event || !CACHED.has(event.kind) || event.pubkey !== row.pubkey) return false;
  if (!keptAddress(event)) return false;
  if (event.kind === 0) return true;
  return verifySignature(event);
}

/**
 * When the device learned each copy it handed out this session, by event id,
 * so a later reader of the store's copy can still tell an old one from a fresh
 * one (services/authorProfileQueue). Bounded, as the device is.
 */
const learnedAt = new Map<string, number>();
const MAX_LEARNED = 4000;

function noteLearned(rows: CachedRow[]): void {
  for (const row of rows) {
    learnedAt.delete(row.event.id);
    learnedAt.set(row.event.id, row.at);
  }
  // A Map iterates in insertion order: the first keys are the least recently read.
  capMap(learnedAt, MAX_LEARNED);
}

/** When a relay last sent each copy this session, by event id: what the device is told, and spared. */
const confirmedAt = new Map<string, number>();
const MAX_CONFIRMED = 4000;

/**
 * When the device learned `event`, if this session read it off the device:
 * undefined for a copy that came from a relay (fresh by definition), or that
 * the device never had.
 */
export function deviceLearnedAt(event: NostrEvent): number | undefined {
  return learnedAt.get(event.id);
}

/** Uses the device has yet to be told of, by address: gathered, as writes are. */
const used = new Map<string, RowTouch>();
let useTimer: ReturnType<typeof setTimeout> | undefined;

export function noteUsed(rows: CachedRow[]): void {
  const now = Date.now();
  for (const { addr, event, at } of rows)
    if (at < now - USE_GRAIN_MS) used.set(addr, { addr, id: event.id, used: now });
  if (used.size) useTimer ??= setTimeout(flushUsed, WRITE_BATCH_MS);
}

function flushUsed(): void {
  useTimer = undefined;
  const touches = [...used.values()];
  used.clear();
  void device()
    ?.touch(touches)
    .catch(() => undefined);
}

function forgetUsed(): void {
  clearTimeout(useTimer);
  useTimer = undefined;
  used.clear();
}

/** The rows held for these coordinates, with their age — however old; eviction is the only expiry. */
async function liveRows(addrs: string[]): Promise<CachedRow[]> {
  const s = device();
  if (!s || addrs.length === 0) return [];
  try {
    const held = (await s.get(addrs)).filter((row) => trustworthy(row));
    noteUsed(held);
    // Confirmed this session, and the device not told yet: as young as that all the same.
    const rows = held.map(({ learned, ...row }: StoredRow) => ({
      ...row,
      at: Math.max(learned ?? row.at, confirmedAt.get(row.event.id) ?? 0),
    }));
    noteLearned(rows);
    return rows;
  } catch {
    return []; // the device has nothing to say — ask the relay
  }
}

/** The profiles held for these pubkeys, with their age — however old. */
export async function readProfileRows(pubkeys: string[]): Promise<Map<string, CachedRow>> {
  const held = new Map<string, CachedRow>();
  for (const row of await liveRows(pubkeys.map((pk) => `0:${pk}:`))) held.set(row.pubkey, row);
  return held;
}

/**
 * Held events, for applesauce's `cacheRequest` — every one, however old.
 *
 * That hook REMOVES the pointers it answers from the loading sequence, so a
 * copy past its freshness window would otherwise pin that author to it: the
 * relays would never be asked again. Those are answered AND refreshed behind
 * the answer (`refreshStale`), which is what bounds staleness now — not
 * withholding the copy and making the reader wait on the relays for it.
 */
export async function cachedEventsForFilters(
  filters: { kinds?: number[]; authors?: string[]; "#d"?: string[] }[],
): Promise<NostrEvent[]> {
  // Exact coordinates, not "everything by these authors": every cached kind is
  // replaceable, so a filter names its rows outright — `kind:pubkey:d`, the d
  // the filter carries, or else the one d this cache keeps for that kind
  // (`KEPT_D`: the Observer site's `observer`, empty for the rest).
  const addrs = new Set<string>();
  for (const filter of filters) {
    const kinds = (filter.kinds ?? CACHED_KINDS).filter((kind) => CACHED.has(kind));
    for (const pubkey of filter.authors ?? [])
      for (const kind of kinds)
        for (const d of filter["#d"] ?? [KEPT_D[kind] ?? ""]) addrs.add(`${kind}:${pubkey}:${d}`);
  }
  if (!addrs.size) return [];
  const rows = await liveRows([...addrs]);

  const now = Date.now();
  const stale: CachedRow[] = [];
  const out = new Map<string, NostrEvent>();
  for (const row of rows) {
    // A row keyed under one coordinate but holding another's event answers nothing.
    if (out.has(row.event.id) || coordinate(row.event) !== row.addr) continue;
    out.set(row.event.id, row.event);
    if (row.at < now - freshLimit(row.kind)) stale.push(row);
  }
  if (stale.length) void refreshStale(stale);
  return [...out.values()];
}

/** When each coordinate was last sent to the relays for a refresh. */
const refreshedAt = new Map<string, number>();
/** Claims remembered at most: forgetting one costs, at worst, a refresh asked twice. */
const MAX_REFRESH_CLAIMS = 5000;

/** NIP-85 trust-provider declaration: the one cached kind refreshed on its author's relays. */
const TRUST_PROVIDER_KIND = 10040;
/** How many of an author's relays a refresh asks — MAX_RELAYS_PER_AUTHOR, restated to avoid the import cycle. */
const REFRESH_RELAYS_PER_AUTHOR = 4;

/**
 * Claim the refresh of one coordinate: true if nobody has sent it to the
 * relays within its freshness window, and records that this caller now has.
 * Shared by every path that refreshes a stale copy — this module's and the
 * author queue's — so one person shown two ways is refreshed once.
 */
export function claimRefresh(addr: string, kind: number): boolean {
  const now = Date.now();
  if ((refreshedAt.get(addr) ?? 0) >= now - freshLimit(kind)) return false;
  // Re-inserted, so the oldest claims are the first forgotten past the cap.
  refreshedAt.delete(addr);
  refreshedAt.set(addr, now);
  capMap(refreshedAt, MAX_REFRESH_CLAIMS);
  return true;
}

/**
 * Ask the relays after copies that answered past their freshness window.
 *
 * Once per coordinate per window: a page asks for the same people many times
 * over, and one refresh covers every one of those reads. Whatever comes back
 * lands in the store — and so on the device — for the next read. Routed by
 * the author's relay list where the store has one, as `revalidate` is: a
 * kind-10040 that lives only on their own relays is not refreshed by asking
 * the default set. Their relay list itself is looked up where relay lists are
 * indexed (the loader's lookup relays).
 */
async function refreshStale(rows: CachedRow[]): Promise<void> {
  const due = rows.filter((row) => claimRefresh(row.addr, row.kind));
  if (!due.length) return;
  // Imported here for the reason `revalidate` gives: a static import back
  // into `lib/loaders` closes a cycle at module init.
  const { loadReplaceable } = await import("./loaders");
  await Promise.all(
    due.map((row) => {
      // Profiles, contact and relay lists are asked where they are indexed:
      // the loader's lookup relays. Only a kind-10040 needs its author's own
      // relays — and only a few of them, since the loader unions every
      // pointer's relays in a batch and a page of stale authors would
      // otherwise open all of theirs at once.
      const list =
        row.kind === TRUST_PROVIDER_KIND ? eventStore.getReplaceable(RELAY_LIST_KIND, row.pubkey) : undefined;
      const write = list ? parseRelayList(list as NostrEvent).write.slice(0, REFRESH_RELAYS_PER_AUTHOR) : [];
      return loadReplaceable(row.kind, row.pubkey, {
        identifier: row.event.tags.find((tag) => tag[0] === "d")?.[1],
        relays: write.length ? write : undefined,
        fromRelays: true,
        timeoutMs: 8000,
      }).catch(() => undefined);
    }),
  );
}

/**
 * Hold these events for next time, newest copy winning, least recently used
 * evicted. `confirmed` names (by id) the ones a relay sent: the copy already
 * held is that old no longer.
 */
export function writeEvents(events: NostrEvent[], confirmed: ReadonlySet<string> = NONE): Promise<void> {
  return holdEvents(events.filter(keepable), confirmed);
}

/** `writeEvents` for events already judged worth keeping. */
export async function holdEvents(worth: NostrEvent[], confirmed: ReadonlySet<string>): Promise<void> {
  const s = device();
  if (!s || worth.length === 0) return;
  const era = clears;
  try {
    const addrs = worth.map(rowAddress);
    const held = new Map((await s.get(addrs)).map((row) => [row.addr, row.event]));
    const at = Date.now();
    // Only a copy that BEATS the held one is written (NIP-01: newer, or on a
    // tie the lower id). The one already held only has its age renewed, and only
    // if a relay sent it: every copy served from the device goes back through
    // the store, and renewing on that would make a copy read often look fresh
    // for good, and so never be refreshed.
    const beats = (event: NostrEvent, row: NostrEvent | undefined) =>
      !row || event.created_at > row.created_at || (event.created_at === row.created_at && event.id < row.id);
    const rows = worth
      .filter((event) => beats(event, held.get(rowAddress(event))))
      .map((event) => ({ addr: rowAddress(event), pubkey: event.pubkey, kind: event.kind, event, at, learned: at }));
    const renewed = worth.filter((event) => confirmed.has(event.id) && held.get(rowAddress(event))?.id === event.id);
    // Signed out while the device was being read: nothing of that session goes back.
    if (era !== clears) return;
    if (renewed.length)
      await s.touch(renewed.map((event) => ({ addr: rowAddress(event), id: event.id, used: at, learned: at })));
    if (rows.length === 0 || era !== clears) return;
    await s.put(rows);
    const added = new Map<number, Set<string>>();
    for (const { addr, kind } of rows) {
      if (!added.has(kind)) added.set(kind, new Set());
      if (!held.has(addr)) added.get(kind)!.add(addr);
    }
    for (const [kind, addrs] of added) {
      const over = (await heldCount(s, kind, addrs.size)) - quotaOf(kind);
      if (over <= 0) continue;
      await s.remove(await s.oldest(kind, over));
      rowCounts.set(kind, quotaOf(kind));
    }
  } catch {
    /* no room, no storage, no matter */
  }
}

const NONE: ReadonlySet<string> = new Set();

/**
 * How many rows of each kind the device holds, kept here rather than counted on
 * every flush: a count is a transaction of its own, one more per batch for a
 * number that only moves by what this tab writes. Other tabs write too, so all
 * are counted again every few flushes — a quota is a bound on growth, not an
 * exact figure.
 */
const rowCounts = new Map<number, number>();
let flushesSinceCount = 0;
const RECOUNT_EVERY = 20;

/** Take rows off the device: the counts above no longer hold. */
export async function dropRows(addrs: string[]): Promise<void> {
  if (!addrs.length) return;
  await device()
    ?.remove(addrs)
    .catch(() => undefined);
  rowCounts.clear();
}

async function heldCount(s: CacheStore, kind: number, added: number): Promise<number> {
  if (++flushesSinceCount >= RECOUNT_EVERY) {
    rowCounts.clear();
    flushesSinceCount = 0;
  }
  const known = rowCounts.get(kind);
  const count = known === undefined ? await s.count(kind) : known + added;
  rowCounts.set(kind, count);
  return count;
}

let hydration: Promise<number> | null = null;
let hydratingFor: string | null = null;

/** The account the cache is up for: null signed out. */
export const cacheAccount = (): string | null => hydratingFor;

/** How many times the cache was cleared, and who else must drop what they hold for it. */
let clears = 0;
const onClear = new Set<() => void>();
export function whenCacheCleared(drop: () => void): void {
  onClear.add(drop);
}

/** Long enough for a disk read, short enough that nobody stares at a spinner. */
const HYDRATION_DEADLINE_MS = 1500;

/**
 * Resolves once hydration has finished, or immediately when none was started.
 *
 * The routed reads await this, because hydration is asynchronous and a query
 * that fires first would miss a relay list that is about to be in the store and
 * go to the relays for nothing. Bounded: a storage layer that never answers
 * must not hang the app instead of falling back to the relays.
 */
export function whenHydrated(): Promise<void> {
  if (!hydration || hydrationSettled) return Promise.resolve();
  // One deadline per hydration, shared by every caller: each routed read
  // calls this, and a timer apiece would be hundreds of them on a busy page.
  hydrationDeadline ??= Promise.race([
    hydration.then(() => undefined),
    new Promise<void>((resolve) => setTimeout(resolve, HYDRATION_DEADLINE_MS)),
  ]);
  return hydrationDeadline;
}

/** Whether the current hydration has finished; after that `whenHydrated` costs nothing. */
let hydrationSettled = false;
let hydrationDeadline: Promise<void> | null = null;

function trackHydration(running: Promise<number>): Promise<number> {
  hydrationSettled = false;
  hydrationDeadline = null;
  const settle = () => {
    if (hydration === running) hydrationSettled = true;
  };
  running.then(settle, settle);
  return running;
}

/**
 * Put the active account's own ROUTING events into the store, then refresh them.
 *
 * `loadReplaceable` checks the store synchronously and returns on a hit, so a
 * hydrated event costs no network AND skips the loader's buffer — which is what
 * removes the round trips a cold start otherwise pays before it can route.
 *
 * Profiles are not hydrated: they reach the store through `cacheRequest` on
 * demand, and hydrating every one of them would be a signature check and a
 * store insert for people this visit may never mention.
 */
export function hydrateEventStore(pubkey: string | null | undefined): Promise<number> {
  if (!pubkey) return Promise.resolve(0);
  // Keyed by WHO, not just "has run": switching accounts has to hydrate the
  // account switched to, and a bare guard would hand back the previous one's.
  if (hydration && hydratingFor === pubkey) return hydration;
  hydratingFor = pubkey;
  hydration = hydrate(pubkey);
  return trackHydration(hydration);
}

async function hydrate(pubkey: string): Promise<number> {
  const held: NostrEvent[] = [];

  // The contact-list snapshot predates this cache and every existing user
  // already has one — a kind-3 in the store on the first render, for free.
  const snapshot = loadKnownFollowList(pubkey)?.event as NostrEvent | undefined;
  if (snapshot && trustworthy({ addr: "", pubkey, kind: snapshot.kind, event: snapshot, at: 0 })) {
    held.push(snapshot);
  }

  const own = CACHED_KINDS.filter((kind) => kind !== 0).map((kind) => `${kind}:${pubkey}:${KEPT_D[kind] ?? ""}`);
  const runner = rememberedObserverRunner(pubkey);
  if (runner) own.push(`${OBSERVER_SITE_KIND}:${runner}:${OBSERVER_D}`);
  for (const row of await liveRows(own)) {
    // A runner's row is theirs only while it is still their site for this reader.
    if (row.pubkey !== pubkey && !row.event.tags.some((tag) => tag[0] === "p" && tag[1] === pubkey)) continue;
    held.push(row.event);
  }

  let added = 0;
  for (const event of held) {
    try {
      // Replaceable, so the store keeps whichever is newest — a stale cached
      // copy loses to anything the relays have already returned.
      eventStore.add(event);
      added += 1;
    } catch {
      /* one bad row must not cost the rest */
    }
  }

  // Once the first screen is up: the hydrated copies are already answering,
  // and these REQs would otherwise go out alongside the ones that screen makes.
  // Only the account's own: the runner's site is asked for by the page that shows it
  // (useRunnerSite).
  whenIdle(() => void revalidate(held.filter((event) => event.pubkey === pubkey)), {
    timeoutMs: REVALIDATE_WITHIN_MS,
  });
  return added;
}

/** The longest the boot revalidation waits for an idle moment. */
const REVALIDATE_WITHIN_MS = 3000;

/**
 * The kinds the signed-in screens ask for themselves the moment they mount
 * (`useMyFollows`, `useSocialActions`): revalidated under the very ask those
 * hooks make — same key, same newest-across-the-outbox read — so whichever
 * goes first, the other joins it instead of asking again.
 */
const ASKED_BY_HOOKS = new Set([3, 10000]);

/**
 * Re-ask the relays for everything we hydrated, and let the store settle it.
 *
 * Not optional: the address loader's sequence STOPS at its first hit and
 * `loadReplaceable` returns a held event without asking anyone, so hydrating
 * without refreshing would pin a user to the relay list they had when the cache
 * was written, forever.
 */
async function revalidate(events: NostrEvent[]): Promise<void> {
  // `loadReplaceable` imported here, not at the top: `lib/loaders` imports THIS
  // module, and a static import back would close the cycle at the one moment it
  // matters — module init, where the loader is built. `lib/relayRouting` the
  // same, for `outboxRelays`. `parseRelayList` needs no such dance: it lives
  // in `lib/relayList`, a leaf, imported statically above.
  const [{ loadReplaceable }, { outboxRelays }] = await Promise.all([import("./loaders"), import("./relayRouting")]);

  // ROUTED, not left to the lookup relays: a kind-10040 that lives only on the
  // user's own relays would otherwise be "refreshed" against a set that never
  // had it, and the stale disk copy would serve for the rest of the session.
  // The head of the list only, as every other routed read takes it: a
  // kind-10002 naming thirty relays is not thirty sockets at boot.
  const cachedList = events.find((event) => event.kind === RELAY_LIST_KIND);
  const write = cachedList ? parseRelayList(cachedList).write.slice(0, REFRESH_RELAYS_PER_AUTHOR) : [];
  const relays = write.length ? write : undefined;

  await Promise.all(
    events.map((event) => {
      if (ASKED_BY_HOOKS.has(event.kind)) {
        // Relay-first, newest wins, from the outbox the hooks read: the follow
        // list's wipe guard reads its own evidence fresh (services/socialActions),
        // so sharing this ask can only spare it a REQ, never feed it a stale copy.
        const key = replaceableAskKey(event.kind, event.pubkey);
        return (
          askOnce(key, REPLACEABLE_ASK_WINDOW, async () =>
            requestNewest(
              await outboxRelays(event.pubkey, PROFILE_RELAYS),
              { kinds: [event.kind], authors: [event.pubkey], limit: 5 },
              10_000,
            ),
          )?.catch(() => undefined) ?? Promise.resolve()
        );
      }
      const identifier = event.tags.find((tag) => tag[0] === "d")?.[1];
      return loadReplaceable(event.kind, event.pubkey, {
        identifier,
        relays,
        fromRelays: true,
        timeoutMs: 8000,
      }).catch(() => undefined);
    }),
  );
}

let stopWriting: (() => void) | null = null;

/**
 * Keep the device's copy level with whatever the app learns: a profile from a
 * search, a relay list from a loader, the User's own edit — all arrive in the
 * store, so that is where this listens. Without it a held copy would answer for
 * its whole life while a newer one sat in memory beside it.
 */
export function startEventCacheSync(): () => void {
  if (stopWriting) return stopWriting;
  const pending = new Map<string, NostrEvent>();
  const confirmed = new Set<string>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const flush = () => {
    timer = undefined;
    const batch = [...pending.values()];
    const sent = new Set(confirmed);
    pending.clear();
    confirmed.clear();
    void writeEvents(batch, sent);
  };
  const queue = (event: NostrEvent) => {
    const addr = coordinate(event);
    const waiting = pending.get(addr);
    if (waiting && waiting.created_at >= event.created_at) return;
    pending.set(addr, event);
    // Batched: a page of results inserts a hundred of these in a burst.
    timer ??= setTimeout(flush, WRITE_BATCH_MS);
  };
  /** A relay sent this very copy: it is as good as learned now, on the device too. */
  const confirm = (event: NostrEvent) => {
    learnedAt.delete(event.id);
    const now = Date.now();
    // Told once per half window: relay after relay sends the same page of people.
    if ((confirmedAt.get(event.id) ?? 0) > now - freshLimit(event.kind) / 2) return;
    confirmedAt.delete(event.id);
    confirmedAt.set(event.id, now);
    capMap(confirmedAt, MAX_CONFIRMED);
    confirmed.add(event.id);
  };
  const sub = eventStore.insert$.subscribe((event: NostrEvent) => {
    if (!keepable(event)) return;
    // From a relay, or off the device: only the pool marks who sent it.
    if (getSeenRelays(event)?.size) confirm(event);
    queue(event);
  });
  sub.add(
    relayConfirmed$.subscribe((event) => {
      if (!keepable(event)) return;
      confirm(event);
      if (confirmed.has(event.id)) queue(event);
    }),
  );
  stopWriting = () => {
    sub.unsubscribe();
    if (timer) clearTimeout(timer);
    pending.clear();
    confirmed.clear();
    stopWriting = null;
  };
  return stopWriting;
}

/**
 * Drop everything. Called on sign-out: which profiles a person looked at is a
 * browsing trail, and it should not outlive the session on a shared device.
 */
export async function clearEventCache(): Promise<void> {
  // The writer first: it batches, so clearing without stopping it lets the
  // in-flight batch write the trail straight back after sign-out wiped it.
  stopWriting?.();
  clears++;
  onClear.forEach((drop) => drop());
  refreshedAt.clear();
  hydration = null;
  hydratingFor = null;
  runners.clear();
  forgetRememberedRunners();
  learnedAt.clear();
  confirmedAt.clear();
  forgetUsed();
  rowCounts.clear();
  const s = device();
  if (!s) return;
  try {
    await s.clear();
  } catch {
    /* nothing to do */
  }
}

/**
 * An account removed from this device: its own rows go (its mute list, schedule
 * and keys list are kept for the signed-in account only, and are private).
 * Everyone else's stay.
 */
export async function forgetEventCacheFor(pubkey: string): Promise<void> {
  const s = device();
  if (!s) return;
  try {
    // At the one address kept of each kind: the Observer site and the schedule sit at `observer`.
    await s.remove(CACHED_KINDS.map((kind) => `${kind}:${pubkey}:${KEPT_D[kind] ?? ""}`));
  } catch {
    /* nothing to do */
  }
}

/** Profiles and routing shared a database from here on; the old one is dead. */
export function dropLegacyProfileDb(): void {
  try {
    if (typeof indexedDB !== "undefined") indexedDB.deleteDatabase(LEGACY_PROFILE_DB);
  } catch {
    /* it will simply sit there */
  }
}

/** Test seam — whether the batching writer is running. */
export function __isWriting(): boolean {
  return stopWriting !== null;
}

/** Test seam: the device's store, or null for a device without one. */
export function __useCacheStore(fake: CacheStore | null | undefined): void {
  store = fake;
  rowCounts.clear();
}

/** Test seam. */
export function __resetEventCache(): void {
  refreshedAt.clear();
  hydration = null;
  hydratingFor = null;
  runners.clear();
  learnedAt.clear();
  confirmedAt.clear();
  forgetUsed();
  rowCounts.clear();
  flushesSinceCount = 0;
  onClear.forEach((drop) => drop());
  stopWriting?.();
  stopWriting = null;
}
