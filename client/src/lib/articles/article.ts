/**
 * An article being written: what it holds, and the changes the chat suggests to it. A suggestion is
 * kept beside the words, never made to them: it is made when the writer keeps it, and only over the
 * words it was made for.
 *
 * Pure, and without the editor: the chat reads and suggests with no editor on the page.
 */
import { withoutPhotos, type Cover } from "@/lib/articles/photos";

/** A change to some of the story's blocks (`was`), or with none, more to follow the block `after`. */
export interface StoryChange {
  id: string;
  part: "story";
  was: string[];
  /** The block before it; null at the story's start. */
  after: string | null;
  /** The Markdown to put there. */
  text: string;
}

export interface HeadChange {
  id: string;
  part: "title" | "subtitle";
  was: string;
  text: string;
}

export type ArticleChange = StoryChange | HeadChange;

export interface ArticleDraft {
  id: string;
  title: string;
  subtitle: string;
  /** Markdown. */
  body: string;
  topics: string[];
  cover?: Cover;
  /** The `imeta` tag of each photo it has had: its size and type (lib/articles/photos). */
  photos?: string[][];
  /** When it was last written, in milliseconds. */
  at: number;
  /** Where it is a published one being changed: its address, its first date, and the tags kept as they were. */
  published?: { d: string; at: number; tags: string[][] };
  /** A published one opened to be changed, and nothing of it changed yet: no draft of theirs. */
  untouched?: boolean;
  /** Another device's version of one written further on both: kept beside it (lib/articles/sync). */
  copy?: boolean;
  /** What the chat has suggested, and the writer has yet to keep or turn down. */
  changes?: ArticleChange[];
}

export const newArticle = (id: string): ArticleDraft => ({
  id,
  title: "",
  subtitle: "",
  body: "",
  topics: [],
  at: Date.now(),
});

/** Whether there is anything in it to keep. */
export const hasWords = ({ title, subtitle, body, cover }: ArticleDraft): boolean =>
  !!cover || !!`${title}${subtitle}${body}`.trim();

/** Which kind of list a line starts an item of, or none. */
const itemOf = (line: string) => /^(?:([-*+])|\d+([.)]))\s/.exec(line)?.slice(1).join("") || null;

/** The story's blocks: a paragraph, a heading, a list, its items standing apart or together. */
export function blocksOf(markdown: string): string[] {
  const blocks: string[] = [];
  let block: string[] = [];
  let fence = "";
  let apart = 0;
  const end = () => {
    if (block.length) blocks.push(block.join("\n"));
    block = [];
    apart = 0;
  };
  for (const line of markdown.split("\n")) {
    const mark = /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
    if (mark && !fence) fence = mark;
    else if (mark && mark.startsWith(fence)) fence = "";
    if (!line.trim() && !fence) {
      apart++;
      continue;
    }
    // After a gap a list goes on with another item of its kind, or with more of the last one.
    const list = block.length ? itemOf(block[0]) : null;
    if (apart && !(list && (itemOf(line) === list || /^\s{2,}/.test(line)))) end();
    if (block.length) block.push(...Array<string>(apart).fill(""));
    apart = 0;
    block.push(line);
  }
  end();
  return blocks;
}

/** The story without its title over again. */
export const withoutTitle = (story: string, title: string) => {
  const [first, ...rest] = blocksOf(story);
  const same = (s: string) => s.replace(/[^\p{L}\p{N}]+/gu, "").toLowerCase();
  return first && /^#{1,2}\s/.test(first) && same(first) === same(title) ? rest.join("\n\n") : story;
};

const runAt = (blocks: string[], run: string[]) =>
  blocks.findIndex((_, i) => run.every((block, n) => blocks[i + n] === block));

/** The article with a change made; null where the words it was for are no longer there. */
export function applyChange(draft: ArticleDraft, change: ArticleChange): ArticleDraft | null {
  if (change.part !== "story")
    return draft[change.part] === change.was ? { ...draft, [change.part]: change.text } : null;
  const blocks = blocksOf(draft.body);
  let at: number;
  if (change.was.length) {
    at = runAt(blocks, change.was);
    if (at < 0) return null;
  } else {
    const before = change.after === null ? -1 : blocks.indexOf(change.after);
    at = change.after !== null && before < 0 ? blocks.length : before + 1;
  }
  const next = [...blocks.slice(0, at), ...blocksOf(change.text), ...blocks.slice(at + change.was.length)];
  return { ...draft, body: next.join("\n\n") };
}

/** How many words a reader reads. */
export function wordCount(markdown: string): number {
  const read = withoutPhotos(markdown)
    .replace(/\]\([^)\s]*\)/g, "]")
    .replace(/^\s*(?:#{1,6}|[*+-]|\d+[.)]|>)\s+/gm, "");
  return read.match(/[\p{L}\p{N}][\p{L}\p{N}'’.:,-]*/gu)?.length ?? 0;
}

export const minutesToRead = (words: number): number => Math.max(1, Math.round(words / 225));
