/**
 * One kind of thing being written turned into another on the Create page, its words kept: a post's
 * are plain, an article's are Markdown. Neither holds all the other does, so what can't be carried
 * over whole (`isOnlyWords`) is kept as it was beside what it was turned into.
 */
import { blocksOf, type ArticleDraft } from "@/lib/articles/article";
import type { PostDraft } from "@/lib/postDrafts";
import type { PostAs } from "@/lib/postFiles";
import { textsOf } from "@/lib/postTemplate";

export type Piece = { kind: "post"; draft: PostDraft } | { kind: "article"; draft: ArticleDraft };
/** What the page makes: a post with files is kept as any post is. */
export type PieceKind = PostAs | "article";
export const kindOf = ({ kind, draft }: Piece): PieceKind => (kind === "article" ? kind : (draft.as ?? "post"));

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
  if (kind === "post")
    return !draft.then?.length && !draft.people.length && !draft.sent && !draft.files?.length && !draft.title?.trim();
  const { title, subtitle, cover, photos, published, copy, changes, body } = draft;
  if (title.trim() || subtitle.trim() || cover || photos?.length || published || copy || changes?.length) return false;
  return articleAsText(draft) === body.trim().replace(/\\\n/g, "\n");
}

export const postAsStory = (draft: PostDraft): string => textAsStory(textsOf(draft));
