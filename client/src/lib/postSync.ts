/**
 * A post, a thread, an event or a poll being written, on every device its writer signs in on: what is sent of it, and
 * what makes two copies the same (lib/draftMeet). Pure.
 */
import { hashOf, type DraftRules } from "@/lib/draftMeet";
import { kindMade, makingFrom } from "@/lib/making";
import type { PostFile } from "@/lib/postFiles";
import { postHasAny, type PostDraft } from "@/lib/postDrafts";
import { textsOf, type PostPerson } from "@/lib/postTemplate";

export const POST_KIND = 1;

export const POST_RULES: DraftRules<PostDraft> = {
  // One of words alone is told by those alone, as it was before a post could have files.
  wordsOf: ({ as, title, topics, files, makes, ...draft }) =>
    hashOf([
      textsOf(draft),
      draft.people.map((p) => [p.name, p.pubkey]),
      ...(as || title || topics?.length || files?.length ? [[as, title, topics, files]] : []),
      ...(makes ? [makes] : []),
    ]),
  sends: postHasAny,
  // How far a thread has got is known here only: published from two devices, it would be out twice.
  begunHere: (draft) => !!draft.sent,
  copyOf: (draft, id) => ({ ...draft, id, copy: true }),
};

/**
 * What is encrypted: its first post, unsigned, and beside it what an unsigned post has no place for:
 * the rest of the thread, who its names are, and what it is made as and with. An event or a poll says it
 * is one, so a page from before those could be written here leaves it alone.
 */
export const wrappedPost = (
  me: string,
  { text, then, people, at, as, title, topics, files, makes }: PostDraft,
): string =>
  JSON.stringify({
    kind: makes ? kindMade(makes) : POST_KIND,
    pubkey: me,
    created_at: Math.floor(at / 1000),
    content: text,
    tags: [],
    then,
    people,
    as,
    title,
    topics,
    files,
    makes,
  });

const isPerson = (p: Partial<PostPerson> | null): p is PostPerson =>
  typeof p?.name === "string" && (p.pubkey === null || typeof p.pubkey === "string") && Array.isArray(p.choices);

const isFile = (f: Partial<PostFile> | null): f is PostFile =>
  (f?.kind === "photo" || f?.kind === "video" || f?.kind === "audio") &&
  /^https:\/\/\S+$/.test(String(f.url)) &&
  [f.type, f.hash, f.alt].every((part) => typeof part === "string");

/** The post again; null where it holds none. */
export function unwrappedPost(plain: string, id: string): PostDraft | null {
  try {
    const post = JSON.parse(plain) as {
      kind: number;
      content: unknown;
      created_at: number;
      then?: unknown[];
      people?: Partial<PostPerson>[];
      as?: unknown;
      title?: unknown;
      topics?: unknown;
      files?: unknown;
      makes?: unknown;
    };
    const makes = makingFrom(post?.makes);
    if (post?.kind !== (makes ? kindMade(makes) : POST_KIND) || typeof post.content !== "string") return null;
    const { then = [], people = [] } = post;
    if (!Array.isArray(then) || !then.every((t) => typeof t === "string") || !Array.isArray(people)) return null;
    const { as, title, topics } = post;
    const files = Array.isArray(post.files) ? post.files.filter(isFile) : [];
    return {
      id,
      text: post.content,
      ...((as === "photos" || as === "video" || as === "audio") && { as }),
      ...(typeof title === "string" && { title }),
      ...(Array.isArray(topics) && { topics: topics.filter((t) => typeof t === "string") }),
      ...(files.length && { files }),
      ...(makes && { makes }),
      ...(then.length && { then: then as string[] }),
      people: people.filter(isPerson),
      at: (Number(post.created_at) || 0) * 1000,
    };
  } catch {
    return null;
  }
}
