/**
 * The event a drafted post becomes when the reader publishes it: a post of its own (kind 1), a
 * reply to a post (kind 1, NIP-10), a comment on anything else (kind 1111, NIP-22), or a quote
 * (kind 1, NIP-18). Which of them, and every tag, is decided here from what it answers or quotes:
 * the Assistant that drafts it says only the words and what they are for.
 *
 * Pure: whoever calls says who is writing, and where an author's posts are kept (`hint`).
 */
import type { NostrEvent } from "nostr-tools";
import { npubEncode } from "nostr-tools/nip19";
import { naddrForEvent } from "@/lib/articleLinks";
import { filesIn, imetaOf, isShort, type PostAs, type PostFile } from "@/lib/postFiles";
import { COMMENT_KIND, mentionPubkeysFromContent, replyRefs, VOICE_REPLY_KIND } from "@/lib/noteRefs";
import { tagWithHint } from "@/lib/relayRouting";
import { nostrUriForEvent } from "@/lib/shareId";

/** What a post answers or quotes, and who wrote it as the reader would name them. */
export interface PostOn {
  event: NostrEvent;
  author: string;
}

/** Someone a name could mean. */
export interface PersonChoice {
  pubkey: string;
  name: string;
  /** What tells them from another of the name: "You follow them". */
  why?: string;
}

/** Someone the words name as `@name`. */
export interface PostPerson {
  name: string;
  /** Who it is; null until the reader says which, or where nobody was found. */
  pubkey: string | null;
  /** What they go by, where it's known who it is: "Maria Lopes" for an `@Maria`. */
  called?: string;
  /** Who it could be, where that is for the reader to say. */
  choices: PersonChoice[];
}

/** A post's words, and what they are for. It answers one thing or quotes one, never both. */
export interface PostWords {
  text: string;
  answers?: PostOn;
  quotes?: PostOn;
  people?: PostPerson[];
  /** The posts after it, where it begins a thread: each its words, in order. */
  then?: string[];
  /** What goes out with it, or with a thread's first, and what kind of post that makes. Never on an answer or a quote. */
  files?: PostFile[];
  as?: PostAs;
  /** A photo set's or a video's. */
  title?: string;
  topics?: string[];
}

/** The longest a thread goes, its first post among them. */
export const THREAD_MOST = 10;

/** The words of a post, and of each after it in its thread. */
export const textsOf = ({ text, then = [] }: Pick<PostWords, "text" | "then">): string[] => [text, ...then];

/** A photo set (NIP-68), and a video, short or not (NIP-71). */
export const PICTURE_KIND = 20;
export const VIDEO_KIND = 21;
export const SHORT_VIDEO_KIND = 22;

export type PostKind = "post" | "reply" | "comment" | "quote";

/** What a post is, as the reader is told: a reply is to a post, a comment on anything else. */
export function postKindOf({ answers, quotes }: Pick<PostWords, "answers" | "quotes">): PostKind {
  if (answers) return answers.event.kind === 1 ? "reply" : "comment";
  return quotes ? "quote" : "post";
}

/** Kinds that are nothing to answer: who someone is, what they follow, a deletion, a repost, a reaction, a report, a zap. */
const NOTHING_TO_ANSWER = new Set([0, 3, 5, 6, 7, 16, 1984, 9734, 9735]);
/** Kept between the people in them. */
const PRIVATE_KINDS = new Set([4, 13, 14, 15, 1059]);
/** Said in a channel, and answered there. */
const CHANNEL_KINDS = new Set([9, 10, 11, 12, 40, 41, 42, 43, 44, 1311]);

/** Why something can't be answered or quoted from here, in words for the reader; null where it can. */
export function cantAnswer(event: NostrEvent): string | null {
  if (PRIVATE_KINDS.has(event.kind) || !event.sig) return "That's private, so it can't be answered in public.";
  if (CHANNEL_KINDS.has(event.kind) || event.tags.some((t) => t[0] === "h"))
    return "That's in a channel, and Brainstorm can't post in channels yet.";
  if (NOTHING_TO_ANSWER.has(event.kind) || (event.kind >= 10000 && event.kind < 30000))
    return "You can't reply to this or quote it.";
  return null;
}

/** Everyone in a conversation is told of a reply; a post that names hundreds isn't answered to all of them. */
const TOLD_MOST = 20;

/** An addressable event's address, `kind:pubkey:d`; null for the rest. */
export const addressOf = (event: NostrEvent): string | null =>
  event.kind >= 30000 && event.kind < 40000
    ? `${event.kind}:${event.pubkey}:${event.tags.find((t) => t[0] === "d")?.[1] ?? ""}`
    : null;

type Hint = (pubkey: string) => string | undefined;

/** An `e`-like tag as the NIPs lay it out: the relay's place kept, empty where none is known. */
const eventTag = (name: string, id: string, relay: string | undefined, ...rest: string[]) => [
  name,
  id,
  relay ?? "",
  ...rest,
];

