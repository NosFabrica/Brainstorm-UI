/**
 * The articles an Account is writing, in this browser: written as they are typed, gone once
 * published, discarded or emptied. Unlike a reply begun under a post they outlast signing out, since
 * an article takes days; they go when the Account leaves the device (lib/accountStorage). Nothing of
 * them is sent anywhere.
 */
import { useCallback, useSyncExternalStore } from "react";
import { accountKey } from "@/lib/accountStorage";
import { hasWords, type ArticleDraft } from "@/lib/articles/article";

const NONE: ArticleDraft[] = [];
const rowOf = (me: string) => accountKey("brainstorm_article_drafts", me);
const listeners = new Set<() => void>();
/** The row last read, so the same row is the same list to whoever draws it. */
let read: { row: string; raw: string; drafts: ArticleDraft[] } | null = null;

const isDraft = (d: Partial<ArticleDraft> | null): d is ArticleDraft =>
  [d?.id, d?.title, d?.subtitle, d?.body].every((s) => typeof s === "string") && Array.isArray(d?.topics);

/** The Account's, the last one written first. */
export function articleDrafts(me: string): ArticleDraft[] {
  try {
    const row = rowOf(me);
    const raw = localStorage.getItem(row);
    if (!raw) return NONE;
    if (read?.row === row && read.raw === raw) return read.drafts;
    const kept = JSON.parse(raw) as unknown;
    const drafts = Array.isArray(kept) ? kept.filter(isDraft) : NONE;
    read = { row, raw, drafts };
    return drafts;
  } catch {
    return NONE;
  }
}

export const articleDraft = (me: string, id: string): ArticleDraft | undefined =>
  articleDrafts(me).find((d) => d.id === id);

/** False where the browser wouldn't keep it: it is full, or keeps nothing. */
function write(me: string, drafts: ArticleDraft[]): boolean {
  let kept = true;
  try {
    if (drafts.length) localStorage.setItem(rowOf(me), JSON.stringify(drafts));
    else localStorage.removeItem(rowOf(me));
  } catch {
    kept = false;
  }
  listeners.forEach((changed) => changed());
  return kept;
}

/** Keeps an article as it stands. Emptied, there is nothing to keep. False where it wasn't kept. */
export function keepArticle(me: string, draft: ArticleDraft): boolean {
  const others = articleDrafts(me).filter((d) => d.id !== draft.id);
  return write(me, hasWords(draft) ? [{ ...draft, at: Date.now() }, ...others] : others);
}

export function dropArticle(me: string, id: string): void {
  if (articleDraft(me, id))
    write(
      me,
      articleDrafts(me).filter((d) => d.id !== id),
    );
}

/** A new one's id: also the end of its address once published, so no two articles share one. */
export const newArticleId = (): string =>
  Array.from(crypto.getRandomValues(new Uint8Array(8)), (n) => (n % 36).toString(36)).join("");

/** The Account's, live: as they are written here, or in another tab. */
export function useArticleDrafts(me: string | null | undefined): ArticleDraft[] {
  const subscribe = useCallback((changed: () => void) => {
    listeners.add(changed);
    window.addEventListener("storage", changed);
    return () => {
      listeners.delete(changed);
      window.removeEventListener("storage", changed);
    };
  }, []);
  return useSyncExternalStore(subscribe, () => (me ? articleDrafts(me) : NONE));
}
