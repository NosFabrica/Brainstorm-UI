/** Which of two versions of one event stands, by itself so that code with no relays can ask it. */
import type { NostrEvent } from "nostr-tools";

/** NIP-01: newer wins, and on a tie the lexicographically lower id wins. */
export function beats(candidate: NostrEvent, incumbent: NostrEvent | undefined): boolean {
  if (!incumbent) return true;
  if (candidate.created_at !== incumbent.created_at) return candidate.created_at > incumbent.created_at;
  return candidate.id < incumbent.id;
}
