/**
 * The box an answer is written in (components/share/answer), wherever it is on the page: which post
 * it is open under, one at a time, and what was published from it while the app has been open, which
 * shows under what it answers, with Delete. And, for a reader who has to sign in first, which box
 * they pressed, so it is open when they are back.
 */
import { useEffect, useSyncExternalStore } from "react";
import type { NostrEvent } from "nostr-tools";
import type { AnswerAs } from "@/lib/answerWays";

export interface OpenAnswer {
  /** What it is under, by its event id. */
  on: string;
  as: AnswerAs;
}

/** What was published here, and under what. */
export interface SaidHere {
  on: string;
  as: AnswerAs;
  event: NostrEvent;
  /** Relays were asked to delete it. */
  deleted?: boolean;
}

let open: OpenAnswer | null = null;
let said: readonly SaidHere[] = [];
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((changed) => changed());
const subscribe = (changed: () => void) => {
  listeners.add(changed);
  return () => void listeners.delete(changed);
};

export function openAnswer(on: string, as: AnswerAs): void {
  open = { on, as };
  tell();
}
export function closeAnswer(): void {
  open = null;
  tell();
}
export const useOpenAnswer = (): OpenAnswer | null => useSyncExternalStore(subscribe, () => open);

export function addSaid(one: SaidHere): void {
  said = [one, ...said];
  tell();
}
export function saidDeleted(id: string): void {
  said = said.map((s) => (s.event.id === id ? { ...s, deleted: true } : s));
  tell();
}
export function forgetSaid(): void {
  said = [];
  tell();
}
export const useSaid = (): readonly SaidHere[] => useSyncExternalStore(subscribe, () => said);

/** The posts on the page there is a place for a box under, and how many places each has. */
const places = new Map<string, number>();

/** Holds a place for the box under a post. The page left, its box is shut: coming back doesn't spring it open. */
export function useAnswerPlace(on: string): void {
  useEffect(() => {
    places.set(on, (places.get(on) ?? 0) + 1);
    return () => {
      const left = (places.get(on) ?? 1) - 1;
      if (left > 0) places.set(on, left);
      else places.delete(on);
      // Drawn again at once (a list reordered, a strict render) is not left.
      queueMicrotask(() => {
        if (!places.has(on) && open?.on === on) closeAnswer();
      });
    };
  }, [on]);
}

const WANTED = "brainstorm_answer_wanted";
/** How long a press waits for its reader to be signed in. */
const WANTED_FOR_MS = 60 * 60_000;

/** Says which box a signed-out reader pressed. It names a public post, and is this tab's only. */
export function wantAnswer(on: string, as: AnswerAs): void {
  try {
    sessionStorage.setItem(WANTED, JSON.stringify({ on, as, at: Date.now() }));
  } catch {
    // A browser that keeps nothing: they press it again.
  }
}

/** The box that was pressed on this post before signing in, once. */
export function takeWanted(on: string): AnswerAs | null {
  try {
    const kept = JSON.parse(sessionStorage.getItem(WANTED) ?? "null") as (OpenAnswer & { at: number }) | null;
    if (kept?.on !== on) return null;
    sessionStorage.removeItem(WANTED);
    return Date.now() - kept.at < WANTED_FOR_MS && ["reply", "comment", "quote"].includes(kept.as) ? kept.as : null;
  } catch {
    return null;
  }
}
