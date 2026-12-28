/**
 * "Write the way I write": whether the Assistant may read the person's own posts and articles, to draft
 * as they write (lib/assistant/writing/voice, lib/assistant/posts/around). On by default, kept on this
 * device. Both are public, but they go to whichever AI model the person uses, so it is
 * theirs to turn off: then none are read for it, in the chat or in the box an answer is written in.
 */
import { useSyncExternalStore } from "react";

const KEY = "brainstorm_own_voice";
const listeners = new Set<() => void>();
/** What was chosen where the browser wouldn't keep it: off holds for as long as the page is open. */
let unkept: boolean | null = null;

export function ownVoiceOn(): boolean {
  if (unkept !== null) return unkept;
  try {
    return localStorage.getItem(KEY) !== "0";
  } catch {
    return true;
  }
}

export function setOwnVoice(on: boolean): void {
  unkept = null;
  try {
    if (on) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, "0");
  } catch {
    unkept = on;
  }
  listeners.forEach((heard) => heard());
}

function subscribe(heard: () => void): () => void {
  listeners.add(heard);
  const fromAnotherTab = (e: StorageEvent) => {
    if (e.key === KEY || e.key === null) heard();
  };
  window.addEventListener("storage", fromAnotherTab);
  return () => {
    listeners.delete(heard);
    window.removeEventListener("storage", fromAnotherTab);
  };
}

/** `ownVoiceOn()`, as a component shows it: drawn again when it is switched, here or by the chat. */
export const useOwnVoiceOn = (): boolean => useSyncExternalStore(subscribe, ownVoiceOn, () => true);
