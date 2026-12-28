import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { useHasSession } from "@/hooks/useHasSession";
import { useScoringStatus } from "@/hooks/useScoringStatus";
import { hasOwnScores } from "@/lib/ownScores";
import { onReaderScores, readerScoresVersion, readerTrustFor, verifiedScore } from "@/services/readerScores";

const RETRY_MS = 60_000;
const NONE: ReadonlySet<string> = new Set();

/**
 * People's scores from the reader's own web of trust, the house's until they have one
 * (services/readerScores). undefined while loading; null when unrated, flagged, or not to be had:
 * those are asked about again each minute.
 */
export function useReaderScores(me: string, pubkeys: readonly string[]): (pk: string) => number | null | undefined {
  const { hasScores, isLoading } = useScoringStatus();
  const session = useHasSession();
  const own = hasScores || hasOwnScores(me);
  // On a new device, whether they have their own is only known once the server has said.
  const known = own || !isLoading;
  const trust = readerTrustFor(own, session);
  const refreshed = useSyncExternalStore(onReaderScores, readerScoresVersion);
  const [landed, setLanded] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(NONE);
  const key = pubkeys.join(",");

  useEffect(() => {
    if (!known) return;
    const todo = [...new Set(pubkeys)].filter((pk) => !trust.hasSettled(pk));
    if (!todo.length) return;
    let live = true;
    let retry: ReturnType<typeof setTimeout> | undefined;
    void Promise.all(todo.map((pk) => trust.lookup(pk))).then(() => {
      if (!live) return;
      const missing = todo.filter((pk) => !trust.hasSettled(pk));
      setFailed(missing.length ? new Set(missing) : NONE);
      setLanded((n) => n + 1);
      if (missing.length) retry = setTimeout(() => setAttempt((n) => n + 1), RETRY_MS);
    });
    return () => {
      live = false;
      clearTimeout(retry);
    };
    // `key` is `pubkeys`, as a value.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, known, trust, refreshed, attempt]);

  return useCallback(
    (pk: string) => {
      const said = known ? trust.settled(pk) : undefined;
      if (said) return verifiedScore(said);
      // Nobody is kept out of sight because the server couldn't be reached.
      return failed.has(pk) ? null : undefined;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `landed` and `refreshed` say the memo's answers changed
    [known, trust, failed, landed, refreshed],
  );
}
