import { useCallback, useEffect, useState, type SetStateAction } from "react";
import { readView, writeView } from "@/lib/historyState";

/**
 * `useState` that Back brings back: a sort, a filter, how many rows are shown.
 *
 * Kept on the history entry, so returning to the page finds it as it was left, while a fresh
 * visit starts from `initial`. It adds no step to history and nothing to the address: for what
 * should have either — a tab, a view people link to — use `useUrlParam`.
 *
 * `name` is unique in the app ("tagIndex.sort"); the value has to survive a structured clone.
 */
export function useEntryState<T>(name: string, initial: T | (() => T)): [T, (next: SetStateAction<T>) => void] {
  const [value, setValue] = useState<{ now: T; written: boolean }>(() => {
    const kept = readView(name);
    if (kept !== undefined) return { now: kept as T, written: false };
    return { now: typeof initial === "function" ? (initial as () => T)() : initial, written: false };
  });
  const [first] = useState(value.now);

  useEffect(() => {
    if (value.written) writeView(name, value.now);
  }, [name, value]);

  // Back or Forward within the page: this entry's value, or what the page opened on. The same
  // when the page moves to another address without being drawn anew (one profile to the next):
  // that is a new visit. A tab of the same address carries the value along.
  useEffect(() => {
    let path = window.location.pathname;
    const follow = (e: Event) => {
      const moved = window.location.pathname !== path;
      path = window.location.pathname;
      if (e.type !== "popstate" && !moved) return;
      const kept = readView(name);
      setValue({ now: kept === undefined ? first : (kept as T), written: false });
    };
    // The last two are wouter's, sent as the address changes.
    const events = ["popstate", "pushState", "replaceState"];
    for (const event of events) window.addEventListener(event, follow);
    return () => {
      for (const event of events) window.removeEventListener(event, follow);
    };
  }, [name, first]);

  const set = useCallback((next: SetStateAction<T>) => {
    setValue((was) => ({
      now: typeof next === "function" ? (next as (prev: T) => T)(was.now) : next,
      written: true,
    }));
  }, []);
  return [value.now, set];
}
