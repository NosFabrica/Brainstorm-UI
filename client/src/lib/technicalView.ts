/**
 * Technical view: the reveals a power user turns on, on this device — kind
 * labels and numbers on every card, which relay served an event, the query
 * as it went to the relay, an event's ids on its page. Off by default, and
 * off means nothing shows: the app feels exactly as it does for everyone
 * else (Benjamin, 2026-09-24). Only a signed-in reader sees it even when
 * the device holds the flag — a shared machine signed out shows nothing.
 *
 * Plain reads, no React context: a pill renders inside cards on every
 * surface, and the accounts hooks need a provider. A component reads it
 * with `useTechnicalView`, which draws it again when it is switched. The active account's id
 * is what the accounts module keeps on the device (accounts/persist).
 */
import { useSyncExternalStore } from "react";

const KEY = "brainstorm_technical_view";
/** The accounts module's own row: present while someone is signed in. */
const ACTIVE_ACCOUNT_KEY = "brainstorm_active_account";

/** The device's flag alone — `technicalView()` adds "and signed in". */
export function technicalViewOn(): boolean {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}

export function setTechnicalView(on: boolean): void {
  try {
    if (on) localStorage.setItem(KEY, "1");
    else localStorage.removeItem(KEY);
  } catch {
    /* private window, full quota — the default stands */
  }
  // Whatever shows it hears, wherever it was switched: Settings, or the Assistant's chat.
  listeners.forEach((heard) => heard());
}

const listeners = new Set<() => void>();

function subscribe(heard: () => void): () => void {
  listeners.add(heard);
  // Switched in another tab, or signed in or out there.
  const fromElsewhere = (e: StorageEvent) => {
    if (e.key === KEY || e.key === ACTIVE_ACCOUNT_KEY || e.key === null) heard();
  };
  window.addEventListener("storage", fromElsewhere);
  return () => {
    listeners.delete(heard);
    window.removeEventListener("storage", fromElsewhere);
  };
}

/** The device's flag, as a component shows it: drawn again when it is switched. */
export function useTechnicalViewOn(): boolean {
  return useSyncExternalStore(subscribe, technicalViewOn, () => false);
}

/** `technicalView()`, as a component shows it: drawn again when it is switched. */
export function useTechnicalView(): boolean {
  return useSyncExternalStore(subscribe, technicalView, () => false);
}

/** Whether this render shows the technical view: the flag, and a signed-in reader. */
export function technicalView(): boolean {
  if (!technicalViewOn()) return false;
  try {
    return !!localStorage.getItem(ACTIVE_ACCOUNT_KEY);
  } catch {
    return false;
  }
}
