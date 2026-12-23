/**
 * Finds posts for the person to pick one from, to answer or quote (the chat's post picker): the
 * latest of whoever goes by the name typed, then those with its words. A link is the post it is to.
 */
import { npubEncode } from "nostr-tools/nip19";
import { answerWays } from "@/lib/answerWays";
import type { PostOn } from "@/lib/postTemplate";
import { publicOrigin } from "@/lib/publicOrigin";
import { findPeople, findPost } from "@/services/assistant/posts";
import { runAssistantSearch, searchPovNow } from "@/services/assistant/search";

const BY_ONE = 4;
const BY_WORDS = 8;

/** Whether what was typed or pasted is a link to something on Nostr, and nothing else. */
export function isPostLink(said: string): boolean {
  const link = said.trim();
  if (!link || /\s/.test(link)) return false;
  if (/(?:^|[/:])(?:note1|nevent1|naddr1)[02-9ac-hj-np-z]{20,}/i.test(link)) return true;
  // One of our own short links.
  return [publicOrigin(), window.location.origin].some((at) => link.startsWith(`${at}/s/`));
}

export const canAnswer = ({ event }: PostOn): boolean => answerWays(event).length > 0;

export async function postsFor(said: string, me: string): Promise<PostOn[]> {
  if (isPostLink(said)) {
    const post = await findPost(said, []);
    return post && canAnswer(post) ? [post] : [];
  }
  const pov = searchPovNow();
  const search = async (query: string, limit: number): Promise<PostOn[]> =>
    (await runAssistantSearch({ query, tab: "notes", limit }, { pov, userPubkey: me })).found.map(
      ({ event, author }) => ({ event, author }),
    );
  // A name not found, or not looked up, leaves the words.
  const byName = findPeople(said, me, pov)
    .then(([who]) => (who ? search(`from:${npubEncode(who.pubkey)} sort:recent`, BY_ONE) : []))
    .catch((): PostOn[] => []);
  const [theirs, worded] = await Promise.all([byName, search(said, BY_WORDS)]);
  const seen = new Set<string>();
  return [...theirs, ...worded].filter((p) => {
    if (seen.has(p.event.id) || !canAnswer(p)) return false;
    seen.add(p.event.id);
    return true;
  });
}
