import { useMemo } from "react";
import { observerList } from "@/config/dictionary";
import { useListItems } from "@/hooks/useConceptItems";
import { parseCoordinate } from "@/lib/dlistFields";
import {
  outletsFromItems,
  suggestOutlets,
  type ListedOutlet,
  type OutletSuggestion,
} from "@/lib/frontPage/outletSuggestions";

const NONE: string[] = [];

/**
 * What the Observer's Outlets field offers as a reader types: outlets from the News Outlets
 * list (config/dictionary `observerList`), filed by the list's own author. `listed` is what a
 * pick is looked up in (lib/frontPage/outletSuggestions `outletFor`); `suggest` is undefined
 * while there is nothing to offer, and the field then takes a site's address only.
 */
export function useOutletSuggestions(): {
  listed: readonly ListedOutlet[];
  suggest: ((text: string) => OutletSuggestion[]) | undefined;
} {
  const list = observerList("outlets");
  const { data } = useListItems(list ? [list] : NONE);
  const author = list ? parseCoordinate(list)?.pubkey : undefined;
  const listed = useMemo(() => (author && data ? outletsFromItems(data.items, author) : []), [author, data]);
  return useMemo(
    () => ({ listed, suggest: listed.length ? (text: string) => suggestOutlets(listed, text) : undefined }),
    [listed],
  );
}