/** A reply to a post (NIP-10): the conversation's root, the post it answers, and who is in it. */
function replyTags(to: NostrEvent, me: string, hint: Hint, tell: boolean): string[][] {
  const at = hint(to.pubkey);
  const { rootId } = replyRefs(to);
  const rootTag = to.tags.find((t) => t[0] === "e" && t[1] === rootId);
  const people = !tell ? [] : [to.pubkey, ...to.tags.filter((t) => t[0] === "p" && t[1]).map((t) => t[1])];
  const told = [...new Set(people)].filter((pk) => pk !== me).slice(0, TOLD_MOST);
  return [
    ...(rootId && rootId !== to.id
      ? [eventTag("e", rootId, rootTag?.[2], "root"), eventTag("e", to.id, at, "reply", to.pubkey)]
      : [eventTag("e", to.id, at, "root", to.pubkey)]),
    ...told.map((pk) => tagWithHint("p", pk, hint(pk))),
  ];
}

/** A comment's scopes (NIP-22): what the conversation is about, in capitals, then what this answers. */
function commentTags(to: NostrEvent, hint: Hint): string[][] {
  const at = hint(to.pubkey);
  const address = addressOf(to);
  const isComment = to.kind === COMMENT_KIND || to.kind === VOICE_REPLY_KIND;
  const rootOf = to.tags.filter((t) => ["E", "A", "I", "K", "P"].includes(t[0]) && t[1]);
  const root =
    isComment && rootOf.length
      ? rootOf
      : [
          address ? tagWithHint("A", address, at) : eventTag("E", to.id, at, to.pubkey),
          ["K", String(to.kind)],
          tagWithHint("P", to.pubkey, at),
        ];
  return [
    ...root,
    ...(address ? [tagWithHint("a", address, at)] : []),
    eventTag("e", to.id, at, to.pubkey),
    ["k", String(to.kind)],
    tagWithHint("p", to.pubkey, at),
  ];
}

/** The quoted thing's link, to stand under the words, and its tags (NIP-18). */
function quoteOf(of: NostrEvent, hint: Hint): { link: string; tags: string[][] } {
  const at = hint(of.pubkey);
  const address = addressOf(of);
  const relays = at ? [at] : [];
  return {
    link: address ? `nostr:${naddrForEvent(of, relays)}` : nostrUriForEvent(of.id, relays, of.pubkey),
    tags: [
      address ? tagWithHint("q", address, at) : eventTag("q", of.id, at, of.pubkey),
      tagWithHint("p", of.pubkey, at),
    ],
  };
}

/** `@name` wherever the words have it, and not where it only starts a longer name. */
export const nameInText = (name: string): RegExp =>
  new RegExp(`(?<![\\p{L}\\p{N}_])@${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}_])`, "giu");

/** The people a post names that the reader still has to say which: it isn't published until they have. */
export const unpicked = ({ people = [], ...words }: PostWords): PostPerson[] =>
  people.filter((p) => !p.pubkey && p.choices.length > 0 && textsOf(words).some((t) => nameInText(p.name).test(t)));

/**
 * The event a post becomes. `goesOn`: it is the next of its writer's own thread, so whoever the one
 * before it told isn't told again. Throws, in words for the reader, for what can't be answered or quoted.
 */
export function postTemplate(
  { text, answers, quotes, people = [], files: all = [], as = "post", title = "", topics = [] }: PostWords,
  { me, hint, goesOn = false }: { me: string; hint: Hint; goesOn?: boolean },
): { kind: number; content: string; tags: string[][] } {
  const on = answers ?? quotes;
  const why = on && cantAnswer(on.event);
  if (why) throw new Error(why);
  // The longest name first: "@Ana Costa" is not an "@Ana" with a surname after it.
  const named = people
    .filter((p): p is PostPerson & { pubkey: string } => !!p.pubkey)
    .sort((a, b) => b.name.length - a.name.length)
    .reduce((words, p) => words.replace(nameInText(p.name), `nostr:${npubEncode(p.pubkey)}`), text.trim());
  const quote = !answers && quotes ? quoteOf(quotes.event, hint) : null;
  const tags = answers
    ? answers.event.kind === 1
      ? replyTags(answers.event, me, hint, !goesOn)
      : commentTags(answers.event, hint)
    : (quote?.tags ?? []);
  const told = new Set(tags.filter((t) => t[0] === "p").map((t) => t[1]));
  const mentioned = [...new Set(mentionPubkeysFromContent(named))].filter((pk) => !told.has(pk));
  // Its hashtags as `t` tags (NIP-24), lower case and each once, so a hashtag's page finds the post.
  const hashtags = [...named.matchAll(/(?:^|\s)#([\p{L}\p{N}_]+)/gu)].map((m) => m[1].toLowerCase());
  const words = [
    ...tags,
    ...mentioned.map((pk) => tagWithHint("p", pk, hint(pk))),
    ...[...new Set([...hashtags, ...topics])].map((t) => ["t", t]),
  ];
  const files = filesIn(as, all);
  const media = files.map(imetaOf);
  if (as === "photos" || as === "video")
    return {
      kind: as === "photos" ? PICTURE_KIND : isShort(files[0]) ? SHORT_VIDEO_KIND : VIDEO_KIND,
      content: named,
      tags: [
        ["title", title.trim()],
        ...words,
        ...media,
        // For whoever asks a relay for photos by these.
        ...(as === "photos" ? [...new Set(files.map((f) => f.type))].map((type) => ["m", type]) : []),
        ...(as === "photos" ? files.map((f) => ["x", f.hash]) : []),
      ],
    };
  return {
    kind: answers && answers.event.kind !== 1 ? COMMENT_KIND : 1,
    content: [named, quote ? quote.link : files.map((f) => f.url).join("\n")].filter(Boolean).join("\n\n"),
    tags: [...words, ...media],
  };
}
