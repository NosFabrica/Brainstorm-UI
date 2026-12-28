/**
 * The articles an Account is writing, in this browser: written as they are typed, gone once
 * published, discarded or emptied. Unlike a reply begun under a post they outlast signing out, since
 * an article takes days; they go when the Account leaves the device (lib/accountStorage). Beside them,
 * what this device knows of the copies its writer's other devices share (services/articleSync).
 */
import { useSyncExternalStore } from "react";
import { accountKey } from "@/lib/accountStorage";
import { hasWords, type ArticleDraft } from "@/lib/articles/article";
import type { Known } from "@/lib/articles/sync";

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
  if (!hasWords(draft)) return dropArticle(me, draft.id);
  const others = articleDrafts(me).filter((d) => d.id !== draft.id);
  if (!write(me, [{ ...draft, at: Date.now() }, ...others])) return false;
  const { gone } = syncRow(me);
  if (gone.includes(draft.id)) keepSyncRow(me, { gone: gone.filter((id) => id !== draft.id) });
  return true;
}

/** Published, discarded or emptied: gone here, and from their other devices at the next sync. */
export function dropArticle(me: string, id: string): boolean {
  if (!articleDraft(me, id)) return true;
  keepSyncRow(me, { gone: [...syncRow(me).gone.filter((other) => other !== id), id] });
  return write(
    me,
    articleDrafts(me).filter((d) => d.id !== id),
  );
}

/** All of them, as a sync left them. */
export const replaceArticles = write;

export interface SyncRow {
  /** Whether an outside signer (an extension, a phone) may be asked for them without a press. */
  on?: boolean;
  /** When this device last met the shared copies, in milliseconds. */
  met?: number;
  drafts: Record<string, Known>;
  /** Dropped here, and not yet said to be. */
  gone: string[];
}

const syncRowOf = (me: string) => accountKey("brainstorm_article_sync", me);

export function syncRow(me: string): SyncRow {
  try {
    const kept = JSON.parse(localStorage.getItem(syncRowOf(me)) ?? "{}") as Partial<SyncRow>;
    return { ...kept, drafts: kept.drafts ?? {}, gone: kept.gone ?? [] };
  } catch {
    return { drafts: {}, gone: [] };
  }
}

export function keepSyncRow(me: string, part: Partial<SyncRow>): void {
  try {
    localStorage.setItem(syncRowOf(me), JSON.stringify({ ...syncRow(me), ...part }));
  } catch {
    // Out of room: what was met is met again next time.
  }
}

/** A new one's id: also the end of its address once published, so no two articles share one. */
export const newArticleId = (): string =>
  Array.from(crypto.getRandomValues(new Uint8Array(8)), (n) => (n % 36).toString(36)).join("");

/** Told whenever they change, here or in another tab. */
export function onArticleDrafts(changed: () => void): () => void {
  listeners.add(changed);
  window.addEventListener("storage", changed);
  return () => {
    listeners.delete(changed);
    window.removeEventListener("storage", changed);
  };
}

/** The Account's, live: as they are written here, or in another tab. */
export const useArticleDrafts = (me: string | null | undefined): ArticleDraft[] =>
  useSyncExternalStore(onArticleDrafts, () => (me ? articleDrafts(me) : NONE));
