/**
 * What reaches the reader about their own posts: replies, comments, quotes, mentions and reposts.
 * Pure: what an event is to them, whose count, and how a page lists them. An event that names them
 * says so with a `p` tag; what it says about their post is worked out from the rest of its tags.
 */
import type { NostrEvent } from "nostr-tools";
import {
  addrCoord,
  analyzeNote,
  COMMENT_KIND,
  mentionPubkeysFromContent,
  parseATag,
  replyRefs,
  VOICE_REPLY_KIND,
  type AddressRef,
} from "@/lib/noteRefs";
import { DEFAULT_VERIFIED_LINE } from "@/services/trustThreshold";

/** Everything that can be one: posts, comments, spoken replies, and both kinds of repost. */
export const NOTICE_KINDS = [1, 6, 16, COMMENT_KIND, VOICE_REPLY_KIND];

/** `thread`: said further down a conversation they are in, to someone else. */
export type NoticeWhat = "reply" | "comment" | "quote" | "mention" | "repost" | "thread";

export interface Notice {
  event: NostrEvent;
  what: NoticeWhat;
  /** The post of theirs it is about, where it says which. */
  about?: { id: string } | { address: AddressRef };
}

/** What this device has of the posts events name. */
export interface Held {
  event(id: string): NostrEvent | undefined;
  address(ref: AddressRef): NostrEvent | undefined;
}

const HEX64 = /^[0-9a-f]{64}$/i;
/** Whose post a tag says it names: NIP-10, NIP-18 and NIP-22 each let its author stand later in the tag. */
const authorInTag = (event: NostrEvent, id: string) =>
  event.tags
    .find((t) => t[1] === id && ["e", "q"].includes(t[0]))
    ?.slice(2)
    .find((v) => HEX64.test(v));

export function noticeOf(event: NostrEvent, me: string, held: Held): Notice | null {
  if (event.pubkey === me || !NOTICE_KINDS.includes(event.kind)) return null;
  const named = event.tags.filter((t) => t[0] === "p").map((t) => t[1]);
  if (!named.includes(me)) return null;
  const isMine = (id: string) => (held.event(id)?.pubkey ?? authorInTag(event, id)) === me;
  const said = analyzeNote(event);

  if (event.kind === 6 || event.kind === 16) {
    const id = said.repostId;
    // Not in hand, it is its author's that is named first (NIP-18); others named are in its words.
    const author = said.repostEvent?.pubkey ?? (id ? held.event(id)?.pubkey : undefined) ?? named[0];
    return id && author === me ? { event, what: "repost", about: { id } } : null;
  }

  const { parentId, parentAddr, parentKind } = replyRefs(event);
  const toWords = event.kind === 1 || ["1", String(COMMENT_KIND), String(VOICE_REPLY_KIND)].includes(parentKind ?? "");
  const answer = toWords ? "reply" : "comment";
  if (parentAddr?.pubkey === me) return { event, what: answer, about: { address: parentAddr } };
  if (parentId && isMine(parentId)) return { event, what: answer, about: { id: parentId } };

  const quoted = said.quoteIds.find(isMine);
  if (quoted) return { event, what: "quote", about: { id: quoted } };
  const article = said.addrs.find((a) => a.pubkey === me);
  if (article) return { event, what: "quote", about: { address: article } };

  if (!said.isReply || mentionPubkeysFromContent(event.content).includes(me)) return { event, what: "mention" };
  return { event, what: "thread" };
}

/** The ids of the posts these name, which say whose they answer. Sorted by nothing but first met. */
export function referredTo(events: readonly NostrEvent[]): string[] {
  const ids = new Set<string>();
  for (const event of events) {
    const said = analyzeNote(event);
    for (const id of [replyRefs(event).parentId, said.repostId, ...said.quoteIds])
      if (id && HEX64.test(id)) ids.add(id);
  }
  return [...ids];
}

