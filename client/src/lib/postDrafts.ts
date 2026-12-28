/**
 * The posts and threads an Account is writing on the Create page, in this browser: written as they are
 * typed, gone once published, discarded or emptied. Like articles they outlast signing out, and go
 * when the Account leaves the device (lib/accountStorage). Nothing of them is sent anywhere.
 */
import { useSyncExternalStore } from "react";
import { accountKey } from "@/lib/accountStorage";
import { textsOf, type PostWords } from "@/lib/postTemplate";
import type { ThreadSent } from "@/services/notes";

export interface PostDraft extends Pick<PostWords, "text" | "then"> {
  id: string;
  people: NonNullable<PostWords["people"]>;
  /** How far a thread has got, where publishing it has begun. */
  sent?: ThreadSent;
  /** When it was last written, in milliseconds. */
  at: number;
}

const NONE: PostDraft[] = [];
const rowOf = (me: string) => accountKey("brainstorm_post_drafts", me);
const listeners = new Set<() => void>();
/** The row last read, so the same row is the same list to whoever draws it. */
let read: { row: string; raw: string; drafts: PostDraft[] } | null = null;

const isDraft = (d: Partial<PostDraft> | null): d is PostDraft =>
  typeof d?.id === "string" && typeof d.text === "string" && Array.isArray(d.people);

/** The Account's, the last one written first. */
export function postDrafts(me: string): PostDraft[] {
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

export const postDraft = (me: string, id: string): PostDraft | undefined => postDrafts(me).find((d) => d.id === id);

/** False where the browser wouldn't keep it: it is full, or keeps nothing. */
function write(me: string, drafts: PostDraft[]): boolean {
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

/** Whether there is anything in it to keep. */
export const postHasWords = (d: Pick<PostDraft, "text" | "then">): boolean => textsOf(d).some((text) => text.trim());

/** Keeps a post as it stands. Emptied, there is nothing to keep. False where it wasn't kept. */
export function keepPostDraft(me: string, draft: Omit<PostDraft, "at">): boolean {
  const others = postDrafts(me).filter((d) => d.id !== draft.id);
  return write(me, draft.sent || postHasWords(draft) ? [{ ...draft, at: Date.now() }, ...others] : others);
}

export function dropPostDraft(me: string, id: string): void {
  if (postDraft(me, id))
    write(
      me,
      postDrafts(me).filter((d) => d.id !== id),
    );
}

function hear(changed: () => void): () => void {
  listeners.add(changed);
  window.addEventListener("storage", changed);
  return () => {
    listeners.delete(changed);
    window.removeEventListener("storage", changed);
  };
}

/** The Account's, live: as they are written here, or in another tab. */
export const usePostDrafts = (me: string | null | undefined): PostDraft[] =>
  useSyncExternalStore(hear, () => (me ? postDrafts(me) : NONE));
