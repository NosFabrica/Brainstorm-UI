/** A tag read that knows an empty answer from no answer. */
import type { Filter } from "applesauce-core/helpers/filter";
import { isBlankEvent } from "@/lib/blankEvent";
import { requestAllWithReach } from "@/lib/relayRequest";
import { dedupeRelays } from "@/lib/relayRouting";
import type { NostrEvent } from "./shared";

/**
 * As `fetchEventsByFilter`, but it rejects when nothing came and none of
 * `mustAnswer` got as far as its EOSE. The plain read answers `[]` for a dead
 * relay and an empty one alike, which would file a person nobody was asked
 * about as unscored, and a real tag as one that doesn't exist.
 */
export async function fetchAnswered(
  filter: Record<string, unknown>,
  relays: string[],
  mustAnswer: string[],
  timeoutMs = 6000,
): Promise<NostrEvent[]> {
  const { events, reach } = await requestAllWithReach(relays, filter as Filter, timeoutMs);
  if (!events.length && !dedupeRelays(mustAnswer).some((url) => reach.answered.includes(url)))
    throw new Error("No relay answered");
  return events.filter((e) => !isBlankEvent(e)) as NostrEvent[];
}
