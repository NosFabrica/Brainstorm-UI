/**
 * What an answer is written from besides the post it is for: the conversation it joins, what others
 * said to the same post, and how the person writes. Read by services/assistant/answering; told alike
 * to the help in the box (lib/assistant/help) and to the chat (`read_post`).
 */
import type { NostrEvent } from "nostr-tools";
import { isBlankEvent } from "@/lib/blankEvent";
import { replyRefs } from "@/lib/noteRefs";
import type { PostOn } from "@/lib/postTemplate";

export interface AnswerAround {
  /** Whose answer it is. */
  me: string;
  /** What the post answers, the first of the conversation first. */
  above: PostOn[];
  /** What others answered it with, the oldest first. */
  others: PostOn[];
  /** The person's own words elsewhere, the newest replies first: how they write. Empty where too few to tell. */
  mine: string[];
}

/** Of each post in the conversation, and of an article at its top. */
const SAID_MOST = 600;
/** Of the person's own: how many, how much of each, and the fewest that say how somebody writes. */
const MINE_MOST = 20;
const MINE_CHARS = 240;
const MINE_LEAST = 4;

const cut = (text: string, most: number) => (text.length > most ? `${text.slice(0, most)}…` : text);
/** A post's words, without the links and nostr: addresses in it. */
const plain = (text: string) =>
  text
    .replace(/(https?:\/\/|nostr:)\S+/gi, "")
    .replace(/\s+/g, " ")
    .trim();

/** How somebody writes, from posts of theirs: replies first, as what is being written is one. */
export function howTheyWrite(posts: NostrEvent[]): string[] {
  const theirs = posts
    .filter((e) => (e.kind === 1 || e.kind === 1111) && !isBlankEvent(e))
    .sort((a, b) => b.created_at - a.created_at);
  const isReply = (e: NostrEvent) => {
    const { parentId, parentAddr } = replyRefs(e);
    return !!(parentId || parentAddr);
  };
  const said = [...theirs.filter(isReply), ...theirs.filter((e) => !isReply(e))]
    .map((e) => cut(plain(e.content), MINE_CHARS))
    .filter((text) => /\p{L}/u.test(text));
  const once = [...new Set(said)].slice(0, MINE_MOST);
  return once.length < MINE_LEAST ? [] : once;
}

/** Who wrote it, as a model is told: the person themselves, or somebody by name. */
export const saidBy = ({ event, author }: PostOn, me: string) => (event.pubkey === me ? "the person" : author);

/** Where a post that is read says how the person writes. It is of their own posts, and nothing the post says. */
export const THEIR_WAY = "how_the_person_writes";

/** All of it, for a model. */
export function aroundTold({ me, above, others, mine }: AnswerAround) {
  const said = (on: PostOn) => ({ by: saidBy(on, me), says: cut(on.event.content.trim(), SAID_MOST) });
  return {
    ...(above.length && { conversation_so_far: above.map(said) }),
    ...(others.length && { others_answered: others.map(said) }),
    [THEIR_WAY]: mine.length ? mine : "Unknown: they have posted little. Keep it short and plain.",
  };
}
