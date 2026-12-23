/**
 * The screens an Account kept from the chat (./screens): each one's program and what its controls
 * are set to, in this browser, until they remove it or the Account leaves the device
 * (lib/accountStorage). What a screen last showed isn't kept: it is run again when it's opened.
 */
import { useSyncExternalStore } from "react";
import { accountKey } from "@/lib/accountStorage";
import type { ScreenSource } from "./screens";

export interface KeptScreen extends ScreenSource {
  /** When it was kept or last changed, in milliseconds. */
  at: number;
}

const SCREENS_MOST = 50;
const NONE: KeptScreen[] = [];
const listeners = new Set<() => void>();
/** The last row read, and what it said: the same list for the same row, as useSyncExternalStore wants it. */
let last: { row: string; raw: string | null; screens: KeptScreen[] } | null = null;

const isScreen = (s: Partial<KeptScreen> | null): s is KeptScreen =>
  typeof s?.id === "string" &&
  typeof s.title === "string" &&
  typeof s.code === "string" &&
  !!s.values &&
  typeof s.values === "object" &&
  typeof s.at === "number";

export function keptScreens(pubkey: string): KeptScreen[] {
  const row = accountKey("brainstorm_screens", pubkey);
  try {
    const raw = localStorage.getItem(row);
    if (last?.row === row && last.raw === raw) return last.screens;
    const held: unknown = JSON.parse(raw ?? "[]");
    const screens = Array.isArray(held) ? held.filter(isScreen) : NONE;
    last = { row, raw, screens };
    return screens;
  } catch {
    return NONE;
  }
}

/** Writes them. False where the browser wouldn't keep them. */
function write(pubkey: string, screens: KeptScreen[]): boolean {
  try {
    localStorage.setItem(accountKey("brainstorm_screens", pubkey), JSON.stringify(screens));
  } catch {
    return false;
  }
  listeners.forEach((changed) => changed());
  return true;
}

/** Keeps a screen, over the one of its id. Says why where it can't. */
export function keepScreen(
  pubkey: string,
  { id, title, code, values }: ScreenSource,
): { ok: true } | { problem: string } {
  const others = keptScreens(pubkey).filter((s) => s.id !== id);
  if (others.length >= SCREENS_MOST)
    return { problem: `You've kept ${SCREENS_MOST} screens, the most there's room for. Remove one first.` };
  return write(pubkey, [{ id, title, code, values, at: Date.now() }, ...others])
    ? { ok: true }
    : { problem: "This browser wouldn't keep it: its storage is full or turned off." };
}

export const removeScreen = (pubkey: string, id: string): boolean =>
  write(
    pubkey,
    keptScreens(pubkey).filter((s) => s.id !== id),
  );

function subscribe(changed: () => void): () => void {
  listeners.add(changed);
  window.addEventListener("storage", changed);
  return () => {
    listeners.delete(changed);
    window.removeEventListener("storage", changed);
  };
}

/** The Account's kept screens, as they change here or in another tab. */
export const useKeptScreens = (pubkey: string | null): KeptScreen[] =>
  useSyncExternalStore(subscribe, () => (pubkey ? keptScreens(pubkey) : NONE));
