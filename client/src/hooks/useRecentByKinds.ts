import { useEffect, useMemo, useState } from "react";
import { Subject } from "rxjs";
import { fetchRecentByKinds } from "@/services/nostr";
import { isBlankEvent } from "@/lib/blankEvent";
import { useStoreEvents } from "@/hooks/useStoreEvents";

/** The asks whose first relay has answered, for every mount showing one. */
const firstAnswers = new Subject<string>();

/**
 * A person's newest events of some kinds, live from the store, newest first —
 * `fetchRecentByKinds` fills it, batched with every other ask about the same
 * person in the same tick. Shown in at most two steps, not one per arriving
 * event (pins, tags and quotes key on these): what the first relay to have
 * something sent, then everything once the ask settles. Held copies show at once.
 * Husks deleted by overwriting are not content.
 */
export function useRecentByKinds(
  pubkey: string | null | undefined,
  kinds: number[],
  limit: number,
  relayHints: string[] = [],
) {
  const kindsKey = kinds.join(",");
  const key = pubkey ? `recent:${pubkey}:${kindsKey}:${limit}` : null;
  const filters = useMemo(
    () => (pubkey ? [{ kinds, authors: [pubkey], limit }] : null),
    [pubkey, kindsKey, limit], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const [first, setFirst] = useState<string>();
  useEffect(() => {
    const answers = firstAnswers.subscribe((answered) => answered === key && setFirst(key));
    return () => answers.unsubscribe();
  }, [key]);
  const live = useStoreEvents(
    key,
    filters,
    () => fetchRecentByKinds(pubkey!, kinds, limit, { relayHints, onFirst: () => firstAnswers.next(key!) }),
    { minMs: 5 * 60_000 },
  );
  // The store as it stood at mount, then at the first answer.
  const step = useMemo(() => live.events, [key, first === key]); // eslint-disable-line react-hooks/exhaustive-deps
  const shown = live.settled ? live.events : step;
  const events = useMemo(() => shown.filter((e) => !isBlankEvent(e)).slice(0, limit), [shown, limit]);
  return { ...live, events, loading: !!key && !shown.length && !live.settled };
}
