/**
 * One kind of thing being written turned into another on the Create page, its words kept: a post's
 * are plain, an article's are Markdown, an event's are its title and what is said about it. None holds all another does, so what can't be carried
 * over whole (`isOnlyWords`) is kept as it was beside what it was turned into.
 */
import { blocksOf, type ArticleDraft } from "@/lib/articles/article";
import { hasMaking, isMade, newMaking, type EventPlan, type MadeWords, type Making } from "@/lib/making";
import type { PostDraft } from "@/lib/postDrafts";
import type { PostAs } from "@/lib/postFiles";
import { textsOf } from "@/lib/postTemplate";

/** An event or a poll, kept among the posts. */
export type MadePost = PostDraft & { makes: Making };
export type Piece =
  { kind: "post"; draft: PostDraft } | { kind: "made"; draft: MadePost } | { kind: "article"; draft: ArticleDraft };
/** What the page makes: a post with files is kept as any post is. */
export type PieceKind = PostAs | "article" | Making["what"];
export const isPostKind = (kind: PieceKind): kind is PostAs =>
  kind !== "article" && kind !== "event" && kind !== "poll";
export const pieceOf = (draft: PostDraft): Piece => (isMade(draft) ? { kind: "made", draft } : { kind: "post", draft });
export const kindOf = ({ kind, draft }: Piece): PieceKind =>
  kind === "article" ? kind : kind === "made" ? draft.makes.what : (draft.as ?? "post");

/** A line that Markdown takes as an item of a list: the lines beside it need nothing to stay lines. */
const ITEM = /^\s*(?:[-*+]|\d+[.)])\s/;

/** A post's words, or a thread's, as a story: its line breaks said the way Markdown says them. */
export const textAsStory = (texts: string[]): string =>
  texts
    .map((text) => text.trim())
    .filter(Boolean)
    .flatMap((text) => text.split(/\n\s*\n/))
    .map((block) => {
      const lines = block.split("\n");
      return lines.reduce((all, line, i) => all + (ITEM.test(line) || ITEM.test(lines[i - 1]) ? "\n" : "\\\n") + line);
    })
    .join("\n\n");

/** A block of Markdown as it reads, its marks left out and its addresses kept. */
function plain(block: string): string {
  const code = /^\s*(`{3,}|~{3,})[^\n]*\n([\s\S]*?)\n?\s*\1\s*$/.exec(block);
  if (code) return code[2];
  if (/^\s*(?:\*{3,}|-{3,}|_{3,})\s*$/.test(block)) return "";
  return block
    .replace(/!\[[^\]]*\]\((\S+?)(?:\s+"[^"]*")?\)/g, "$1")
    .replace(/\[([^\]]+)\]\((\S+?)(?:\s+"[^"]*")?\)/g, (_, said: string, to: string) =>
      said === to ? to : `${said} (${to})`,
    )
    .replace(/<(https?:[^>\s]+)>/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/^>\s?/gm, "")
    .replace(/(?<!\\)(\*\*|__)(?=\S)(.+?)(?<=[^\s\\])\1/gs, "$2")
    .replace(/(?<![\w*\\])\*(?=\S)([^*\n]+?)(?<=[^\s\\])\*(?![\w*])/g, "$1")
    .replace(/(?<![\w\\])_(?=\S)([^_\n]+?)(?<=[^\s\\])_(?!\w)/g, "$1")
    .replace(/`([^`\n]+)`/g, "$1")
    .replace(/\\\n/g, "\n")
    .replace(/\\([!-/:-@[-`{-~])/g, "$1");
}

/** An article's words as a post's: its title and subtitle first. */
export const articleAsText = ({ title, subtitle, body }: ArticleDraft): string =>
  [title, subtitle, ...blocksOf(body).map(plain)]
    .map((part) => part.trim())
    .filter(Boolean)
    .join("\n\n");

/** Whether its words are all there is to it, so that nothing is lost where another kind takes its place. */
export function isOnlyWords({ kind, draft }: Piece): boolean {
  if (kind === "made") {
    const { makes } = draft;
    return !hasMaking(makes.what === "event" ? { ...makes, about: undefined } : makes);
  }
  if (kind === "post")
    return !draft.then?.length && !draft.people.length && !draft.sent && !draft.files?.length && !draft.title?.trim();
  const { title, subtitle, cover, photos, published, copy, changes, body } = draft;
  if (title.trim() || subtitle.trim() || cover || photos?.length || published || copy || changes?.length) return false;
  return articleAsText(draft) === body.trim().replace(/\\\n/g, "\n");
}

export const postAsStory = (draft: PostDraft): string => textAsStory(textsOf(draft));

/** Any of them as a title, where it has one, and the rest of what it says. */
export function wordsIn({ kind, draft }: Piece): { title: string; text: string } {
  if (kind === "article") return { title: draft.title.trim(), text: articleAsText({ ...draft, title: "" }) };
  const title = (kind === "made" ? draft.text : (draft.title ?? "")).trim();
  if (kind === "post") return { title, text: textsOf(draft).join("\n\n").trim() };
  const { makes } = draft;
  return {
    title,
    text: (makes.what === "event" ? (makes.about ?? "") : makes.options.filter(Boolean).join("\n")).trim(),
  };
}

/** The longest first line that is taken for a title. */
const TITLE_MOST = 100;

/** An event or a poll begun from the words of something else. */
export function wordsMade(what: Making["what"], from: Piece, zone: string): MadeWords {
  const { title, text } = wordsIn(from);
  const makes = newMaking(what, zone);
  if (makes.what === "poll")
    return { text: from.kind === "article" && title ? title : [title, text].filter(Boolean).join("\n\n"), makes };
  const [first, ...rest] = text.split("\n");
  const named = title || (first.length <= TITLE_MOST ? first.trim() : "");
  const about = (title || !named ? text : rest.join("\n")).trim();
  return { text: named, makes: { ...makes, ...(about && { about }) } satisfies EventPlan };
}
