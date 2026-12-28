/**
 * Reads what an answer is written from (lib/assistant/posts/around): the posts above the one being
 * answered, a few of the others' answers, and the person's own recent words, which the chat's other
 * drafts are written from too (`readOwnPosts`, `readOwnArticles`). Reads only, and keeps nothing. The person is waiting
 * on it, so what hasn't come in a few seconds is gone on without.
 */
import type { NostrEvent } from "nostr-tools";
import { ARTICLE_KIND } from "@/lib/articles/template";
import { howTheyWrite, ownPosts, type AnswerAround } from "@/lib/assistant/posts/around";
import { ownArticles } from "@/lib/assistant/writing/ownArticles";
import { askAnswer } from "@/lib/askOnce";
import { coordinateOf } from "@/lib/dlistFields";
import { inTime } from "@/lib/inTime";
import { nameOf } from "@/lib/displayName";
import { eventStore } from "@/lib/eventStore";
import { replyRefs } from "@/lib/noteRefs";
import { ownVoiceOn } from "@/lib/ownVoice";
import type { PostOn } from "@/lib/postTemplate";
import { requestAll } from "@/lib/relayRequest";
import { outboxRelays } from "@/lib/relayRouting";
import { PROFILE_RELAYS } from "@/lib/relays";
import { loadAddressForPage, loadEventForPage } from "@/services/eventPageLoad";
import { fetchEventsByFilter, fetchProfileMap } from "@/services/nostr";
import { fetchMuteList, getMutedPubkeys } from "@/services/socialActions";
import { askReplies, REPLIES_WINDOW, repliesKey } from "@/services/threadReplies";

const WAIT_MS = 4_000;
/** Steps up a conversation, and others' answers, at most. */
const ABOVE_MOST = 6;
const OTHERS_MOST = 5;
const MINE_WINDOW = { minMs: 10 * 60_000 };

/** What a post answers: by its id, or, for a comment on an article, by its address. */
async function answeredBy(post: NostrEvent): Promise<NostrEvent | undefined> {
  const { parentId, parentAddr, hints } = replyRefs(post);
  if (parentId) {
    const held = eventStore.getEvent(parentId) as NostrEvent | undefined;
    return held ?? (await loadEventForPage({ id: parentId, relays: hints }))[0];
  }
  return parentAddr && (await loadAddressForPage(parentAddr))[0];
}

/** The posts above it, the first first; those found so far, where the rest are slow. */
function readAbove(post: NostrEvent): Promise<NostrEvent[]> {
  const found: NostrEvent[] = [];
  const climb = async () => {
    let at: NostrEvent | undefined = post;
    while (found.length < ABOVE_MOST && (at = await answeredBy(at)) && !found.includes(at) && at !== post)
      found.unshift(at);
    // Further up than that, only how it began.
    const { rootId } = replyRefs(post);
    if (found.length === ABOVE_MOST && rootId && !found.some((e) => e.id === rootId)) {
      const [root] = await loadEventForPage({ id: rootId });
      if (root) found.unshift(root);
    }
    return found;
  };
  return inTime(climb(), () => [...found], WAIT_MS);
}

async function readOthers(post: NostrEvent, me: string): Promise<NostrEvent[]> {
  const coord = post.kind >= 30_000 && post.kind < 40_000 ? (coordinateOf(post) ?? undefined) : undefined;
  const [replies, muted] = await Promise.all([
    askAnswer(repliesKey(post.id, coord), REPLIES_WINDOW, () => askReplies(post.id, coord, PROFILE_RELAYS)),
    fetchMuteList(me)
      .then(getMutedPubkeys)
      .catch(() => new Set<string>()),
  ]);
  const all = [...new Map(((replies ?? []) as NostrEvent[]).map((e) => [e.id, e])).values()];
  return all
    .filter((e) => e.id !== post.id && !muted.has(e.pubkey))
    .sort((a, b) => b.created_at - a.created_at)
    .slice(0, OTHERS_MOST)
    .reverse();
}

/** The person's own latest, for how they write: none is asked for where they'd rather it weren't (lib/ownVoice). */
async function readMine(me: string): Promise<NostrEvent[]> {
  if (!ownVoiceOn()) return [];
  const mine = await askAnswer(`own-words:${me}`, MINE_WINDOW, async () =>
    fetchEventsByFilter({ kinds: [1, 1111], authors: [me], limit: 80 }, await outboxRelays(me), WAIT_MS),
  );
  return (mine ?? []) as NostrEvent[];
}

/** How the person writes, for something new of theirs. */
export const readOwnPosts = async (me: string): Promise<string[]> => ownPosts(await readMine(me));

/** The same for an article, from theirs. Some are recipes, stubs or older versions, so more are asked for than are shown. */
export async function readOwnArticles(me: string): Promise<string[]> {
  if (!ownVoiceOn()) return [];
  const mine = await askAnswer(`own-articles:${me}`, MINE_WINDOW, async () =>
    // With those they blanked, which `fetchEventsByFilter` leaves out: a relay may still have one as it was.
    requestAll(await outboxRelays(me), { kinds: [ARTICLE_KIND], authors: [me], limit: 12 }, WAIT_MS),
  );
  return ownArticles((mine ?? []) as NostrEvent[]);
}

export async function readAround({ event }: PostOn, me: string): Promise<AnswerAround> {
  const [above, others, mine] = await Promise.all([
    readAbove(event),
    inTime(readOthers(event, me), () => [], WAIT_MS),
    inTime(readMine(me), () => [], WAIT_MS),
  ]);
  const authors = [...new Set([...above, ...others].map((e) => e.pubkey))];
  const profiles = authors.length ? await fetchProfileMap(authors, 2_000).catch(() => new Map()) : new Map();
  const named = (e: NostrEvent): PostOn => ({ event: e, author: nameOf(e.pubkey, profiles) });
  return { me, above: above.map(named), others: others.map(named), mine: howTheyWrite(mine) };
}
