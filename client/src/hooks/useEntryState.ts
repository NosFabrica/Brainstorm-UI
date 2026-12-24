import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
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
  const [opened] = useState(initial);
  const kept = () => {
    const held = readEntry(key);
    return typeof held === typeof opened ? (held as T) : opened;
  };
  const [value, setValue] = useState<T>(kept);
  // A page that stays mounted from one address to the next (a tag to another tag) is on another
  // entry: a new one takes the list as it is looked at now, one gone back to is as it was left.
  const [moves, setMoves] = useState(0);
  const back = useRef(kept);
  back.current = kept;
  useEffect(() => {
    const onPush = () => setMoves((n) => n + 1);
    const onPop = () => setValue(() => back.current());
    window.addEventListener("pushState", onPush);
    window.addEventListener("popstate", onPop);
    return () => {
      window.removeEventListener("pushState", onPush);
      window.removeEventListener("popstate", onPop);
    };
  }, []);
  useEffect(() => {
    // An entry nobody changed anything on is left as it is. Written once it has settled: Safari
    // refuses history past a hundred changes in half a minute, and a search box types that many.
    const there = readEntry(key);
    if (there === undefined ? value === opened : there === value) return;
    const timer = setTimeout(() => writeEntry(key, value), SETTLE_MS);
    return () => clearTimeout(timer);
  }, [key, value, opened, moves]);
  return [value, setValue];
}
