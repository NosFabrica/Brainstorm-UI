/**
 * The newest a saved search finds (services/savedSearchNewest), for its card: read once the card is
 * near, kept while the reader goes to a result and back, and read again when they come back later.
 */
import { useCallback, useEffect, useState } from "react";
import { useNetworkReach } from "@/hooks/useNetworkReach";
import { useSearchPov } from "@/hooks/useSearchPov";
import { keyOf } from "@/lib/savedSearches";
import type { DashboardSearch } from "@/services/savedSearches";
import { byFollows, readNewest, type Newest } from "@/services/savedSearchNewest";

/** Read again after this long. */
const STALE_MS = 5 * 60_000;

const reads = new Map<string, Newest>();
/** Test seam: a page loaded anew. */
export const __forgetNewest = () => reads.clear();

export function useNewest(me: string, search: DashboardSearch, near: boolean) {
  const { effectivePov: pov } = useSearchPov();
  const thinned = byFollows(search.query);
  const { direct, ready } = useNetworkReach(thinned ? me : null);
  const key = `${me}|${pov}|${keyOf(search)}`;
  const [, redraw] = useState(0);
  const [failed, setFailed] = useState(false);
  const [asked, setAsked] = useState(0);

  useEffect(() => {
    if (!near || !ready) return;
    const had = reads.get(key);
    if (had && Date.now() - had.at < STALE_MS) return;
    let here = true;
    setFailed(false);
    // eslint-disable-next-line no-restricted-syntax -- relay probe: the search's own order is the answer, and the stream puts what it finds in the store
    readNewest(me, search, { pov, follows: thinned ? direct : undefined }).then(
      (read) => {
        reads.set(key, read);
        if (here) redraw((n) => n + 1);
      },
      () => here && setFailed(true),
    );
    return () => {
      here = false;
    };
    // Its last look moves once this is on screen, which is no reason to read it again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, near, ready, asked]);

  // Back on the page after a while: what it says is old.
  useEffect(() => {
    if (!near) return;
    const back = () => {
      if (document.visibilityState === "visible" && Date.now() - (reads.get(key)?.at ?? Infinity) >= STALE_MS)
        setAsked((n) => n + 1);
    };
    document.addEventListener("visibilitychange", back);
    return () => document.removeEventListener("visibilitychange", back);
  }, [key, near]);

  const again = useCallback(() => setAsked((n) => n + 1), []);
  const newest = reads.get(key) ?? null;
  return { newest, failed: failed && !newest, again };
}
