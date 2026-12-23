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
export const howTheyWrite = (posts: NostrEvent[]): string[] =>
  firstOf(posts, isReply, (e) => cut(plain(e.content), MINE_CHARS), MINE_MOST);

const isReply = (e: NostrEvent) => {
  const { parentId, parentAddr } = replyRefs(e);
  return !!(parentId || parentAddr);
};

/** Somebody's posts, the newest first, of one sort before the rest: each once, as `told`, and none where they are too few. */
function firstOf(
  posts: NostrEvent[],
  sooner: (e: NostrEvent) => boolean,
  told: (e: NostrEvent) => string,
  most: number,
): string[] {
  const theirs = posts
    .filter((e) => (e.kind === 1 || e.kind === 1111) && !isBlankEvent(e))
    .sort((a, b) => b.created_at - a.created_at);
  const said = [...theirs.filter(sooner), ...theirs.filter((e) => !sooner(e))]
    .map(told)
    .filter((text) => /\p{L}/u.test(text));
  const once = [...new Set(said)].slice(0, most);
  return once.length < MINE_LEAST ? [] : once;
}

/** Of the person's own for something new: how many, and how much of each. */
const OWN_MOST = 15;
const OWN_CHARS = 500;

/**
 * How somebody writes, for a post, a thread, an article or an event of theirs: what they began
 * themselves first, and replies where that isn't many. Laid out as they wrote it, without its links:
 * where a line breaks is as much theirs as the words.
 */
export function ownPosts(posts: NostrEvent[]): string[] {
  const laidOut = (text: string) =>
    text
      .replace(/(https?:\/\/|nostr:)\S+/gi, "")
      .replace(/[^\S\n]+/g, " ")
      .replace(/ ?\n ?/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  return firstOf(
    posts,
    (e) => !isReply(e),
    (e) => cut(laidOut(e.content), OWN_CHARS),
    OWN_MOST,
  );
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
    [THEIR_WAY]: mine.length ? mine : "Unknown. Keep it short and plain.",
  };
}
