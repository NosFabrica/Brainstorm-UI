/**
 * What the chat says while a person's saved AI model isn't in hand yet (hooks/useAgentKeys,
 * `loading`), with the way on without it: Brainstorm AI, where it is offered.
 *
 * Two waits look alike and aren't. Looking on the relays ends within seconds, found or not.
 * A signer opening what was found may not: an extension answers one request at a time across
 * every Brainstorm tab (accounts/extension), a bunker is as slow as its connection, and either
 * may be asking its person to approve. So once what was found has gone unopened for a few
 * seconds, the signer is named, and a person knows where to look.
 */
import { useEffect, useState } from "react";

/** A signer that answers at all answers well inside this; past it, it is the thing waited on. */
const SIGNER_SLOW_MS = 4000;

export function SavedReading({
  opening,
  onSkip,
}: {
  /** The saved event is here, and the signer hasn't opened it yet. */
  opening: boolean;
  /** Brainstorm AI, asked for by name, where it is offered. */
  onSkip?: () => void;
}) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!opening) return;
    const timer = setTimeout(() => setSlow(true), SIGNER_SLOW_MS);
    return () => {
      clearTimeout(timer);
      setSlow(false);
    };
  }, [opening]);

  return (
    <p className="px-1 text-xs text-slate-500 dark:text-slate-400" data-testid="assistant-saved-reading">
      {opening && slow
        ? "Waiting for your signer to open your saved AI model. It may be busy, or asking you to approve."
        : "Looking for your saved AI model…"}
      {onSkip && (
        <>
          {" "}
          <button
            type="button"
            onClick={onSkip}
            className="text-brand-link hover:underline"
            data-testid="assistant-saved-skip"
          >
            Use Brainstorm AI instead
          </button>
        </>
      )}
    </p>
  );
}
