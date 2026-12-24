import { useEffect, useRef, useState } from "react";
import { askAnswer, isDue, lastAnswer } from "@/lib/askOnce";
import { fetchEventRsvps, type EventRsvps } from "@/services/search";

/** How long the address list must stop changing before its RSVPs are asked for. */
export const RSVP_SETTLE_MS = 400;
/** How long an answer stands before the relay is asked again. */
const RSVP_WINDOW = { minMs: 5 * 60_000 };

/** The ask an event's RSVPs are kept under for the results' cards, asked for many events under one limit. */
export const rsvpAskKey = (address: string) => `event-rsvps:${address}`;
/** The event's own page's: asked for it alone, so a well-attended event is counted in full. */
export const rsvpPageAskKey = (address: string) => `event-rsvps-page:${address}`;

const rsvpsIn = (answer: unknown, address: string): EventRsvps | undefined =>
  answer instanceof Map ? (answer as Map<string, EventRsvps>).get(address) : undefined;

/** `prev` with what was found for these addresses; `prev` itself when nothing was. */
function withFound(prev: Map<string, EventRsvps>, found: [string, EventRsvps | undefined][]): Map<string, EventRsvps> {
  const news = found.filter((f): f is [string, EventRsvps] => !!f[1] && prev.get(f[0]) !== f[1]);
  return news.length ? new Map([...prev, ...news]) : prev;
}

/**
 * Who is going to each calendar event, keyed by its `kind:pubkey:d` address.
 * A result list fills in bursts and each burst changes the addresses; asking on
 * every one sent five requests for the same page (measured on staging
 * 2026-09-17), each for up to 500 RSVPs. So it asks once the list settles, and
 * then only for the addresses not asked for lately (lib/askOnce): a "More" page
 * asks for its own events, not every earlier one again under one shared limit,
 * and coming back to the results shows what was found and asks nothing. A
 * generation drops answers that land after the list emptied (a new search).
 */
export function useEventRsvps(addresses: string[]): Map<string, EventRsvps> {
  const [rsvps, setRsvps] = useState<Map<string, EventRsvps>>(new Map());
  const asked = useRef({ gen: 0, addresses: new Set<string>() });
  const key = addresses.join(",");
  useEffect(() => {
    const seen = asked.current;
    if (!key) {
      seen.gen += 1;
      seen.addresses = new Set();
      setRsvps(new Map());
      return;
    }
    const gen = seen.gen;
    const fresh = [...new Set(key.split(","))].filter((a) => !seen.addresses.has(a));
    setRsvps((prev) =>
      withFound(
        prev,
        fresh.map((a) => [a, rsvpsIn(lastAnswer(rsvpAskKey(a)), a)]),
      ),
    );
    const timer = setTimeout(() => {
      if (fresh.length === 0) return;
      for (const a of fresh) seen.addresses.add(a);
      // One request for every address that is due one, each kept under its own key.
      const due = fresh.filter((a) => isDue(rsvpAskKey(a)));
      let batch: Promise<unknown> | undefined;
      const answers = fresh.map(async (a): Promise<[string, EventRsvps | undefined]> => {
        const answer = await askAnswer(rsvpAskKey(a), RSVP_WINDOW, () => {
          // Nothing found reads as an empty answer: a dead relay's is asked again soon.
          batch ??= fetchEventRsvps(due).then((m) => (m.size ? m : []));
          return batch;
        }).catch(() => undefined);
        return [a, rsvpsIn(answer, a)];
      });
      void Promise.all(answers).then((found) => {
        if (asked.current.gen === gen) setRsvps((prev) => withFound(prev, found));
      });
    }, RSVP_SETTLE_MS);
    return () => clearTimeout(timer);
  }, [key]);
  return rsvps;
}
