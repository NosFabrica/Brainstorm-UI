import { useEffect, useState } from "react";

/** How long something typed by hand has to rest before it is asked after. */
const SETTLE_MS = 600;

/**
 * The value once it has stopped changing; the first one at once. For an address typed by hand
 * that something is fetched by: each letter is another address, some of them someone else's.
 */
export function useSettled<T>(value: T): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), SETTLE_MS);
    return () => clearTimeout(timer);
  }, [value]);
  return settled;
}
