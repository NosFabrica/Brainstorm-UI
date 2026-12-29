import { useEffect, useState } from "react";
import { blockedLate$ } from "@/lib/eventStore";
import { queryClient } from "@/lib/queryClient";

/**
 * A key for the page: it changes when an account we don't show turns out to be on
 * the screen already. Pages and the query cache keep copies of what they read, so
 * the cache goes and the page starts over, reading past the check this time.
 */
export function useBlockedLate(): number {
  const [times, setTimes] = useState(0);
  useEffect(() => {
    const watching = blockedLate$.subscribe(() => {
      queryClient.clear();
      setTimes((n) => n + 1);
    });
    return () => watching.unsubscribe();
  }, []);
  return times;
}
