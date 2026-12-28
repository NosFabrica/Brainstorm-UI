/**
 * The box an answer is written in (components/share/answer), wherever it is on the page: which post
 * it is open under, one at a time, and what was published from it while the app has been open, which
 * shows under what it answers, with Delete. And, for a reader who has to sign in first, which box
 * they pressed, so it is open when they are back.
 */
import { useEffect, useSyncExternalStore } from "react";
import type { NostrEvent } from "nostr-tools";
import type { UnderAs } from "@/lib/answerWays";

export interface OpenAnswer {
  /** What it is under, by its event id. */
  on: string;
  as: UnderAs;
  /** Which of its places on the page, where one was pressed: a post can be in a feed twice. */
  at?: string;
}

/** What was published here, and under what. */
export interface SaidHere {
  on: string;
  as: UnderAs;
  event: NostrEvent;
  /** Every post of it, where it went on into a thread. */
  thread?: NostrEvent[];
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

export function openAnswer(on: string, as: UnderAs, at?: string): void {
  open = at ? { on, as, at } : { on, as };
  // What was pressed before this is no longer what they want.
  forgetWanted();
  tell();
}
/** Shuts the box; said which post it is under, only if it is still the one open. */
export function closeAnswer(on?: string): void {
  if (on && open?.on !== on) return;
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

/** The posts on the page there is a place for a box under, and each one's places, first drawn first. */
const places = new Map<string, readonly string[]>();
const move = (on: string, to: readonly string[]) => {
  if (to.length) places.set(on, to);
  else places.delete(on);
  if (open?.on === on) tell();
};

/**
 * Holds a place for the box under a post, and says which way it is open there: at the place that
 * was pressed, or at the first of them where none was (a draft opened from the chat). The page
 * left, its box is shut: coming back doesn't spring it open.
 */
export function useAnswerPlace(on: string, at: string): UnderAs | null {
  useEffect(() => {
    move(on, [...(places.get(on) ?? []), at]);
    return () => {
      move(
        on,
        (places.get(on) ?? []).filter((place) => place !== at),
      );
      // Drawn again at once (a list reordered, a strict render) is not left.
      queueMicrotask(() => {
        const left = places.get(on) ?? [];
        if (open?.on === on && !(open.at ? left.includes(open.at) : left.length)) closeAnswer();
      });
    };
  }, [on, at]);
  return useSyncExternalStore(subscribe, () =>
    open?.on === on && (open.at ?? places.get(on)?.[0]) === at ? open.as : null,
  );
}

const WANTED = "brainstorm_answer_wanted";
/** How long a press waits for its reader to be signed in. */
const WANTED_FOR_MS = 60 * 60_000;

/** Says which box a signed-out reader pressed. It names a public post, and is this tab's only. */
export function wantAnswer(on: string, as: UnderAs): void {
  try {
    sessionStorage.setItem(WANTED, JSON.stringify({ on, as, at: Date.now() }));
  } catch {
    // A browser that keeps nothing: they press it again.
  }
}

function forgetWanted(): void {
  try {
    sessionStorage.removeItem(WANTED);
  } catch {
    // A browser that keeps nothing kept nothing.
  }
}

const readWanted = () =>
  JSON.parse(sessionStorage.getItem(WANTED) ?? "null") as { on: string; as: UnderAs; at: number } | null;

/** Which post a box was pressed on before signing in, left to be taken. */
export function wantedOn(): string | null {
  try {
    return readWanted()?.on ?? null;
  } catch {
    return null;
  }
}

/** The box that was pressed on this post before signing in, once. */
export function takeWanted(on: string): UnderAs | null {
  try {
    const kept = readWanted();
    if (kept?.on !== on) return null;
    sessionStorage.removeItem(WANTED);
    return Date.now() - kept.at < WANTED_FOR_MS && ["reply", "comment", "quote", "repost"].includes(kept.as)
      ? kept.as
      : null;
  } catch {
    return null;
  }
}
