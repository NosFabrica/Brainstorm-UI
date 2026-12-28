/** The reader's answer to an event (services/rsvp): what it is, and giving, changing or taking it back. */
import { useCallback, useEffect, useState } from "react";
import { useActiveAccountDisplay } from "@/hooks/useActiveAccountDisplay";
import { rsvpAskKey, rsvpPageAskKey } from "@/hooks/useEventRsvps";
import { forget } from "@/lib/askOnce";
import { fetchMyRsvp, publishRsvp, rememberMyRsvp, withdrawRsvp, type MyRsvp } from "@/services/rsvp";

export type Answered = "accepted" | "tentative";
type CalendarLike = { id: string; kind: number; pubkey: string; tags: string[][] };

export interface Rsvp {
  signedIn: boolean;
  /** The host doesn't answer their own event. */
  own: boolean;
  said: Answered | null;
  /** The answer being sent, or taken back. */
  sending: Answered | null;
  failed: boolean;
  /** Says it, or takes it back where it is what they said. */
  say: (status: Answered) => Promise<void>;
}

export function useRsvp(event: CalendarLike): Rsvp {
  const me = useActiveAccountDisplay()?.pubkey ?? null;
  const own = me === event.pubkey;
  const [mine, setMine] = useState<MyRsvp | null>(null);
  const [sending, setSending] = useState<Answered | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setMine(null);
    if (!me || own) return;
    let alive = true;
    void fetchMyRsvp(event, me).then((r) => {
      if (alive) setMine(r);
    });
    return () => {
      alive = false;
    };
  }, [me, own, event]);

  const say = useCallback(
    async (status: Answered) => {
      if (!me || sending) return;
      setSending(status);
      setFailed(false);
      try {
        const back = mine?.status === status;
        const sent = back ? await withdrawRsvp(mine, event.pubkey) : await publishRsvp(event, status, mine);
        const now = back ? null : ((sent as { mine?: MyRsvp }).mine ?? null);
        if (sent.success) {
          rememberMyRsvp(event, me, now);
          // Who is going has changed: read again on the next look, not from what is held.
          const address = `${event.kind}:${event.pubkey}:${event.tags.find((t) => t[0] === "d")?.[1] ?? ""}`;
          forget(rsvpAskKey(address));
          forget(rsvpPageAskKey(address));
          setMine(now);
        } else setFailed(true);
      } finally {
        setSending(null);
      }
    },
    [event, me, mine, sending],
  );
  const said = mine?.status === "accepted" || mine?.status === "tentative" ? mine.status : null;
  return { signedIn: !!me, own, said, sending, failed, say };
}
