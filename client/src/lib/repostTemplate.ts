/**
 * The event a repost is (NIP-18): a kind 6 of a post, a kind 16 of anything else, with what it
 * reposts in it, so whoever reads it needn't look for that. Pure: whoever calls says at which relay
 * the thing can be found.
 */
import type { NostrEvent } from "nostr-tools";
import { addressOf } from "@/lib/postTemplate";

export function repostTemplate(event: NostrEvent, relay = ""): { kind: number; content: string; tags: string[][] } {
  // As its author signed it, without what this app put on it to show it.
  const { id, pubkey, created_at, kind, tags, content, sig } = event;
  const address = addressOf(event);
  // Its author asks that it isn't passed on by others (NIP-70): pointed to, and not copied.
  const kept = tags.some((t) => t[0] === "-");
  return {
    kind: kind === 1 ? 6 : 16,
    content: kept ? "" : JSON.stringify({ id, pubkey, created_at, kind, tags, content, sig }),
    tags: [
      ["e", id, relay],
      ...(address ? [["a", address, relay]] : []),
      ...(kind === 1 ? [] : [["k", String(kind)]]),
      ["p", pubkey],
    ],
  };
}
