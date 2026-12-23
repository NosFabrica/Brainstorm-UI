/** The newest a saved search finds (lib/savedSearches), and which of it came since its last look: for its card, and for the chat. */
import type { NostrEvent } from "nostr-tools";
import { askOf, CARD_READS, freshOf } from "@/lib/savedSearches";
import { readFilters } from "@/lib/searchSyntax";
import type { SearchPov } from "@/services/search";
import { streamToEnd } from "@/services/assistant/search";
import type { DashboardSearch } from "@/services/savedSearches";

/** Read where only the people they follow are kept, which the relay can't be asked for. */
const READS_TO_THIN = 100;

export interface Newest {
  /** When it was read, in milliseconds. */
  at: number;
  events: NostrEvent[];
  fresh: ReadonlySet<string>;
}

/** Whether it is held to the people the reader follows, which `readNewest` has to be given. */
export const byFollows = (query: string): boolean => readFilters(query).reach === "follows";

export async function readNewest(
  me: string,
  search: DashboardSearch,
  { pov, follows }: { pov: SearchPov; follows?: ReadonlySet<string> },
): Promise<Newest> {
  const limit = follows ? READS_TO_THIN : CARD_READS;
  const { hits } = await streamToEnd(askOf(search), { tab: search.tab, pov, userPubkey: me, limit });
  const events = hits
    .map((h) => h.event)
    .filter((e) => !follows || follows.has(e.pubkey))
    .slice(0, CARD_READS);
  const at = Date.now();
  return { at, events, fresh: freshOf(events, { since: search.looked, now: Math.floor(at / 1000), me }) };
}
