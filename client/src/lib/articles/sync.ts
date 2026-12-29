/**
 * An article being written, on every device its writer signs in on: what is sent of it, and what makes
 * two copies the same (lib/draftMeet). Pure.
 */
import { hasWords, type ArticleDraft } from "@/lib/articles/article";
import { photoTags } from "@/lib/articles/photos";
import { ARTICLE_KIND, draftOf } from "@/lib/articles/template";
import { hashOf, meetDrafts, type DraftRules, type Held as HeldDraft, type Meets } from "@/lib/draftMeet";

export type { Known } from "@/lib/draftMeet";
export type Held = HeldDraft<ArticleDraft>;

/** A hash of all its writer wrote: two copies that say the same have the same one. */
export const wordsOf = ({ title, subtitle, body, topics, published, cover, photos }: ArticleDraft): string =>
  hashOf([
    title,
    subtitle,
    body,
    topics,
    published ? [published.d, published.at, published.tags] : null,
    // Only where there are any: an article with none has the hash it had before there could be.
    ...(cover || photos?.length ? [photoTags({ body, cover, photos })] : []),
  ]);

/** What is encrypted: the article as it stands, unsigned. */
export function wrapped(me: string, draft: ArticleDraft): string {
  const { published } = draft;
  return JSON.stringify({
    kind: ARTICLE_KIND,
    pubkey: me,
    created_at: Math.floor(draft.at / 1000),
    content: draft.body,
    tags: [
      ["d", published?.d ?? draft.id],
      ["title", draft.title],
      ["summary", draft.subtitle],
      ...draft.topics.map((t) => ["t", t]),
      ...photoTags(draft),
      // Only one published before has it: how a change to an article is told from a new one.
      ...(published ? [["published_at", String(published.at)], ...published.tags] : []),
    ],
  });
}

/** The article again; null where it holds none. */
export function unwrapped(plain: string, id: string): ArticleDraft | null {
  try {
    const event = JSON.parse(plain) as { kind: number; content: string; tags: string[][]; created_at: number };
    if (event?.kind !== ARTICLE_KIND || typeof event.content !== "string" || !Array.isArray(event.tags)) return null;
    if (!event.tags.every((t) => Array.isArray(t) && t.every((v) => typeof v === "string"))) return null;
    const { published, ...draft } = draftOf(event, id);
    const before = event.tags.some((t) => t[0] === "published_at");
    return { ...draft, at: (Number(event.created_at) || 0) * 1000, ...(before && { published }) };
  } catch {
    return null;
  }
}

export const ARTICLE_RULES: DraftRules<ArticleDraft> = {
  wordsOf,
  sends: (draft) => !draft.untouched && hasWords(draft),
  copyOf: (draft, id) => ({ ...draft, id, copy: true }),
};

/** This device's articles met with the shared ones. */
export const meet = (given: Meets<ArticleDraft>) => meetDrafts(given, ARTICLE_RULES);
