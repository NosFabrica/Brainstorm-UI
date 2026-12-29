/**
 * The posts, threads, events and polls an Account is writing on the Create page, in this browser: written as they are
 * typed, gone once published, discarded or emptied. Like articles they outlast signing out, and go
 * when the Account leaves the device (lib/accountStorage). Beside them, what this device knows of the
 * copies its writer's other devices share (services/draftSync).
 */
import { useSyncExternalStore } from "react";
import { accountKey } from "@/lib/accountStorage";
import type { Met } from "@/lib/draftMeet";
import { hasMaking, type Making, type MadeWords } from "@/lib/making";
import type { PostAs } from "@/lib/postFiles";
import type { PostOffer } from "@/lib/postOffers";
import { textsOf, type PostWords } from "@/lib/postTemplate";
import type { ThreadSent } from "@/services/notes";

export interface PostDraft extends Pick<PostWords, "text" | "then" | "title" | "topics" | "files"> {
  id: string;
  people: NonNullable<PostWords["people"]>;
  /** What it is being made as; an ordinary post without it. */
  as?: Exclude<PostAs, "post">;
  /** The rest of it, where it is an event or a poll: its text is that one's title or question. */
  makes?: Making;
  /** That one as Brainstorm would have it, for its writer to use or not. It stays on this device. */
  suggested?: MadeWords;
  /** How far a thread has got, where publishing it has begun. */
  sent?: ThreadSent;
  /** Other words for it from Brainstorm, for its writer to use or not. They stay on this device. */
  offers?: PostOffer[];
  /** Written further on another device while this one was too: kept beside it. */
  copy?: boolean;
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

/** How many of its posts are past changing: published, or signed already. */
export const fixedOf = (sent: ThreadSent | undefined): number => (sent ? sent.out.length + (sent.signed ? 1 : 0) : 0);

/** Whether there is anything in it to keep. */
export const postHasAny = (d: Pick<PostDraft, "text" | "then" | "title" | "files" | "makes">): boolean =>
  (!!d.makes && hasMaking(d.makes)) || !!d.files?.length || !!d.title?.trim() || textsOf(d).some((text) => text.trim());

/** Keeps a post as it stands. Emptied, there is nothing to keep. False where it wasn't kept. */
export function keepPostDraft(me: string, draft: Omit<PostDraft, "at">): boolean {
  if (!draft.sent && !postHasAny(draft)) return dropPostDraft(me, draft.id);
  const others = postDrafts(me).filter((d) => d.id !== draft.id);
  if (!write(me, [{ ...draft, at: Date.now() }, ...others])) return false;
  const { gone } = postsMet(me);
  if (gone.includes(draft.id)) keepPostsMet(me, { gone: gone.filter((id) => id !== draft.id) });
  return true;
}

/** Published, discarded or emptied: gone here, and from their other devices at the next sync. */
export function dropPostDraft(me: string, id: string): boolean {
  if (!postDraft(me, id)) return true;
  keepPostsMet(me, { gone: [...postsMet(me).gone.filter((other) => other !== id), id] });
  return write(
    me,
    postDrafts(me).filter((d) => d.id !== id),
  );
}

/** All of them, as a sync left them. */
export const replacePosts = write;

const metRowOf = (me: string) => accountKey("brainstorm_post_sync", me);

export function postsMet(me: string): Met {
  try {
    const kept = JSON.parse(localStorage.getItem(metRowOf(me)) ?? "{}") as Partial<Met>;
    return { drafts: kept.drafts ?? {}, gone: kept.gone ?? [] };
  } catch {
    return { drafts: {}, gone: [] };
  }
}

export function keepPostsMet(me: string, part: Partial<Met>): void {
  try {
    localStorage.setItem(metRowOf(me), JSON.stringify({ ...postsMet(me), ...part }));
  } catch {
    // Out of room: what was met is met again next time.
  }
}

/** Told whenever they change, here or in another tab. */
export function onPostDrafts(changed: () => void): () => void {
  listeners.add(changed);
  window.addEventListener("storage", changed);
  return () => {
    listeners.delete(changed);
    window.removeEventListener("storage", changed);
  };
}

/** The Account's, live: as they are written here, or in another tab. */
export const usePostDrafts = (me: string | null | undefined): PostDraft[] =>
  useSyncExternalStore(onPostDrafts, () => (me ? postDrafts(me) : NONE));
