/** The Lists tab: the lists that earn their place, people-packs first, same-title packs folded into one row. */
import type { SearchHit } from "@/services/search";
import { groupPeoplePacks, listsWorthShowing } from "@/lib/listGroups";
import type { DisplayRow } from "./types";

export const listRows = (hits: SearchHit[]): SearchHit[] => listsWorthShowing(hits);

/**
 * One row per title: same-tag follow packs fold behind the most trusted
 * curator's, the union counted once. The row promises a group, so the
 * card itself opens the group in place — every list with its own count
 * and door, everyone across them — rather than one list of five
 * (Benjamin, 2026-09-09). No chip, no extra rows.
 */
export function listGroupRows(
  shown: SearchHit[],
  scoreOf: (pubkey: string) => number | null | undefined,
): DisplayRow[] {
  const folded: DisplayRow[] = [];
  for (const g of groupPeoplePacks(shown, (h) => ({
    event: h.event,
    score: h.author?.wotRank ?? scoreOf(h.event.pubkey) ?? null,
  }))) {
    folded.push({
      hit: g.primary,
      collapsedCount: 0,
      clusterId: "",
      listGroup:
        g.lists > 1
          ? {
              lists: g.lists,
              members: g.members,
              consensus: g.consensus,
              agreement: g.agreement,
              items: [g.primary, ...g.others].map((h) => ({
                event: h.event,
                author: h.author,
                score: h.author?.wotRank ?? scoreOf(h.event.pubkey) ?? null,
              })),
            }
          : undefined,
    });
  }
  return folded;
}
