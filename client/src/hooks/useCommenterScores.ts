import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useActivePerspective } from "@/hooks/useActivePerspective";
import { useCanSearchMywot } from "@/hooks/useCanSearchMywot";
import { useHasSession } from "@/hooks/useHasSession";
import { onReaderScores, readerScoresVersion, readerTrustFor, verifiedScore } from "@/services/readerScores";

/** What the reader's Perspective makes of someone, against a line: `waiting` until their score is in. */
export type Standing = "passes" | "below" | "waiting";

/**
 * The scores of the people who answered something, in the Perspective the reader is in: their own
 * web of trust's, or the house's. Read off the memo their notifications (or every ring, for the
 * house's) use, so what was asked once isn't asked again, and one arriving late is asked about alone.
 */
export function useCommenterScores(pubkeys: string[], { now = false }: { now?: boolean } = {}) {
  const session = useHasSession();
  const [perspective] = useActivePerspective();
  const { canUseMywot } = useCanSearchMywot();
  /** The scores are the reader's own. */
  const personal = session && canUseMywot && perspective === "mywot";
  const trust = readerTrustFor(personal, session);
  const rescored = useSyncExternalStore(onReaderScores, readerScoresVersion);

  // Whom these scores were asked for and an answer came, a failed one included: a request that
  // failed settles nobody, and says nothing against them.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const answered = useMemo(() => new Set<string>(), [trust, rescored]);
  const [landed, setLanded] = useState(0);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => void (mounted.current = false);
  }, []);
  const key = useMemo(() => [...new Set(pubkeys)].sort().join(","), [pubkeys]);
  useEffect(() => {
    const todo = key ? key.split(",").filter((pk) => !trust.hasSettled(pk)) : [];
    if (!todo.length) return;
    // Sent with the last of them, so they go as one.
    void Promise.all(todo.map((pk, i) => trust.lookup(pk, { now: now && i === todo.length - 1 }))).then(() => {
      todo.forEach((pk) => answered.add(pk));
      if (mounted.current) setLanded((n) => n + 1);
    });
  }, [key, trust, answered, now]);

  // One identity per batch landing, for whatever is worked out from them.
  /** 0–1; null for someone with no score, undefined for one not known. */
  const scoreOf = useCallback(
    (pk: string) => trust.settled(pk)?.influence,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [trust, answered, landed],
  );
  /** Someone with no score, or flagged, is below any line. Someone who couldn't be asked about passes. */
  const standing = useCallback(
    (pk: string, line: number): Standing => {
      if (line <= 0) return "passes";
      const signals = trust.settled(pk);
      if (!signals) return answered.has(pk) ? "passes" : "waiting";
      return (verifiedScore(signals) ?? 0) >= line ? "passes" : "below";
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [trust, answered, landed],
  );
  return { personal, scoreOf, standing };
}
