import { useMemo } from "react";
import { useListItems } from "@/hooks/useConceptItems";
import { parseCoordinate } from "@/lib/dlistFields";
import type { DictionaryItem } from "@/services/dictionary";

const NONE: string[] = [];

/**
 * A list's named items, by name: only the ones its own author filed, since anyone can file an
 * item under a list. Read by the names the list's header declares, as the Observer's own fields
 * read it (lib/frontPage/teamSuggestions).
 */
export function useObserverListItems(list: string | null): { name: string; item: DictionaryItem }[] {
  const { data } = useListItems(useMemo(() => (list ? [list] : NONE), [list]));
  const author = list ? parseCoordinate(list)?.pubkey : undefined;
  return useMemo(
    () =>
      (data?.items ?? [])
        .filter((item) => item.pubkey === author)
        .flatMap((item) => {
          const name = item.tags.find((t) => t[0] === "name")?.[1]?.trim();
          return name ? [{ name, item }] : [];
        })
        .sort((a, b) => a.name.localeCompare(b.name)),
    [author, data],
  );
}

/** Whether `item` points at `league` with its `league` field. */
export const playsIn = (item: { tags: string[][] }, league: string): boolean =>
  item.tags.some((t) => t[0] === "league" && t[1]?.trim() === league);

/** Whether the item was filed by the list's own author: only those are offered to a paper. */
export const isCurated = (item: { pubkey: string }, list: string | null): boolean =>
  !!list && item.pubkey === parseCoordinate(list)?.pubkey;
