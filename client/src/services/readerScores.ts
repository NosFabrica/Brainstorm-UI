/**
 * What the reader's own web of trust says of people, for what is sorted by it (their notifications).
 * Until they have scores of their own, Brainstorm's house scores stand in, from the memo every ring
 * reads (services/trustSignals).
 */
import { activeHasSession } from "@/accounts/session";
import { onAccountChange } from "@/lib/accountScoped";
import { hasOwnScores } from "@/lib/ownScores";
import { apiClient, type TrustSignals } from "@/services/api";
import { createTrustMemo, houseTrust, type TrustMemo } from "@/services/trustSignals";

const readerTrust = createTrustMemo((pubkeys) => apiClient.getMyTrustSignals(pubkeys));

/** Whose answers to read. With no Session the server answers for the house, which must not be kept as theirs. */
export const readerTrustFor = (own: boolean, session: boolean): TrustMemo =>
  own && session ? readerTrust : houseTrust;
export const readerTrustNow = (me: string): TrustMemo => readerTrustFor(hasOwnScores(me), activeHasSession());

/** A Verification Score 0–1; null for someone unrated, or flagged, whose score counts for nothing. */
export const verifiedScore = ({ influence, flagged }: TrustSignals): number | null => (flagged ? null : influence);

let version = 0;
const listeners = new Set<() => void>();
const changed = () => {
  version++;
  listeners.forEach((l) => l());
};
/** Goes up when everyone is to be asked about again. */
export const readerScoresVersion = () => version;
export function onReaderScores(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** A calculation of theirs finished. */
export function refreshReaderScores(): void {
  readerTrust.refresh();
  changed();
}

onAccountChange(() => {
  readerTrust.forget();
  changed();
});

/** Test seam. */
export function __resetReaderScores(): void {
  readerTrust.reset();
  houseTrust.reset();
}
