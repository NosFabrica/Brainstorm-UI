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
import { madeTemplate, type MadeWords } from "@/lib/making";
import { addressOf, cantAnswer, postTemplate, textsOf, unpicked, type PostWords } from "@/lib/postTemplate";
import { repostTemplate } from "@/lib/repostTemplate";
import { outboxRelaysFromDb, relayHintFor, tagWithHint } from "@/lib/relayRouting";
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

/** How far a thread has got: the posts that are out, and one signed that no relay is known to have taken. */
export interface ThreadSent {
  out: NostrEvent[];
  signed?: NostrEvent;
}

/** Each post waits on the one before it, so on the first relays to take it and not on the slowest. */
const EACH_GOES_TO = { need: 2, timeoutMs: 10_000 };

/**
 * Signs and publishes a thread, one post after another, each answering the one before (NIP-10).
 * Throws at the first that isn't signed or that no relay takes, and goes on from `sent`: what is out
 * stays out, and one already signed is sent again as it is, so a relay that did take it has one post
 * and not two. `onStep` is told of every step, to be kept before the next.
 */
export async function publishThread(
  post: PostWords,
  sent: ThreadSent = { out: [] },
  onStep: (now: ThreadSent) => void,
): Promise<NostrEvent[]> {
  const texts = textsOf(post);
  if (texts.some((text) => !text.trim())) throw new Error("There's nothing in one of these posts to publish.");
  const who = unpicked(post)[0];
  if (who) throw new Error(`Pick which ${who.name} you mean first.`);
  const account = requireActiveAccount();
  if ([...sent.out, ...(sent.signed ? [sent.signed] : [])].some((e) => e.pubkey !== account.pubkey))
    throw new Error("Another account began this thread. Switch to it to go on.");
  const out = [...sent.out];
  let { signed } = sent;
  while (out.length < texts.length) {
    const before = out.at(-1);
    if (!signed) {
      const words = before
        ? { text: texts[out.length], people: post.people, answers: { event: before, author: "" } }
        : { ...post, then: undefined };
      signed = (await signAs(account, {
        ...postTemplate(words, { me: account.pubkey, hint: relayHintFor, goesOn: !!before }),
        // Always later than the one before: readers order them by the second.
        created_at: Math.max(Math.floor(Date.now() / 1000), (before?.created_at ?? 0) + 1),
      })) as NostrEvent;
      onStep({ out: [...out], signed });
    }
    const went = await publishToRelays(signed as never, [], EACH_GOES_TO);
    if (!went.success) throw new Error(went.error || "No relay took the post.");
    out.push(signed);
    signed = undefined;
    onStep({ out: [...out] });
  }
  return out;
}

/** Signs and publishes an article (NIP-23). Throws where it isn't ready or isn't signed, or no relay takes it. */
export async function publishArticle(draft: ArticleDraft): Promise<NostrEvent> {
  const template = articleTemplate(draft, { now: Math.floor(Date.now() / 1000), hint: relayHintFor });
  const signed = (await signAs(requireActiveAccount(), template)) as NostrEvent;
  const sent = await publishToRelays(signed as never);
  if (!sent.success) throw new Error(sent.error || "No relay took the article.");
  return signed;
}

/**
 * Signs and publishes a calendar event or a poll (lib/making), its key the event's own name: sent
 * again, it is the same event. Throws where it isn't ready or isn't signed, or no relay takes it.
 */
export async function publishMade(post: MadeWords & { key: string }): Promise<NostrEvent> {
  const account = requireActiveAccount();
  // A poll's votes are asked for where its author posts: readers look there, and so does its card.
  const relays = outboxRelaysFromDb(account.pubkey);
  const template = madeTemplate(post, { id: post.key, now: Math.floor(Date.now() / 1000), relays });
  const signed = (await signAs(account, template)) as NostrEvent;
  const sent = await publishToRelays(signed as never);
  if (!sent.success) throw new Error(sent.error || `No relay took the ${post.makes.what}.`);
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
 * Asks relays to delete posts of the reader's own (NIP-09), and everyone they told. A request: a
 * relay may not follow it, and copies may be kept elsewhere. Throws where it isn't signed, or no
 * relay takes it.
 */
export async function deletePost(...posts: NostrEvent[]): Promise<void> {
  const account = requireActiveAccount();
  if (posts.some((post) => post.pubkey !== account.pubkey))
    throw new Error("Only the account that published it can delete it.");
  const signed = await signAs(account, {
    kind: 5,
    content: "",
    tags: [
      ...posts.map((post) => tagWithHint("e", post.id, relayHintFor(account.pubkey))),
      ...posts.flatMap((post) => (addressOf(post) ? [["a", addressOf(post)!]] : [])),
      ...[...new Set(posts.map((post) => String(post.kind)))].map((kind) => ["k", kind]),
      ...new Map(posts.flatMap((post) => post.tags.filter((t) => t[0] === "p").map((t) => [t[1], t]))).values(),
    ],
  });
  const sent = await publishToRelays(signed as never);
  if (!sent.success) throw new Error(sent.error || "No relay took the request.");
}
