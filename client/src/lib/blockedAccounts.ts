/**
 * Accounts Brainstorm doesn't show (brainstorm_server `/blocked`). Nothing they
 * published reaches a screen: the relay pool drops it (lib/relayPool), the event
 * store refuses it (lib/eventStore), and their profile page says it isn't available.
 *
 * The list is private, so the app never holds it. The server gives the first few
 * characters of each blocked key. An account that matches none is shown at once;
 * one that does (about 1 in 1,000 with a few accounts blocked, nearly all innocent)
 * waits for the server's yes or no. So a blocked account's pictures are never asked
 * for, not even for the moment a check would take, and nobody else waits.
 *
 * When the server can't be asked:
 *   - the prefixes: the ones kept from the last visit stand; without any, everyone
 *     is shown. An outage must not empty the app.
 *   - one account: it stays hidden and is asked about again. Its prefix matched.
 *
 * The reader's own lists are never left out (`showableEvent`): a follow or a profile
 * edit is built on them, and one that went missing would be published over as empty.
 *
 * Off until `startBlockedAccounts` (main.tsx), so a test that isn't about this
 * neither waits nor asks.
 */
import { Subject } from "rxjs";
import { capMap } from "./boundedMap";
import { onAppResume } from "./appResume";
import { isReadersOwnPubkey } from "./localNetwork";
import { env } from "./runtimeEnv";

const STORAGE_KEY = "brainstorm_blocked_prefixes";
const BATCH_WINDOW_MS = 30;
/** The server's most per ask. */
const MAX_BATCH = 50;
const TIMEOUT_MS = 4000;
/** The longest a first visit, with no prefixes kept, holds what relays send. */
const FIRST_LOAD_MS = 1500;
/** The same for a later visit, whose kept prefixes miss only who was blocked since. */
const LATER_LOAD_MS = 500;
/** One slow answer is asked for again soon; after that, an outage is waited out. */
const FIRST_RETRY_MS = 3000;
const RETRY_MS = 30_000;
/** The prefixes are asked for again this often in a tab in front, and on coming back after this long. */
const REFRESH_AFTER_MS = 10 * 60_000;
const MAX_SETTLED = 10_000;
/** The most answers asked for again on a refresh; older ones are forgotten. */
const MAX_REASKED = 200;
const HEX = /^[0-9a-f]+$/;
const PUBKEY = /^[0-9a-f]{64}$/;

interface Prefixes {
  length: number;
  starts: ReadonlySet<string>;
}

let started = false;
/** Null until the server, or the last visit, has said. */
let prefixes: Prefixes | null = null;
let firstLoad: Promise<void> | null = null;
let generation = 0;
let retryTimer: ReturnType<typeof setTimeout> | undefined;
let refreshTimer: ReturnType<typeof setInterval> | undefined;
/** Prefix asks that failed in a row. */
let failures = 0;
let stopResume: (() => void) | undefined;

const settled = new Map<string, boolean>();
const asking = new Map<string, Promise<boolean>>();
/** An account the server couldn't be asked about: hidden, and not asked again until then. */
const failedUntil = new Map<string, number>();
let queued = new Map<string, (shown: boolean) => void>();
let flushTimer: ReturnType<typeof setTimeout> | undefined;

/** A key just found to be blocked: whoever holds something of theirs lets it go. */
export const blocked$ = new Subject<string>();
/** The prefixes arrived or changed: what is already held may match one now. */
export const blockedPrefixes$ = new Subject<void>();

const listeners = new Set<() => void>();
let version = 0;

/** For useSyncExternalStore, with `blockedVersion`. */
export function subscribeBlocked(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
export const blockedVersion = (): number => version;

function announce(): void {
  version++;
  for (const listener of [...listeners]) listener();
}

function readPrefixes(raw: unknown): Prefixes | null {
  const { prefix_length: length, prefixes: starts } = (raw ?? {}) as { prefix_length?: unknown; prefixes?: unknown };
  if (typeof length !== "number" || !Number.isInteger(length) || length < 1 || length > 64) return null;
  if (!Array.isArray(starts) || !starts.every((p) => typeof p === "string" && p.length === length && HEX.test(p)))
    return null;
  return { length, starts: new Set(starts as string[]) };
}

function keptPrefixes(): Prefixes | null {
  try {
    return readPrefixes(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null"));
  } catch {
    return null;
  }
}

async function ask(path: string, init: RequestInit = {}): Promise<Response> {
  return fetch(`${env.VITE_API_URL.replace(/\/+$/, "")}${path}`, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
}

async function loadPrefixes(): Promise<void> {
  const gen = generation;
  clearTimeout(retryTimer);
  try {
    const response = await ask("/blocked/prefixes");
    if (gen !== generation) return;
    // A server from before the list has none to give; anything else is worth another try.
    const answer =
      response.status === 404
        ? { prefix_length: 1, prefixes: [] }
        : response.ok
          ? ((await response.json()) as { data?: unknown }).data
          : null;
    const next = readPrefixes(answer);
    if (gen !== generation) return;
    if (!next) throw new Error(`blocked prefixes: ${response.status}`);
    prefixes = next;
    failures = 0;
    reask();
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ prefix_length: next.length, prefixes: [...next.starts] }));
    } catch {
      /* no storage: asked for again next visit */
    }
    blockedPrefixes$.next();
    announce();
  } catch {
    if (gen !== generation) return;
    retryTimer = setTimeout(() => void loadPrefixes(), failures++ ? RETRY_MS : FIRST_RETRY_MS);
  }
}

/**
 * An answer is as old as the prefixes it was asked under. Each stands until the new
 * one arrives, so a page about an innocent account isn't taken down to ask again.
 */
