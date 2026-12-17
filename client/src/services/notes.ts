/**
 * A post (kind 1) the reader publishes, signed as the Active Account. The only
 * place this app writes one: the Brainstorm Assistant drafts it, and the reader
 * publishes it from its card (components/items/assistant).
 *
 * Sent wherever an ordinary note belongs (`publishToRelays`: the author's write
 * relays, the inboxes of anyone it tags, the profile relays as a floor), and
 * into the EventStore once a relay takes it.
 */
import type { NostrEvent } from "nostr-tools";
import { requireActiveAccount, signAs } from "@/accounts/signing";
import { publishToRelays } from "@/services/nostr";

/** Its hashtags as `t` tags (NIP-24), lower case and each once, so a hashtag's page finds the post. */
export function noteTemplate(text: string): { kind: 1; content: string; tags: string[][] } {
  const content = text.trim();
  const hashtags = [...content.matchAll(/(?:^|\s)#([\p{L}\p{N}_]+)/gu)].map((m) => m[1].toLowerCase());
  return { kind: 1, content, tags: [...new Set(hashtags)].map((t) => ["t", t]) };
}

/** Signs and publishes a post. Throws when it isn't signed, or no relay takes it. */
export async function publishNote(text: string): Promise<NostrEvent> {
  const template = noteTemplate(text);
  if (!template.content) throw new Error("There's nothing in this post to publish.");
  const signed = (await signAs(requireActiveAccount(), template)) as NostrEvent;
  const sent = await publishToRelays(signed as never);
  if (!sent.success) throw new Error(sent.error || "No relay took the post.");
  return signed;
}
