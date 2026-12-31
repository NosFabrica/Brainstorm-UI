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
import { missing } from "@/lib/postFiles";
import { reactionTemplate } from "@/lib/reactionTemplate";
import { repostTemplate } from "@/lib/repostTemplate";
import { outboxRelaysFromDb, relayHintFor, tagWithHint } from "@/lib/relayRouting";
import { publishToRelays } from "@/services/nostr";

/** Signs and publishes a post. Throws when it isn't ready or isn't signed, or no relay takes it. */
export async function publishNote(post: PostWords): Promise<NostrEvent> {
  const as = post.as ?? "post";
  const needs = missing(as, post);
  if (needs)
    throw new Error(
      needs === "words"
        ? "There's nothing in this post to publish."
        : needs === "title"
          ? "Give it a title first."
          : `Add ${as === "photos" ? "a photo" : as === "video" ? "a video" : "audio"} first.`,
    );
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
  // Its first can be files alone.
  if (texts.some((text, i) => !text.trim() && (i > 0 || !post.files?.length)))
    throw new Error("There's nothing in one of these posts to publish.");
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
  return sendSigned((await signAs(account, template(at))) as NostrEvent, enough, refused);
}

/** Signed and sent, and no relay said in time whether it took it: it may be out, so it is this one that is sent again. */
export class Unconfirmed extends Error {
  constructor(readonly event: NostrEvent) {
    super("No relay confirmed it in time, so it may be out already. Trying again sends the same one.");
  }
}

/** Publishes what is signed already. Throws `Unconfirmed` where no relay answered for it, and plainly where they refused. */
export async function sendSigned(
  signed: NostrEvent,
  enough?: Enough,
  refused = "No relay took it.",
): Promise<NostrEvent> {
  const sent = await publishToRelays(signed as never, [], enough);
  if (sent.unanswered) throw new Unconfirmed(signed);
  if (!sent.success) throw new Error(sent.error || refused);
  return signed;
}

/**
 * Asks relays to delete posts of the reader's own (NIP-09), and everyone they told. A request: a
 * relay may not follow it, and copies may be kept elsewhere. Throws where it isn't signed, or no
 * relay takes it.
 */
export const deletePost = (...posts: NostrEvent[]): Promise<void> => deletePosts(posts);

/** As `deletePost`, in one request for all of them, waiting for no more relays than are enough. */
export async function deletePosts(posts: NostrEvent[], enough?: Enough): Promise<void> {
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
  const sent = await publishToRelays(signed as never, [], enough);
  if (!sent.success) throw new Error(sent.error || "No relay took the request.");
}
