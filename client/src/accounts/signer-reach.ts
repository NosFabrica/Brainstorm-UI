/**
 * Whether a remote signer can still be reached where its pairing listens.
 *
 * A relay that takes the read token (our search relay's kind, lib/readToken) answers
 * a signer's plain subscription with nothing, so a pairing held only on such relays
 * can no longer sign. That happens to a pairing made on a scores relay that later
 * became one. A pairing with any other relay in it is left alone.
 */
import { lookUpReadToken } from "@/lib/readToken";

export async function signerIsUnreachable(relays: readonly string[]): Promise<boolean> {
  if (!relays.length) return false;
  const takes = await Promise.all(relays.map((relay) => lookUpReadToken(relay)));
  return takes.every(Boolean);
}