/** The addresses of the reader's own they name: articles, events, lists. */
export function addressesOf(events: readonly NostrEvent[], me: string): AddressRef[] {
  const found = new Map<string, AddressRef>();
  for (const event of events)
    for (const t of event.tags) {
      const ref = t[0] === "a" && t[1] ? parseATag(t[1], t[2]) : null;
      if (ref?.pubkey === me) found.set(addrCoord(ref), ref);
    }
  return [...found.values()];
}

export interface Trust {
  follows: ReadonlySet<string>;
  /** Verification Score 0–1 from the reader's own web of trust, null when unrated, undefined while loading. */
  scoreOf(pubkey: string): number | null | undefined;
  mutedOf(pubkey: string): boolean;
}

/**
 * Whether what someone says is for the reader to see first and be told about (whom they follow, and
 * whom their web of trust puts at the app's verified line or over), waits with the others, waits for their score, or is never shown.
 */
export function reaches(pubkey: string, trust: Trust): "you" | "others" | "waiting" | "never" {
  if (trust.mutedOf(pubkey)) return "never";
  if (trust.follows.has(pubkey)) return "you";
  const score = trust.scoreOf(pubkey);
  if (score === undefined) return "waiting";
  return score !== null && score >= DEFAULT_VERIFIED_LINE ? "you" : "others";
}

/** What those events are, for `noticeOf` to look up. */
export function heldOf(events: readonly NostrEvent[]): Held {
  const byId = new Map(events.map((e) => [e.id, e]));
  const byAddress = new Map(
    events
      .filter((e) => e.kind >= 30_000 && e.kind < 40_000)
      .map((e) => [
        addrCoord({ kind: e.kind, pubkey: e.pubkey, identifier: e.tags.find((t) => t[0] === "d")?.[1] ?? "" }),
        e,
      ]),
  );
  return { event: (id) => byId.get(id), address: (ref) => byAddress.get(addrCoord(ref)) };
}

/** The post of theirs a notice is about, where it is in hand. */
export const aboutIn = (held: Held, { about }: Pick<Notice, "about">): NostrEvent | undefined =>
  !about ? undefined : "id" in about ? held.event(about.id) : held.address(about.address);

/** A clock ahead of ours by more than this would keep a post at the top, and new, for good. */
const AHEAD_S = 10 * 60;

/** Everything that names the reader, sorted: theirs to be told of, the others', and whether some wait for a score. */
export function sorted(
  events: readonly NostrEvent[],
  me: string,
  held: Held,
  trust: Trust,
): { you: NoticeRow[]; others: NoticeRow[]; waiting: boolean } {
  const latest = Date.now() / 1000 + AHEAD_S;
  const you: Notice[] = [];
  const others: Notice[] = [];
  let waiting = false;
  for (const event of events) {
    if (event.created_at > latest) continue;
    const where = reaches(event.pubkey, trust);
    if (where === "never") continue;
    const notice = noticeOf(event, me, held);
    if (!notice) continue;
    if (where === "waiting") waiting = true;
    else (where === "you" ? you : others).push(notice);
  }
  return { you: grouped(you), others: grouped(others), waiting };
}

/** One line of the list. */
export interface NoticeRow extends Notice {
  key: string;
  /** When the newest of it was said. */
  at: number;
  /** Who, newest first: more than one only for a repost. */
  people: string[];
}

/** Newest first, with the reposts of one post in one row. */
export function grouped(notices: readonly Notice[]): NoticeRow[] {
  const rows = new Map<string, NoticeRow>();
  for (const notice of [...notices].sort((a, b) => b.event.created_at - a.event.created_at)) {
    const { event, what, about } = notice;
    const key = what === "repost" && about && "id" in about ? `repost:${about.id}` : event.id;
    const row = rows.get(key);
    if (!row) rows.set(key, { ...notice, key, at: event.created_at, people: [event.pubkey] });
    else if (!row.people.includes(event.pubkey)) row.people.push(event.pubkey);
  }
  return [...rows.values()];
}

/** Whether anything in it came after the last look. */
export const isNew = (row: NoticeRow, seenAt: number): boolean => row.at > seenAt;
