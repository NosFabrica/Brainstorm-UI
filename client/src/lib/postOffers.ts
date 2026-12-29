/**
 * Other words for a post, or a thread, being written on the Create page, as Brainstorm suggests them
 * (lib/assistant/posts/onPage): kept beside its writer's own, which stay as they are until they use
 * one. Pure.
 */
import type { PostPerson } from "@/lib/postTemplate";

export interface PostOffer {
  /** Which post of it they are for, from 0; without it, for all of it. */
  post?: number;
  /** Each a way to say it, to pick from: the posts it would be. One post's are of one. */
  ways: string[][];
  /** Whom they name. */
  people: PostPerson[];
}

/** One offer a place: what comes for the same one, or for all of it, takes its place. */
export const offered = (before: PostOffer[], now: PostOffer): PostOffer[] => [
  ...before.filter((o) => now.post !== undefined && o.post !== undefined && o.post !== now.post),
  now,
];

/** The posts with one of its ways in place, and what is still offered. */
export function used(
  texts: string[],
  offers: PostOffer[],
  { post, ways }: PostOffer,
  way: number,
): { texts: string[]; offers: PostOffer[] } {
  if (post === undefined) return { texts: ways[way], offers: [] };
  return {
    texts: texts.flatMap((text, i) => (i === post ? ways[way] : [text])),
    offers: offers.filter((o) => o.post !== post),
  };
}

/** Those that can still be used once the first `fixed` posts are published: none for them, and none for all of it. */
export const stillFor = (offers: PostOffer[], fixed: number): PostOffer[] =>
  fixed ? offers.filter((o) => o.post !== undefined && o.post >= fixed) : offers;

/** A used one offered again, its words undone: what has come for the same place since stays instead. */
export const putBack = (offers: PostOffer[], back: PostOffer): PostOffer[] =>
  offers.some((o) => o.post === back.post || o.post === undefined || back.post === undefined)
    ? offers
    : [...offers, back];

/** What is still offered once a post is taken out of the thread. */
export const takenOut = (offers: PostOffer[], gone: number): PostOffer[] =>
  offers.flatMap(({ post, ...offer }) =>
    post === undefined || post === gone ? [] : [{ ...offer, post: post > gone ? post - 1 : post }],
  );
