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
import type { ArticleDraft } from "@/lib/articles/article";
import { articleTemplate } from "@/lib/articles/template";
import { cantAnswer, postTemplate, unpicked, type PostWords } from "@/lib/postTemplate";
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

/** Signs and publishes an article (NIP-23). Throws where it isn't ready or isn't signed, or no relay takes it. */
export async function publishArticle(draft: ArticleDraft): Promise<NostrEvent> {
  const template = articleTemplate(draft, { now: Math.floor(Date.now() / 1000), hint: relayHintFor });
  const signed = (await signAs(requireActiveAccount(), template)) as NostrEvent;
  const sent = await publishToRelays(signed as never);
  if (!sent.success) throw new Error(sent.error || "No relay took the article.");
  return signed;
}

/** Signs and publishes a repost (NIP-18). Throws where it can't be, isn't signed, or no relay takes it. */
export async function publishRepost(on: NostrEvent): Promise<NostrEvent> {
  const why = cantAnswer(on);
  if (why) throw new Error(why);
  const account = requireActiveAccount();
  // NIP-18 wants a relay it can be found at: where its author keeps their posts, else where it was seen.
  const at = relayHintFor(on.pubkey) ?? [...(getSeenRelays(on) ?? [])][0];
  const signed = (await signAs(account, repostTemplate(on, at))) as NostrEvent;
  const sent = await publishToRelays(signed as never);
  if (!sent.success) throw new Error(sent.error || "No relay took the repost.");
  return signed;
}

/**
 * Asks relays to delete a post of the reader's own (NIP-09), and everyone it told. A request: a
 * relay may not follow it, and copies may be kept elsewhere. Throws where it isn't signed, or no
 * relay takes it.
 */
export async function deletePost(post: NostrEvent): Promise<void> {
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
  const sent = await publishToRelays(signed as never);
  if (!sent.success) throw new Error(sent.error || "No relay took the request.");
}
