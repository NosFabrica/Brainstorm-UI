/**
 * Answers and quotes begun where a post is read and not published yet, an Account's own, in this
 * browser: one for each post and way, written as it is typed, gone once it is published, discarded
 * or emptied, and at sign-out (lib/accountStorage). Nothing of them is sent anywhere.
 */
import { useCallback, useSyncExternalStore } from "react";
import { accountKey } from "@/lib/accountStorage";
import type { AnswerAs } from "@/lib/answerWays";
import { textsOf, type PostOn, type PostPerson } from "@/lib/postTemplate";
import type { ThreadSent } from "@/services/notes";

export interface AnswerDraft {
  as: AnswerAs;
  on: PostOn;
  text: string;
  people: PostPerson[];
  /** The posts after it, where it goes on into a thread. */
  then?: string[];
  /** How far that thread has got, where publishing it has begun. */
  sent?: ThreadSent;
  /** When it was last written, in milliseconds. */
  at: number;
}

/** Past this many, the oldest goes. */
const KEPT_MOST = 50;
const NONE: AnswerDraft[] = [];
const rowOf = (me: string) => accountKey("brainstorm_answer_drafts", me);
const listeners = new Set<() => void>();
/** The row last read, so the same row is the same list to whoever draws it. */
let read: { row: string; raw: string; drafts: AnswerDraft[] } | null = null;

/** The Account's, the last one written first. */
export function answerDrafts(me: string): AnswerDraft[] {
  try {
    const row = rowOf(me);
    const raw = localStorage.getItem(row);
    if (!raw) return NONE;
    if (read?.row === row && read.raw === raw) return read.drafts;
    const kept = JSON.parse(raw) as unknown;
    const drafts = Array.isArray(kept)
      ? kept.filter(
          (d): d is AnswerDraft => typeof d?.text === "string" && !!d.on?.event?.id && Array.isArray(d.people),
        )
      : NONE;
    read = { row, raw, drafts };
    return drafts;
  } catch {
    return NONE;
  }
}

const same = (d: AnswerDraft, on: string, as: AnswerAs) => d.on.event.id === on && d.as === as;

export const answerDraftFor = (me: string, on: string, as: AnswerAs): AnswerDraft | undefined =>
  answerDrafts(me).find((d) => same(d, on, as));

function write(me: string, drafts: AnswerDraft[]) {
  try {
    if (drafts.length) localStorage.setItem(rowOf(me), JSON.stringify(drafts.slice(0, KEPT_MOST)));
    else localStorage.removeItem(rowOf(me));
  } catch {
    // A browser that keeps nothing, or is full: the words last as long as the box is open.
  }
  listeners.forEach((changed) => changed());
}

/** The first words of one, to know it by. */
export const firstWords = (d: AnswerDraft): string => textsOf(d).find((text) => text.trim()) ?? "";

/** Keeps what is written so far. Emptied, there is nothing to keep. */
export function keepAnswerDraft(me: string, draft: Omit<AnswerDraft, "at">): void {
  const others = answerDrafts(me).filter((d) => !same(d, draft.on.event.id, draft.as));
  write(
    me,
    draft.sent || textsOf(draft).some((text) => text.trim()) ? [{ ...draft, at: Date.now() }, ...others] : others,
  );
}

export function dropAnswerDraft(me: string, on: string, as: AnswerAs): void {
  if (answerDraftFor(me, on, as))
    write(
      me,
      answerDrafts(me).filter((d) => !same(d, on, as)),
    );
}

/** Those being published now. A box shut meanwhile doesn't stop one, and one opened meanwhile mustn't send it again. */
const going = new Set<string>();
const goingKey = (me: string, on: string, as: AnswerAs) => `${me}:${on}:${as}`;
export function setGoing(me: string, on: string, as: AnswerAs, is: boolean): void {
  going[is ? "add" : "delete"](goingKey(me, on, as));
  listeners.forEach((changed) => changed());
}
const hear = (changed: () => void) => {
  listeners.add(changed);
  return () => void listeners.delete(changed);
};
export const useGoing = (me: string, on: string, as: AnswerAs): boolean =>
  useSyncExternalStore(hear, () => going.has(goingKey(me, on, as)));

/** The Account's, live: as they are written here, or in another tab. */
export function useAnswerDrafts(me: string | null | undefined): AnswerDraft[] {
  const subscribe = useCallback((changed: () => void) => {
    listeners.add(changed);
    window.addEventListener("storage", changed);
    return () => {
      listeners.delete(changed);
      window.removeEventListener("storage", changed);
    };
  }, []);
  return useSyncExternalStore(subscribe, () => (me ? answerDrafts(me) : NONE));
}
