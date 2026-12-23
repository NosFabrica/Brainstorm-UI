/**
 * An act: something done in public to people or posts, as the person (follow, unfollow, mute, unmute,
 * report; repost, react). The chat proposes one (./actions), and a screen it built can offer one
 * (../screens/view); either way it is a card listing everyone it is for (components/acts/ActCard), and
 * nothing is signed until the person presses it there (docs/adr/0017).
 */
import type { NostrEvent } from "nostr-tools";
import { REPORT_TYPES } from "@/lib/activity";
import type { PostOn } from "@/lib/postTemplate";
import { LIKE } from "@/lib/reactionTemplate";

export const PEOPLE_ACTS = ["follow", "unfollow", "mute", "unmute", "report"] as const;
export const POST_ACTS = ["repost", "react"] as const;
export type ActOnPeople = (typeof PEOPLE_ACTS)[number];
export type Does = ActOnPeople | (typeof POST_ACTS)[number];

export const isOnPeople = (does: Does): does is ActOnPeople => (PEOPLE_ACTS as readonly string[]).includes(does);
export const isDoes = (value: unknown): value is Does =>
  typeof value === "string" && ([...PEOPLE_ACTS, ...POST_ACTS] as string[]).includes(value);

/**
 * How many one act may be for. A list (follows, mutes) is signed once whatever it holds; the rest are
 * an event each, signed one by one, and a run of them reads as spam.
 */
export const ACT_MOST: Record<Does, number> = {
  follow: 100,
  unfollow: 100,
  mute: 100,
  unmute: 100,
  report: 10,
  repost: 5,
  react: 20,
};
/** Signed once each, rather than once for all of them. */
export const signsEach = (does: Does): boolean => ["report", "repost", "react"].includes(does);

export const REPORT_REASONS = REPORT_TYPES;
/** A reason as it is read: the ones with a word of their own, else NIP-56's. */
export const reasonWord = (reason: string): string =>
  reason === "nudity" ? "Explicit content" : `${reason.charAt(0).toUpperCase()}${reason.slice(1)}`;

export interface ActPerson {
  pubkey: string;
  /** What they went by when it was proposed; the card looks them up. */
  name: string;
}

export interface Act {
  id: string;
  does: Does;
  /** Whom it is for, where it is for people. */
  people: ActPerson[];
  /** What it is for, where it is for posts. */
  posts: PostOn[];
  /** A report's reason (NIP-56), and what is said with it. */
  reason?: string;
  note?: string;
  /** A reaction: `+`, or an emoji. */
  emoji?: string;
  /** The waiting act it takes the place of. */
  replaces?: string;
}

/** What an act is for, one key each: a pubkey, or a post's id. */
export const keysOf = (act: Pick<Act, "people" | "posts">): string[] => [
  ...act.people.map((p) => p.pubkey),
  ...act.posts.map((p) => p.event.id),
];
export const namesOf = (act: Pick<Act, "people" | "posts">, keys: readonly string[]): string[] => [
  ...act.people.filter((p) => keys.includes(p.pubkey)).map((p) => p.name),
  ...act.posts.filter((p) => keys.includes(p.event.id)).map((p) => `${p.author}'s post`),
];

/** `left`: some of it was done, and the rest wasn't. */
export type ActState = "waiting" | "done" | "left" | "failed" | "declined" | "undone";

/** An act as it is held: how it stands, and how the model last heard it stood. */
export interface HeldAct extends Act {
  state: ActState;
  /** Absent for one the model never heard of: a screen's. */
  heard?: ActState;
  /** The keys it was done for. */
  done: string[];
  /** Of those the person pressed it for, the ones it wasn't done for. */
  left: string[];
  /** What was published for it, one an event: what undoing asks relays to delete. */
  made: NostrEvent[];
  error?: string;
}

export const held = (act: Act, heard?: ActState): HeldAct => ({
  ...act,
  state: "waiting",
  ...(heard && { heard }),
  done: [],
  left: [],
  made: [],
});

