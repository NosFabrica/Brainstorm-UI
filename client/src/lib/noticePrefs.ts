/**
 * What this device keeps about the reader's notifications: when they last looked, and whether it may
 * show them outside the app. And how many are new, which the bell in every page's header reads: the
 * work behind the number is fetched after the page (components/notices/NoticesHost).
 */
import { useSyncExternalStore } from "react";
import { accountKey } from "@/lib/accountStorage";

export interface NoticePrefs {
  /** Seconds. What came before is not new. Set when notifications first open on this device. */
  seenAt?: number;
  /** Shown by the device while Brainstorm is open and not being looked at. */
  device: boolean;
}

const NONE: NoticePrefs = { device: false };
const listeners = new Set<() => void>();
const memo = new Map<string, NoticePrefs>();
let count = 0;
const tell = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

export function readNoticePrefs(me: string): NoticePrefs {
  if (!me) return NONE;
  const known = memo.get(me);
  if (known) return known;
  let prefs = NONE;
  try {
    const raw = JSON.parse(localStorage.getItem(accountKey("brainstorm_notices", me)) ?? "null") as NoticePrefs | null;
    if (raw) prefs = { device: raw.device === true, ...(typeof raw.seenAt === "number" ? { seenAt: raw.seenAt } : {}) };
  } catch {
    // Storage blocked, or not ours: as if never opened.
  }
  memo.set(me, prefs);
  return prefs;
}

export function setNoticePrefs(me: string, patch: Partial<NoticePrefs>): void {
  if (!me) return;
  const next = { ...readNoticePrefs(me), ...patch };
  memo.set(me, next);
  try {
    localStorage.setItem(accountKey("brainstorm_notices", me), JSON.stringify(next));
  } catch {
    // Kept for as long as the page is open.
  }
  tell();
}

/** Looked, up to `at`: never back to earlier. */
export function markNoticesSeen(me: string, at: number): void {
  if (at > (readNoticePrefs(me).seenAt ?? 0)) setNoticePrefs(me, { seenAt: at });
}

export const useNoticePrefs = (me: string): NoticePrefs =>
  useSyncExternalStore(
    subscribe,
    () => readNoticePrefs(me),
    () => NONE,
  );

export function setNoticeCount(n: number): void {
  if (n === count) return;
  count = n;
  tell();
}
export const useNoticeCount = (): number =>
  useSyncExternalStore(
    subscribe,
    () => count,
    () => 0,
  );

/** Another tab looked, or changed the switch; or an account's rows were cleared. */
if (typeof window !== "undefined")
  window.addEventListener("storage", (e) => {
    if (e.key && !e.key.startsWith("brainstorm_notices:")) return;
    memo.clear();
    tell();
  });

/** Test seam. */
export function __resetNotices(): void {
  memo.clear();
  count = 0;
  tell();
}
