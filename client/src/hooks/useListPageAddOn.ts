/**
 * What a list's own page draws under the list, when something above it has
 * more to offer there: supplied from the app's root (components/items/
 * TierThreeProvider), as the reading of a concept's items is (useItemView
 * PresentationOverrideContext). The page names no concept and asks for
 * nothing by name; with none supplied, it is the list and its items, as it
 * always was (ADR 0007).
 */
import { createContext, useContext, type ComponentType } from "react";
import type { HeaderEvent } from "@/lib/conceptResolution";

export type ListPageAddOn = ComponentType<{ header: HeaderEvent }>;

export const ListPageAddOnContext = createContext<ListPageAddOn | null>(null);

export const useListPageAddOn = (): ListPageAddOn | null => useContext(ListPageAddOnContext);
