/**
 * A screen's program: the code the chat writes, as it goes into the sandbox, and what it is told of
 * what is there to use (`PROGRAM_API`). The two are one contract with ./runtime.js.
 */
import { POST_ACTS, type Does } from "@/lib/assistant/actions/act";
import runtime from "./runtime.js?raw";

/** What a person can set on a screen, by the control's name. */
export type ControlValue = number | string | boolean;
export type ControlValues = Record<string, ControlValue>;

/** Code longer than this is refused: a screen's program is a page or two, not an app. */
export const CODE_MOST = 20_000;

/** The runtime, then the program from a line of its own. */
export function sourceOf(code: string, { me, values }: { me: string; values: ControlValues }): string {
  return `${before(me, values)}\n${code}\n});`;
}

const before = (me: string, values: ControlValues) =>
  `self.__screen = ${JSON.stringify({ me, values })};\n${runtime.trimEnd()}\nself.__run(async () => { "use strict";`;

/** The line of the program an error came from, by the lines of the whole source it came through: the first of its own. */
export function lineIn(code: string, at: unknown): number | undefined {
  // The values are on one line whatever they are: the lines before the program are always as many.
  const above = before("", {}).split("\n").length;
  const most = code.split("\n").length;
  return (Array.isArray(at) ? at.slice(0, 50) : [at])
    .map((line) => (typeof line === "number" ? line - above : NaN))
    .find((line) => line >= 1 && line <= most);
}

/** What a program is told of offers, where they are switched on (lib/assistant/actions/act). */
export const offersTold = (allows: readonly Does[]): string =>
  allows.length
    ? `

Buttons: show.people and show.posts take offer, a list of what they can do to all of that list: ${allows.join(", ")} (${POST_ACTS.join(" and ")} on posts only; the others, on posts, act on their authors). A button for each stands under the list. Pressed, the app shows everyone in it to tick, and they confirm: the program does none of it and isn't told. For example show.people(quiet, { note, offer: ["unfollow"] }). Reply, repost and quote are on each post already.`
    : "";

/** What the model is told a program can use, once a conversation works on screens. */
export const PROGRAM_API = `The program is the body of an async JavaScript function, run in a sandbox: no network, page, storage or imports. It reads Nostr with nostr.*, works out what it likes, and lays the screen out with show.*, top to bottom. It returns nothing.

Reads (all async; at most 40 a run, so ask for many things in one call, never one call an item):
- nostr.search(words, { tab, sort, hours, limit }) -> events. Brainstorm's search, only from people in their web of trust: where a ranking's posts come from. words may be "". tab as in search_relay ("notes" if left out); sort "rank" (the most trusted authors' first, the default: small accounts are left out), "spread" (from across all the hours, whoever wrote them: for what is rising, or small accounts) or "recent" (the newest: 500 is about half an hour); hours back; limit up to 500 (100).
- nostr.events(filter) -> events, newest first. A NIP-01 filter: kinds, authors, ids, "#t", "#e", since, until, limit (up to 1000; 300). Up to 10000 authors, so nostr.follows() goes in whole. Spam included, so without authors or ids the newest are mostly bots: give authors, or use nostr.search. No private kinds.
- nostr.follows() -> pubkeys they follow, less those they mute. May be none: then use nostr.search.
- nostr.ranks(pubkeys) -> { pubkey: 0..100 }, how much each is trusted, through their perspective. 2 or more is in their web of trust; missing is unranked.
- nostr.talk(posts) -> { id: { replies, reposts, reactions, zaps, sats, score } }, counted once a person and only from their web of trust; at most 500 posts. For who took part, read events with "#e".
- nostr.lastPosts(pubkeys, { days }) -> { pubkey: seconds or "unknown" }, when each last posted, replied or reposted in that many days (365; at most 730), up to 2000 people. Missing: nothing found on Brainstorm's relays or their own. "unknown": their relays didn't answer, so never count them as quiet; say how many there were. For who has gone quiet, use this and never nostr.events, whose newest are all by whoever posts most.
- nostr.profiles(pubkeys) -> { pubkey: { name, about, nip05 } }
An event is { id, pubkey, created_at (seconds), kind, tags, content, isReply, topics (its hashtags) }. A read no relay answers throws.

Layout:
- show.heading(text), show.text(text): plain text, line breaks kept.
- show.posts(events, { note: (event, i) => "why it's here" }): real posts, drawn as cards. Only events this run read; 100 a list and 200 a screen at most.
- show.people(pubkeys, { note }), show.stats({ label: value }), show.table(columns, rows)
- show.chart(title, { label: number } or [{ label, value }], { as: "rows" | "columns" }): columns only for time, as it names few of them.
- show.tab(title): everything after it is in that tab, until the next. To compare algorithms, give each a tab, the first too.

What the person can change, and run again without you:
- control.number(name, { label, start, min, max, step }), control.choice(name, { label, options, start }), control.toggle(name, { label, start }), control.text(name, { label, start }). Each returns its value now, a choice the option as you gave it.

Also there: me (their pubkey), now (seconds), log(...) (told to you, not shown).`;
