/**
 * What is being published now, by a name its caller gives it. Leaving where it was started from
 * doesn't stop it, and coming back meanwhile mustn't send it again.
 */
import { useSyncExternalStore } from "react";

const going = new Set<string>();
const listeners = new Set<() => void>();

export function setGoing(name: string, is: boolean): void {
  going[is ? "add" : "delete"](name);
  listeners.forEach((changed) => changed());
}

const hear = (changed: () => void) => {
  listeners.add(changed);
  return () => void listeners.delete(changed);
};

export const useGoing = (name: string): boolean => useSyncExternalStore(hear, () => going.has(name));
