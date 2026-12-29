/**
 * A post or a thread being written, on every device its writer signs in on: what is sent of it, and
 * what makes two copies the same (lib/draftMeet). Pure.
 */
import { hashOf, type DraftRules } from "@/lib/draftMeet";
import { postHasWords, type PostDraft } from "@/lib/postDrafts";
import { textsOf, type PostPerson } from "@/lib/postTemplate";

export const POST_KIND = 1;

export const POST_RULES: DraftRules<PostDraft> = {
  wordsOf: (draft) => hashOf([textsOf(draft), draft.people.map((p) => [p.name, p.pubkey])]),
  sends: postHasWords,
  // How far a thread has got is known here only: published from two devices, it would be out twice.
  begunHere: (draft) => !!draft.sent,
  copyOf: (draft, id) => ({ ...draft, id, copy: true }),
};

/**
 * What is encrypted: its first post, unsigned, and beside it what an unsigned post has no place for:
 * the rest of the thread, and who its names are.
 */
export const wrappedPost = (me: string, { text, then, people, at }: PostDraft): string =>
  JSON.stringify({
    kind: POST_KIND,
    pubkey: me,
    created_at: Math.floor(at / 1000),
    content: text,
    tags: [],
    then,
    people,
  });

const isPerson = (p: Partial<PostPerson> | null): p is PostPerson =>
  typeof p?.name === "string" && (p.pubkey === null || typeof p.pubkey === "string") && Array.isArray(p.choices);

/** The post again; null where it holds none. */
export function unwrappedPost(plain: string, id: string): PostDraft | null {
  try {
    const post = JSON.parse(plain) as {
      kind: number;
      content: unknown;
      created_at: number;
      then?: unknown[];
      people?: Partial<PostPerson>[];
    };
    if (post?.kind !== POST_KIND || typeof post.content !== "string") return null;
    const { then = [], people = [] } = post;
    if (!Array.isArray(then) || !then.every((t) => typeof t === "string") || !Array.isArray(people)) return null;
    return {
      id,
      text: post.content,
      ...(then.length && { then: then as string[] }),
      people: people.filter(isPerson),
      at: (Number(post.created_at) || 0) * 1000,
    };
  } catch {
    return null;
  }
}
