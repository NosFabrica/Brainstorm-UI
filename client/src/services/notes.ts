/**
 * A post the reader publishes, signed as the Active Account: one of its own, a reply, a comment or
 * a quote (lib/postTemplate). The only place this app writes one: the Brainstorm Assistant drafts
 * it, and the reader publishes it from its card (components/items/assistant).
 *
 * Sent wherever an ordinary note belongs (`publishToRelays`: the author's write
 * relays, the inboxes of anyone it tags, the profile relays as a floor), and
 * into the EventStore once a relay takes it.
 */
import type { NostrEvent } from "nostr-tools";
import { requireActiveAccount, signAs } from "@/accounts/signing";
import { getSeenRelays } from "applesauce-core/helpers/relays";
import { cantAnswer, postTemplate, unpicked, type PostWords } from "@/lib/postTemplate";
import { reactionTemplate } from "@/lib/reactionTemplate";
import { repostTemplate } from "@/lib/repostTemplate";
import { relayHintFor, tagWithHint } from "@/lib/relayRouting";
import { publishToRelays } from "@/services/nostr";

/** Signs and publishes a post. Throws when it isn't ready or isn't signed, or no relay takes it. */
export async function publishNote(post: PostWords): Promise<NostrEvent> {
  if (!post.text.trim()) throw new Error("There's nothing in this post to publish.");
  const who = unpicked(post)[0];
  if (who) throw new Error(`Pick which ${who.name} you mean first.`);
  const account = requireActiveAccount();
  const template = postTemplate(post, { me: account.pubkey, hint: relayHintFor });
  const signed = (await signAs(account, template)) as NostrEvent;
  const sent = await publishToRelays(signed as never);
  if (!sent.success) throw new Error(sent.error || "No relay took the post.");
  return signed;
}

/** How many relays are enough to call it published, for several in a row: the rest are still sent it, unwaited for. */
export type Enough = Parameters<typeof publishToRelays>[2];

/** Signs and publishes a repost (NIP-18). Throws where it can't be, isn't signed, or no relay takes it. */
export const publishRepost = (on: NostrEvent, enough?: Enough): Promise<NostrEvent> =>
  publishOn(on, (at) => repostTemplate(on, at), "No relay took the repost.", enough);

/** Signs and publishes a reaction (NIP-25). Throws as a repost does. */
export const publishReaction = (on: NostrEvent, content: string, enough?: Enough): Promise<NostrEvent> =>
  publishOn(on, (at) => reactionTemplate(on, content, at), "No relay took the reaction.", enough);

/** Publishes something that points at a post: `template` is handed a relay the post can be found at. */
async function publishOn(
  on: NostrEvent,
  template: (at: string | undefined) => { kind: number; content: string; tags: string[][] },
  refused: string,
  enough?: Enough,
): Promise<NostrEvent> {
  const why = cantAnswer(on);
  if (why) throw new Error(why);
  const account = requireActiveAccount();
  // Where its author keeps their posts, else where it was seen.
  const at = relayHintFor(on.pubkey) ?? [...(getSeenRelays(on) ?? [])][0];
  const signed = (await signAs(account, template(at))) as NostrEvent;
  const sent = await publishToRelays(signed as never, [], enough);
  if (!sent.success) throw new Error(sent.error || refused);
  return signed;
}

/**
 * Asks relays to delete a post of the reader's own (NIP-09), and everyone it told. A request: a
 * relay may not follow it, and copies may be kept elsewhere. Throws where it isn't signed, or no
 * relay takes it.
 */
export async function deletePost(post: NostrEvent, enough?: Enough): Promise<void> {
  const account = requireActiveAccount();
  if (post.pubkey !== account.pubkey) throw new Error("Only the account that published it can delete it.");
  const signed = await signAs(account, {
    kind: 5,
    content: "",
    tags: [
      tagWithHint("e", post.id, relayHintFor(account.pubkey)),
      ["k", String(post.kind)],
      ...post.tags.filter((t) => t[0] === "p"),
    ],
  });
  const sent = await publishToRelays(signed as never, [], enough);
  if (!sent.success) throw new Error(sent.error || "No relay took the request.");
}