/** What came of pressing one: whom it was done for, and whom it wasn't. */
export interface ActRan {
  done: string[];
  left: string[];
  made: NostrEvent[];
  error?: string;
  /** They closed their signer's prompt. */
  cancelled?: boolean;
  /** Whether they have a follow list at all couldn't be told: theirs to say, before one is made. */
  noList?: boolean;
}

/** An act as it stands once it was run. A prompt closed before anything was signed leaves it as it was. */
export function afterRun(act: HeldAct, ran: ActRan): HeldAct {
  if (ran.cancelled && !ran.done.length) return act;
  const done = [...new Set([...act.done, ...ran.done])];
  const state = !done.length ? "failed" : ran.left.length ? "left" : "done";
  return { ...act, state, done, left: ran.left, made: [...act.made, ...ran.made], error: ran.error };
}

/** An act as it stands once undoing it was asked for: what couldn't be undone still is. */
export function afterUndo(act: HeldAct, undone: ActRan): HeldAct {
  if (undone.cancelled && !undone.done.length) return act;
  const done = act.done.filter((k) => !undone.done.includes(k));
  return done.length
    ? { ...act, state: "left", done, left: undone.done, made: undone.made, error: undone.error }
    : { ...act, state: "undone", done: [], left: [], made: [], error: undefined };
}

const plural = (n: number, one: string, many = `${one}s`) => (n === 1 ? one : many);
export const people = (n: number) => `${n} ${plural(n, "person", "people")}`;
export const posts = (n: number) => `${n} ${plural(n, "post")}`;

const VERB: Record<Does, [does: string, did: string]> = {
  follow: ["Follow", "Followed"],
  unfollow: ["Unfollow", "Unfollowed"],
  mute: ["Mute", "Muted"],
  unmute: ["Unmute", "Unmuted"],
  report: ["Report", "Reported"],
  repost: ["Repost", "Reposted"],
  react: ["Like", "Liked"],
};
const isEmoji = ({ emoji }: Pick<Act, "emoji">) => !!emoji && emoji !== LIKE;

/** What it does, in a button's words: "Follow 12 people", "React 🔥 to 2 posts". */
export function doWords(act: Pick<Act, "does" | "emoji">, n: number): string {
  if (act.does === "react" && isEmoji(act)) return `React ${act.emoji} to ${posts(n)}`;
  return `${VERB[act.does][0]} ${isOnPeople(act.does) ? people(n) : posts(n)}`;
}
/** What was done: "Followed 12 people". */
export function didWords(act: Pick<Act, "does" | "emoji">, n: number): string {
  if (act.does === "react" && isEmoji(act)) return `Reacted ${act.emoji} to ${posts(n)}`;
  return `${VERB[act.does][1]} ${isOnPeople(act.does) ? people(n) : posts(n)}`;
}
export const verbOf = (does: Does): string => VERB[does][0];

const NAMED = 30;
const some = (names: string[]) =>
  names.length > NAMED ? [...names.slice(0, NAMED), `and ${names.length - NAMED} more`] : names;

/** An act as the model is told it stands now. */
export function actNews(act: HeldAct) {
  const all = keysOf(act);
  const not = (keys: string[]) => (keys.length ? { not_for: some(namesOf(act, keys)) } : {});
  const now = {
    waiting: "waiting for the person to press it on its card",
    declined: "declined by the person: nothing was done",
    undone: "undone by the person",
    failed: `not done: ${act.error ?? "it failed"}`,
    done: "done, as the person pressed",
    left: `done for some of them only: ${act.error ?? "the rest weren't signed"}`,
  }[act.state];
  const doneFor = act.state === "done" || act.state === "left";
  return {
    id: act.id,
    action: act.does,
    now,
    ...(doneFor && { for: some(namesOf(act, act.done)), ...not(all.filter((k) => !act.done.includes(k))) }),
  };
}
