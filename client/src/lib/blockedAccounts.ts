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
 * Off until `startBlockedAccounts` (main.tsx), so a test that isn't about this
 * neither waits nor asks.
 */
import { Subject } from "rxjs";
import { capMap } from "./boundedMap";
import { onAppResume } from "./appResume";
import { env } from "./runtimeEnv";

const STORAGE_KEY = "brainstorm_blocked_prefixes";
const BATCH_WINDOW_MS = 30;
/** The server's most per ask. */
const MAX_BATCH = 50;
const TIMEOUT_MS = 4000;
/** The longest a first visit, with no prefixes kept, holds what relays send. */
const FIRST_LOAD_MS = 1500;
const RETRY_MS = 30_000;
/** Back after this long, the prefixes are asked for again. */
const REFRESH_AFTER_MS = 10 * 60_000;
const MAX_SETTLED = 10_000;
const HEX = /^[0-9a-f]+$/;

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
    // A "not blocked" is as old as the prefixes it was asked under.
    for (const [pubkey, blocked] of settled) if (!blocked) settled.delete(pubkey);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ prefix_length: next.length, prefixes: [...next.starts] }));
    } catch {
      /* no storage: asked for again next visit */
    }
    blockedPrefixes$.next();
    announce();
  } catch {
    if (gen === generation) retryTimer = setTimeout(() => void loadPrefixes(), RETRY_MS);
  }
}

/** Ask for the prefixes and start hiding. Once, before the first read. */
export function startBlockedAccounts(): void {
  if (started) return;
  started = true;
  prefixes = keptPrefixes();
  const loading = loadPrefixes();
  firstLoad = Promise.race([loading, new Promise<void>((done) => setTimeout(done, FIRST_LOAD_MS))]);
  void firstLoad.then(() => (firstLoad = null));
  stopResume = onAppResume((away) => {
    if (away >= REFRESH_AFTER_MS) void loadPrefixes();
  });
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
  for (const [pubkey, resolve] of batch) {
    const blocked = said.get(pubkey);
    asking.delete(pubkey);
    if (blocked === undefined) failedUntil.set(pubkey, Date.now() + RETRY_MS);
    else {
      failedUntil.delete(pubkey);
      settled.set(pubkey, blocked);
      if (blocked) blocked$.next(pubkey);
    }
    resolve(blocked === false);
  }
  capMap(settled, MAX_SETTLED);
  capMap(failedUntil, MAX_SETTLED);
  announce();
}

function matches(pubkey: string): boolean {
  return !!prefixes && prefixes.starts.has(pubkey.slice(0, prefixes.length));
}

function lookup(pubkey: string): Promise<boolean> {
  let answer = asking.get(pubkey);
  if (!answer) {
    answer = new Promise((resolve) => queued.set(pubkey, resolve));
    asking.set(pubkey, answer);
    flushTimer ??= setTimeout(flush, BATCH_WINDOW_MS);
  }
  return answer;
}

/**
 * Whether what this account published may be shown: at once for nearly everyone,
 * a promise while the server is being asked.
 */
export function showable(rawPubkey: string): boolean | Promise<boolean> {
  if (!started) return true;
  if (!prefixes && firstLoad) return firstLoad.then(() => showable(rawPubkey));
  const pubkey = rawPubkey.toLowerCase();
  if (!matches(pubkey)) return true;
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
  return showable(pubkey) === true;
}

/** For a page about the account: false when it isn't shown, undefined while the server is being asked. */
export function shownState(pubkey: string): boolean | undefined {
  if (!started || !prefixes) return true;
  const answer = showable(pubkey);
  return typeof answer === "boolean" ? answer : undefined;
}

/** Test seam. */
export function __resetBlockedAccounts(): void {
  generation++;
  started = false;
  prefixes = null;
  firstLoad = null;
  clearTimeout(flushTimer);
  clearTimeout(retryTimer);
  flushTimer = undefined;
  stopResume?.();
  settled.clear();
  asking.clear();
  failedUntil.clear();
  queued = new Map();
}
