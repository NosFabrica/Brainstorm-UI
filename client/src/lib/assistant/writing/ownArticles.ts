/**
 * How somebody writes an article, from those they published (./voice): of the newest few, the title,
 * how it opens and how it closes. An article isn't a long post, and few people write both alike.
 *
 * Their own prose only: no one else's words, no code or tables, no pictures or addresses.
 */
import type { NostrEvent } from "nostr-tools";
import { blocksOf, withoutTitle } from "@/lib/articles/article";
import { withoutPhotos } from "@/lib/articles/photos";
import { ARTICLE_KIND } from "@/lib/articles/template";
import { isBlankEvent } from "@/lib/blankEvent";
import { hasHashtag, RECIPE_TAGS } from "@/lib/frontPage/desks";
import { lengthOf, wordsIn } from "@/lib/assistant/writing/words";

/** How many, and how much of each, in characters: its title, from its start and from its end. */
const ARTICLES_MOST = 3;
const TITLE = 200;
const OPENING = 2_400;
const CLOSING = 500;
/** Fewer words of their own than this say little of how they write. */
const LEAST = 70;

const FENCED = /^[ \t]*(`{3,}(?!`)|~{3,}(?!~))[^\n]*\n[\s\S]*?(?:^[ \t]*\1[`~]*[ \t]*$|(?![\s\S]))/gm;
/** A quotation, with the lines that run on in it. */
const QUOTED = /^[ \t]*>[^\n]*(?:\n[ \t]*\S[^\n]*)*/gm;
const TABLE = /^(?=[^\n]*\|)[^\n]*\n[ \t]*\|?[ \t]*:?-{3,}:?[ \t]*\|[^\n]*(?:\n(?=[^\n]*\|)[^\n]*)*/gm;
/** Code by its indent, after an empty line. A list's own lines are indented too. */
const INDENTED = /(?<=^|\n[ \t]*\n)(?: {4}|\t)(?![ \t]*(?:[-*+]|\d+[.)])\s)[^\n]*(?:\n(?: {4}|\t)[^\n]*)*/g;
const HTML_OR_RULE = /^[ \t]*(?:<[^\n]*|(?:[-*_][ \t]*){3,})$/gm;

/** Their prose, block by block, as they laid it out. */
const proseOf = (markdown: string, title: string): string[] => {
  const own = [FENCED, QUOTED, TABLE, INDENTED, HTML_OR_RULE]
    .reduce((text, what) => text.replace(what, ""), markdown.replace(/\r\n?/g, "\n"))
    .trim()
    // A heading the story runs on under is a block of its own.
    .replace(/^(#{1,6} [^\n]*)\n(?=\S)/, "$1\n\n");
  return blocksOf(withoutTitle(own, title))
    .map((block) =>
      withoutPhotos(block)
        .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
        // An address ends where its own letters do: some scripts put no space after it.
        .replace(/(?:https?:\/\/|nostr:)[!-~]+/gi, "")
        .replace(/[^\S\n]+/g, " ")
        .replace(/\n{2,}/g, "\n")
        .trim(),
    )
    .filter((block) => /\p{L}/u.test(block));
};

/** The start or the end of a text, no character cut in two. */
const startOf = (text: string, most: number) =>
  text.length > most ? `${text.slice(0, most).replace(/[\uD800-\uDBFF]$/, "")}…` : text;
const endOf = (text: string, most: number) =>
  text.length > most ? `…${text.slice(-most).replace(/^[\uDC00-\uDFFF]/, "")}` : text;

/** What is shown of one: all of it where it is short. */
function shownOf(title: string, blocks: string[]): string {
  const head = title ? [`# ${startOf(title, TITLE)}`] : [];
  if (blocks.join("\n\n").length <= OPENING + CLOSING) return [...head, ...blocks].join("\n\n");
  const opening: string[] = [];
  let room = OPENING;
  for (const block of blocks) {
    if (room <= 0) break;
    opening.push(startOf(block, room));
    room -= block.length + 2;
  }
  const end = endOf(blocks[blocks.length - 1], CLOSING);
  return [...head, ...opening, ...(end.startsWith("…") ? [end] : ["…", end])].join("\n\n");
}

/** `events` with those they blanked: one they took back isn't shown as it was before. */
export function ownArticles(events: NostrEvent[]): string[] {
  const tag = (e: NostrEvent, name: string) => e.tags.find((t) => t[0] === name)?.[1]?.trim() ?? "";
  const newest = new Map<string, NostrEvent>();
  for (const e of [...events].sort((a, b) => b.created_at - a.created_at))
    if (e.kind === ARTICLE_KIND && !newest.has(tag(e, "d"))) newest.set(tag(e, "d"), e);
  return [...newest.values()]
    .filter((e) => !isBlankEvent(e) && !hasHashtag(e, RECIPE_TAGS))
    .map((e) => ({ title: tag(e, "title"), blocks: proseOf(e.content, tag(e, "title")) }))
    .filter(({ blocks }) => lengthOf(wordsIn(blocks.join("\n"))) >= LEAST)
    .slice(0, ARTICLES_MOST)
    .map(({ title, blocks }) => shownOf(title, blocks));
}
