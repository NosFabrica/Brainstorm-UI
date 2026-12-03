/**
 * What a search that found nothing draws under its "Nothing found", when
 * something above it has more to offer there: supplied from the app's root
 * (components/items/TierThreeProvider), as a list page's add-on is
 * (useListPageAddOn). The search names no list and asks for nothing by name;
 * with none supplied, nothing found is all it says (ADR 0007).
 */
import { createContext, useContext, type ComponentType } from "react";

/** Handed the words that found nothing. */
export type SearchEmptyAddOn = ComponentType<{ words: string }>;

export const SearchEmptyAddOnContext = createContext<SearchEmptyAddOn | null>(null);

export const useSearchEmptyAddOn = (): SearchEmptyAddOn | null => useContext(SearchEmptyAddOnContext);