function reask(): void {
  const keys = [...settled.keys()].filter(matches);
  const again = keys.slice(-MAX_REASKED);
  const keep = new Set(again);
  for (const pubkey of settled.keys()) if (!keep.has(pubkey)) settled.delete(pubkey);
  for (let i = 0; i < again.length; i += MAX_BATCH)
    void check(again.slice(i, i + MAX_BATCH).map((pubkey) => [pubkey, () => {}]));
}

/** Ask for the prefixes and start hiding. Once, before the first read. */
export function startBlockedAccounts(): void {
  if (started) return;
  started = true;
  prefixes = keptPrefixes();
  const loading = loadPrefixes();
  firstLoad = Promise.race([
    loading,
    new Promise<void>((done) => setTimeout(done, prefixes ? LATER_LOAD_MS : FIRST_LOAD_MS)),
  ]);
  void firstLoad.then(() => (firstLoad = null));
  stopResume = onAppResume((away) => {
    if (away >= REFRESH_AFTER_MS) void loadPrefixes();
  });
  refreshTimer = setInterval(() => {
    if (typeof document === "undefined" || document.visibilityState !== "hidden") void loadPrefixes();
  }, REFRESH_AFTER_MS);
}

function flush(): void {
  flushTimer = undefined;
  const batch = [...queued];
  queued = new Map();
  for (let i = 0; i < batch.length; i += MAX_BATCH) void check(batch.slice(i, i + MAX_BATCH));
}

async function check(batch: [string, (shown: boolean) => void][]): Promise<void> {
  const gen = generation;
  const said = new Map<string, boolean>();
  try {
    const response = await ask("/blocked", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pubkeys: batch.map(([pubkey]) => pubkey) }),
    });
    if (response.ok) {
      const json = (await response.json()) as { data?: { results?: { pubkey?: unknown; blocked?: unknown }[] } };
      for (const row of json.data?.results ?? [])
        if (typeof row?.pubkey === "string" && typeof row.blocked === "boolean") said.set(row.pubkey, row.blocked);
    }
  } catch {
    /* not reached: hidden, and asked about again */
  }
  if (gen !== generation) return;
  let failed = false;
  for (const [pubkey, resolve] of batch) {
    const blocked = said.get(pubkey) ?? settled.get(pubkey);
    asking.delete(pubkey);
    if (blocked === undefined) {
      failedUntil.set(pubkey, Date.now() + RETRY_MS);
      failed = true;
    } else {
      failedUntil.delete(pubkey);
      settled.set(pubkey, blocked);
      if (blocked) blocked$.next(pubkey);
    }
    resolve(blocked === false);
  }
  capMap(settled, MAX_SETTLED);
  capMap(failedUntil, MAX_SETTLED);
  // A page hidden for want of an answer asks again when it is told to look.
  if (failed) setTimeout(() => gen === generation && announce(), RETRY_MS);
  announce();
}

function matches(pubkey: string): boolean {
  return !!prefixes && prefixes.starts.has(pubkey.slice(0, prefixes.length));
}

function lookup(pubkey: string): Promise<boolean> {
  let asked = asking.get(pubkey);
  if (!asked) {
    asked = new Promise((resolve) => queued.set(pubkey, resolve));
    asking.set(pubkey, asked);
    flushTimer ??= setTimeout(flush, BATCH_WINDOW_MS);
  }
  return asked;
}

/**
 * Whether what this account published may be shown: at once for nearly everyone,
 * a promise while the server is being asked.
 */
export function showable(rawPubkey: string): boolean | Promise<boolean> {
  if (!started) return true;
  if (firstLoad) return firstLoad.then(() => answer(rawPubkey));
  return answer(rawPubkey);
}

function answer(rawPubkey: string): boolean | Promise<boolean> {
  const pubkey = String(rawPubkey).toLowerCase();
  if (!matches(pubkey)) return true;
  // A relay can send anything as a pubkey. The server refuses the whole ask over one that isn't.
  if (!PUBKEY.test(pubkey)) return false;
  const blocked = settled.get(pubkey);
  if (blocked !== undefined) return !blocked;
  if ((failedUntil.get(pubkey) ?? 0) > Date.now()) return false;
  return lookup(pubkey);
}

/**
 * The same for a caller that can't wait: false while the server is being asked,
 * true while the prefixes are still on their way (what is let in then is swept out
 * by `blockedPrefixes$`).
 */
export function showableNow(pubkey: string): boolean {
  if (!started || !prefixes) return true;
  return answer(pubkey) === true;
}

/** A list or a profile: what the reader's next edit is built on. */
const isList = (kind: number): boolean =>
  kind === 0 || kind === 3 || (kind >= 10_000 && kind < 20_000) || (kind >= 30_000 && kind < 40_000);

/** The reader's own lists, kept whatever the server says of their account, or can't say. */
export function isOwnList(event: { pubkey: string; kind: number }): boolean {
  return isList(event.kind) && isReadersOwnPubkey(event.pubkey);
}

/** `showable` for what a relay sent. */
export function showableEvent(event: { pubkey: string; kind: number }): boolean | Promise<boolean> {
  return isOwnList(event) || showable(event.pubkey);
}

/** For a page about the account: false when it isn't shown, undefined while the server is being asked. */
export function shownState(pubkey: string): boolean | undefined {
  if (!started || !prefixes) return true;
  const shown = answer(pubkey);
  return typeof shown === "boolean" ? shown : undefined;
}

/** Test seam. */
export function __resetBlockedAccounts(): void {
  generation++;
  started = false;
  prefixes = null;
  firstLoad = null;
  clearTimeout(flushTimer);
  clearTimeout(retryTimer);
  clearInterval(refreshTimer);
  failures = 0;
  flushTimer = undefined;
  stopResume?.();
  settled.clear();
  asking.clear();
  failedUntil.clear();
  queued = new Map();
}
