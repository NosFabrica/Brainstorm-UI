/**
 * The read token a relay like our search relay needs before it answers a read.
 *
 * Such a relay refuses a read naming no observer, and takes `include:spam` in its
 * place. One that says so in its NIP-11 document (NIP-50, with the `include:spam`
 * extension) is asked with it. Any other relay is asked the plain filter: strfry
 * rejects a `search` field, and a relay that searches without the extension would
 * look for the words.
 *
 * A read of a scorer's kind 30382s waits for the relay's document (`withReadToken`).
 * So does the pool, for a relay it was told to expect one from (`expectReadToken`,
 * the deployment's scores relay); for any other relay it uses what is already known.
 * A document that couldn't be read is asked for again (lib/relayLimits).
 */
import { normalizeURL } from "applesauce-core/helpers/url";
import { relayDocument } from "./relayLimits";
import { SEARCH_RELAY_READ_TOKEN } from "./relays";

const answers = new Map<string, boolean>();
const asking = new Map<string, Promise<boolean>>();
const expected = new Set<string>();

/** The pool's own spelling of a relay, so both ask about the same one. */
function keyOf(relay: string): string {
  try {
    return normalizeURL(relay.trim());
  } catch {
    return relay.trim();
  }
}

/** Whether a parsed NIP-11 document says the relay takes the token. */
export function documentNamesReadToken(doc: unknown): boolean {
  const d = doc as { supported_nips?: unknown; nip50?: unknown } | null;
  if (!d || !Array.isArray(d.supported_nips) || !d.supported_nips.includes(50)) return false;
  return Array.isArray(d.nip50) && d.nip50.some((line) => line === `ext ${SEARCH_RELAY_READ_TOKEN}`);
}

/** Whether reads of this relay carry the token, from its document; never throws. */
export function lookUpReadToken(relay: string): Promise<boolean> {
  const key = keyOf(relay);
  const known = answers.get(key);
  if (known !== undefined) return Promise.resolve(known);
  let pending = asking.get(key);
  if (!pending) {
    pending = relayDocument(relay).then((doc) => {
      asking.delete(key);
      // Unread is not "no": it is asked again, and this read goes plain.
      if (doc === null) return false;
      const takes = documentNamesReadToken(doc);
      answers.set(key, takes);
      return takes;
    });
    asking.set(key, pending);
  }
  return pending;
}

/** A relay the pool waits on before its first read of it. Asks nothing yet. */
export function expectReadToken(relay: string): void {
  expected.add(keyOf(relay));
}

/** For the pool: the answer when it is known, a wait for an expected relay, else no. */
export function readTokenFor(relay: string): boolean | Promise<boolean> {
  const key = keyOf(relay);
  const known = answers.get(key);
  if (known !== undefined) return known;
  return expected.has(key) ? lookUpReadToken(relay) : false;
}

/** `filter` as this relay must be asked it. One that already searches is left as it is. */
export async function withReadToken<F extends object>(filter: F, relay: string): Promise<F> {
  if ((filter as { search?: string }).search) return filter;
  return (await lookUpReadToken(relay)) ? { ...filter, search: SEARCH_RELAY_READ_TOKEN } : filter;
}

/** The filter for a scorer's kind 30382s, as the relay holding them must be asked it. */
export function scoreCardFilter<F extends object>(
  taPubkey: string,
  relay: string,
  rest: F,
): Promise<{ kinds: number[]; authors: string[] } & F> {
  return withReadToken({ kinds: [30382], authors: [taPubkey], ...rest }, relay);
}

/** For tests. */
export function clearReadTokenCache(): void {
  answers.clear();
  asking.clear();
  expected.clear();
}
