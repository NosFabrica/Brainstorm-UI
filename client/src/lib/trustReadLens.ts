/**
 * The lens a scorer's relay needs before it answers a read of its kind 30382s.
 *
 * A relay like our search relay refuses a read naming no observer, and takes
 * `include:spam` in its place. One that says so in its NIP-11 document (NIP-50,
 * with the `include:spam` extension) is asked with it. Any other relay is asked
 * the plain filter: strfry rejects a `search` field, and a relay that searches
 * without the extension would look for the words. Answers are kept per relay for
 * the session, a failed lookup included, which reads as no lens.
 *
 * Once a relay is known to take it, every read the pool sends there carries it
 * (lib/relayPool), as our search relay's do: the reads above are the ones that wait
 * for the answer, the rest get it from then on.
 */
import { relayInfoUrl } from "./relayLimits";
import { SEARCH_RELAY_READ_TOKEN } from "./relays";

const TIMEOUT_MS = 3000;
const cache = new Map<string, Promise<boolean>>();
const taking = new Set<string>();

const keyOf = (relay: string) => relay.trim().replace(/\/+$/, "");

/** Whether a parsed NIP-11 document says the relay takes the lens. */
export function takesReadLens(doc: unknown): boolean {
  const d = doc as { supported_nips?: unknown; nip50?: unknown } | null;
  if (!d || !Array.isArray(d.supported_nips) || !d.supported_nips.includes(50)) return false;
  return Array.isArray(d.nip50) && d.nip50.some((line) => line === `ext ${SEARCH_RELAY_READ_TOKEN}`);
}

async function lookUp(relay: string, timeoutMs: number): Promise<boolean> {
  const url = relayInfoUrl(relay);
  if (!url) return false;
  try {
    const response = await fetch(url, {
      headers: { Accept: "application/nostr+json" },
      signal: AbortSignal.timeout(timeoutMs),
    });
    return response.ok && takesReadLens(await response.json());
  } catch {
    return false;
  }
}

/** Whether reads of this relay carry the lens; never throws. */
export function needsReadLens(relay: string, timeoutMs = TIMEOUT_MS): Promise<boolean> {
  const key = keyOf(relay);
  let pending = cache.get(key);
  if (!pending) {
    pending = lookUp(relay, timeoutMs).then((takes) => {
      if (takes) taking.add(key);
      return takes;
    });
    cache.set(key, pending);
  }
  return pending;
}

/** Whether this relay is already known to take the lens: no lookup, for the pool. */
export function takesReadLensNow(relay: string): boolean {
  return taking.has(keyOf(relay));
}

/** `filter` as this relay must be asked it. One that already searches is left as it is. */
export async function withReadLens<F extends object>(filter: F, relay: string): Promise<F> {
  if ((filter as { search?: string }).search) return filter;
  return (await needsReadLens(relay)) ? { ...filter, search: SEARCH_RELAY_READ_TOKEN } : filter;
}

/** For tests. */
export function clearReadLensCache(): void {
  cache.clear();
  taking.clear();
}
