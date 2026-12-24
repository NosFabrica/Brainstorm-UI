import { useEffect, useState, type Dispatch, type SetStateAction } from "react";
import { readEntry, writeEntry } from "@/lib/historyState";

const SETTLE_MS = 150;

/**
 * `useState` for how a list is being looked at (its tab, sort, filter, page),
 * kept on the history entry: Back from a row finds the list as it was left,
 * and so does a reload, while a new visit starts at `initial`. On the entry
 * and not in the address, so links into the page keep meaning what they say.
 * `key` names it within the page; the value is a plain string, number or boolean.
 */
export function useEntryState<T>(key: string, initial: () => T): [T, Dispatch<SetStateAction<T>>] {
  const [value, setValue] = useState<T>(() => {
    const first = initial();
    const kept = readEntry(key);
    return typeof kept === typeof first ? (kept as T) : first;
  });
  const [first] = useState(value);
  useEffect(() => {
    // An entry nobody changed anything on is left as it is. Written once it has settled: Safari
    // refuses history past a hundred changes in half a minute, and a search box types that many.
    const kept = readEntry(key);
    if (kept === undefined ? value === first : kept === value) return;
    const timer = setTimeout(() => writeEntry(key, value), SETTLE_MS);
    return () => clearTimeout(timer);
  }, [key, value, first]);
  return [value, setValue];
}
